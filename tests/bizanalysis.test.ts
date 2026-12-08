import { describe, expect, it } from 'vitest';
import type { WorkflowExtension } from '../src/data/extensionSchemas.ts';
import { sanitizeBusinessAnalysis } from '../src/data/extensionSchemas.ts';
import { buildProcess } from '../src/modules/process/model.ts';
import { demoWorkflow } from '../src/modules/process/demo.ts';
import { autoMapping, guessColumns, mineEventLog, parseCsv, readiness, reconcileMining, stageNamesOf, activitiesOf } from '../src/modules/bizanalysis/mining.ts';
import { adkarViews, aggregateSurvey, barrierPoint, capabilityHeat, heatGroups, journeyStages, mergeSurvey, painCauseRows, surveyQuestions, worstStage } from '../src/modules/bizanalysis/insights.ts';
import { demoBusinessAnalysis, demoEventLog } from '../src/modules/bizanalysis/demo.ts';
import { freeId, removeItem, setMining, upsertItem } from '../src/modules/bizanalysis/store.ts';

/** A → B → C with a modelled rework loop C → B. */
const model = buildProcess({
  stages: [
    { id: 'st-a', name: { ja: '受付', en: 'Receive' }, inputs: [], activities: [], outputs: [], next: ['st-b'], asIs: { volumePerMonth: 4, waitHours: 1 } },
    { id: 'st-b', name: { ja: '審査', en: 'Review' }, inputs: [], activities: [], outputs: [], next: ['st-c'], asIs: { volumePerMonth: 4, waitHours: 1.5 } },
    { id: 'st-c', name: { ja: '承認', en: 'Approve' }, inputs: [], activities: [], outputs: [], next: [], asIs: { volumePerMonth: 10, waitHours: 1 } },
  ],
  loops: [{ id: 'loop-1', from: 'st-c', to: 'st-b', kind: 'rework' }],
} as WorkflowExtension);

/** Four cases that can be worked out by hand (times in hours from midnight on 2026-01-01). */
const LOG = [
  'Case ID,Activity,Timestamp,Resource',
  'c1,受付,2026-01-01 00:00,u1', 'c1,審査,2026-01-01 01:00,u2', 'c1,承認,2026-01-01 03:00,u3',
  'c2,受付,2026-01-01 00:00,u1', 'c2,審査,2026-01-01 02:00,u2', 'c2,承認,2026-01-01 05:00,u3',
  'c3,受付,2026-01-01 00:00,u1', 'c3,審査,2026-01-01 01:00,u2', 'c3,承認,2026-01-01 02:00,u3', 'c3,審査,2026-01-01 04:00,u2', 'c3,承認,2026-01-01 05:00,u3',
  'c4,受付,2026-01-01 00:00,u1', 'c4,承認,2026-01-01 04:00,u3',
  'c4,承認,2026-01-01 04:00,u3', // duplicate
  'c5,受付,,u1', // missing timestamp
  'c6,受付,yesterday,u1', // unreadable timestamp
].join('\r\n');

function mine() {
  const [header, ...rows] = parseCsv(LOG);
  const columns = guessColumns(header!) as { caseId: number; activity: number; timestamp: number; resource: number };
  const mapping = autoMapping(activitiesOf(rows, columns.activity), stageNamesOf(model));
  return mineEventLog({ rows, columns, mapping, model, fileName: 'log.csv' });
}

describe('FR-402 process mining', () => {
  it('reads the columns, maps activities to steps and checks the log before mining it', () => {
    const [header] = parseCsv(LOG);
    expect(guessColumns(header!)).toEqual({ caseId: 0, activity: 1, timestamp: 2, resource: 3 });
    expect(autoMapping(['受付', '審査', '承認', '電話'], stageNamesOf(model))).toEqual({ 受付: 'st-a', 審査: 'st-b', 承認: 'st-c' });
    const m = mine();
    expect(m.readiness).toEqual({ rows: 16, missingCase: 0, missingActivity: 0, missingTimestamp: 1, badTimestamp: 1, duplicates: 1, resources: 3 });
    expect(m.cases).toBe(4);
    expect(m.events).toBe(13);
    const r = readiness(m);
    expect(r.ok).toBe(false);
    expect(r.problems.map((p) => p.key)).toEqual(['missingTimestamp', 'badTimestamp', 'duplicates', 'fewCases']);
    expect(JSON.stringify(m)).not.toContain('u1');
  });

  it('finds the variants, transitions, throughput, rework and conformance a person computes by hand', () => {
    const m = mine();
    expect(m.variants).toEqual([
      { activities: ['受付', '審査', '承認'], cases: 2, medianHours: 4 },
      { activities: ['受付', '審査', '承認', '審査', '承認'], cases: 1, medianHours: 5 },
      { activities: ['受付', '承認'], cases: 1, medianHours: 4 },
    ]);
    expect(m.transitions!.find((t) => t.from === '審査' && t.to === '承認')).toMatchObject({ count: 4, medianHours: 1.5 });
    expect(m.transitions!.find((t) => t.from === '受付' && t.to === '審査')).toMatchObject({ count: 3, medianHours: 1 });
    expect(m.throughputMedianHours).toBe(4.5);
    expect(m.throughputP90Hours).toBe(5);
    expect(m.reworkPct).toBe(25);
    expect(m.reworkActivities).toEqual([{ name: '審査', cases: 1 }, { name: '承認', cases: 1 }]);
    // c4 skips the review (A → C is not modelled); c3's C → B is the modelled rework loop.
    expect(m.conformancePct).toBe(75);
    expect(m.deviations).toEqual([{ from: 'st-a', to: 'st-c', cases: 1 }]);
    expect(m.stages!.find((s) => s.stageId === 'st-b')).toEqual({ stageId: 'st-b', cases: 3, events: 4, medianWaitHours: 1.5 });
    expect(mine()).toEqual(m);
  });

  it('reconciles the log with what interviews said, step by step', () => {
    const rows = reconcileMining(mine(), model, 'ja');
    const wait = rows.find((r) => r.stageId === 'st-b' && r.metric === 'wait')!;
    expect(wait).toMatchObject({ interview: 1.5, log: 1.5, gap: 0, ok: true });
    // One day of log = 1/30.44 month: 3 cases a day is ~91 a month against the 4 stated.
    const volume = rows.find((r) => r.stageId === 'st-b' && r.metric === 'volume')!;
    expect(volume.ok).toBe(false);
    expect(volume.log).toBeCloseTo(3 * 30.44, 5);
  });

  it('mines the sample log against the sample process: modelled shortcuts and rework show up as deviations', () => {
    const v = buildProcess(demoWorkflow);
    const [header, ...rows] = parseCsv(demoEventLog());
    const columns = guessColumns(header!) as { caseId: number; activity: number; timestamp: number };
    const mapping = autoMapping(activitiesOf(rows, columns.activity), stageNamesOf(v));
    expect(Object.keys(mapping)).toHaveLength(11);
    const m = mineEventLog({ rows, columns, mapping, model: v });
    expect(m.cases).toBe(60);
    expect(readiness(m).ok).toBe(true);
    expect(m.conformancePct).toBeLessThan(100);
    expect(m.reworkPct).toBeGreaterThan(0);
    expect(m.deviations!.length).toBeGreaterThan(0);
  });
});

describe('FR-402 capability heatmap, journey and ADKAR', () => {
  const ba = demoBusinessAnalysis;
  it('ranks capabilities by importance × maturity gap and turns the role into the action', () => {
    const rows = capabilityHeat(ba.capabilities!, [{ id: 'sol-demand-planning', issueIds: ['issue-lead-time'] }], 'ja');
    expect(rows[0]).toMatchObject({ id: 'cap-forecast', gap: 2, priority: 10, heat: 0.5, action: 'invest', solutionIds: ['sol-demand-planning'] });
    expect(rows.find((r) => r.id === 'cap-inventory')).toMatchObject({ priority: 8, action: 'standardize' });
    expect(rows.find((r) => r.id === 'cap-supply')).toMatchObject({ priority: null, action: 'assess' });
    const groups = heatGroups(rows);
    expect(groups.map((g) => g.group.id)).toEqual(['cap-finance', 'cap-quality', 'cap-supply']);
    expect(groups.find((g) => g.group.id === 'cap-supply')!.members.map((m) => m.id)).toEqual(['cap-forecast', 'cap-inventory']);
  });

  it('puts the worst moment of truth first and ties each pain point to the work and causes behind it', () => {
    const j = ba.journeys![0]!;
    const stages = journeyStages(j, [], 'ja');
    expect(worstStage(stages)!.stageId).toBe('jst-wait');
    const rows = painCauseRows([j], [], [{ id: 'issue-lead-time', causeIds: ['cause-manual-scheduling'] }], 'ja');
    expect(rows.find((r) => r.stageId === 'jst-wait')).toMatchObject({ backstageIds: ['st-stock-check'], issueIds: ['issue-lead-time'], causeIds: ['cause-manual-scheduling'] });
  });

  it('finds the ADKAR barrier point by Prosci\'s rule and hides groups with fewer than 5 answers', () => {
    expect(barrierPoint({ awareness: 4.2, desire: 2.8, knowledge: 2.5, ability: 2.1, reinforcement: 2 })).toBe('desire');
    expect(barrierPoint({ awareness: 4, desire: 4, knowledge: 4, ability: 4, reinforcement: 4 })).toBeNull();
    expect(barrierPoint({ awareness: 4 })).toBe('unknown');
    const views = adkarViews(ba.stakeholders!, 'ja');
    expect(views[0]).toMatchObject({ id: 'sh-planners', barrier: 'desire' });
    expect(views.find((v) => v.id === 'sh-finance')).toMatchObject({ suppressed: true, scores: {}, barrier: 'unknown' });
  });

  it('turns survey answers into group means and merges them into the stakeholders', () => {
    expect(surveyQuestions('ja', '計画の一元化')).toContain('group,awareness,desire,knowledge,ability,reinforcement');
    const csv = ['group,awareness,desire,knowledge,ability,reinforcement', ...Array.from({ length: 5 }, (_, i) => `営業部,4,${2 + (i % 2)},3,3,2`), '経理部,5,5,5,5,5', '営業部,9,1,1,1,1'].join('\n');
    const { groups, skipped } = aggregateSurvey(csv);
    expect(skipped).toBe(1);
    expect(groups).toEqual([{ group: '営業部', n: 5, scores: { awareness: 4, desire: 2.4, knowledge: 3, ability: 3, reinforcement: 2 } }, { group: '経理部', n: 1, scores: { awareness: 5, desire: 5, knowledge: 5, ability: 5, reinforcement: 5 } }]);
    const merged = mergeSurvey(ba.stakeholders!, groups, '分析担当', '2026-12-08T00:00:00Z', (i) => `sh-new-${i}`);
    expect(merged.find((s) => s.id === 'sh-sales')).toMatchObject({ respondents: 5, by: '分析担当', adkar: { desire: 2.4 } });
    expect(merged.find((s) => s.id === 'sh-finance')).toMatchObject({ respondents: 1 });
    expect(adkarViews(merged, 'ja').find((v) => v.id === 'sh-finance')!.suppressed).toBe(true);
    const added = mergeSurvey([], groups, '分析担当', '2026-12-08T00:00:00Z', (i) => `sh-new-${i}`);
    expect(added.map((s) => s.id)).toEqual(['sh-new-0', 'sh-new-1']);
  });
});

describe('FR-402 edits and the extension', () => {
  it('keeps items a person wrote (by) without a source, drops unsourced pack items, and edits stay pure', () => {
    const clean = sanitizeBusinessAnalysis({
      risks: [{ id: 'r1', title: 'x', category: 'legal', controls: [], by: '担当', at: '2026-12-08' }, { id: 'r2', title: 'y', category: 'legal', controls: [] }],
      journeys: [{ id: 'j1', name: 'J', stages: [{ id: 's1', name: 'S', stageIds: ['st-none'] }], by: '担当' }],
    }, { stageIds: new Set(['st-a']) });
    expect(clean!.risks!.map((r) => r.id)).toEqual(['r1']);
    expect(clean!.journeys![0]!.stages[0]!.stageIds).toEqual([]);
    const base = { capabilities: [{ id: 'cap-1', name: 'A', sourceIds: ['s'] }, { id: 'cap-2', name: 'B', parentId: 'cap-1', sourceIds: ['s'] }] };
    const removed = removeItem(base, 'capabilities', 'cap-1');
    expect(removed.capabilities).toEqual([{ id: 'cap-2', name: 'B', sourceIds: ['s'] }]);
    expect(base.capabilities).toHaveLength(2);
    expect(upsertItem(base, 'capabilities', { id: 'cap-2', name: 'B2', sourceIds: [] }).capabilities![1]!.name).toBe('B2');
    expect(freeId(base, 'capabilities', 'cap')).toBe('cap-3');
    expect(setMining(setMining(base, mine()), null)).toEqual(base);
  });
});
