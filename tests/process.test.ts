import { describe, expect, it } from 'vitest';
import { WorkflowExtension } from '../src/data/extensionSchemas.ts';
import { samplePack } from '../src/data/sample.ts';
import { verifyPack } from '../src/data/verify.ts';
import { repairExtensions } from '../src/modules/project/packGenerate.ts';
import { demoWorkflow } from '../src/modules/process/demo.ts';
import {
  backEdges, buildProcess, criticalPath, flowEdges, GEO, ioAnalysis, layoutProcess, RECONCILE_TOLERANCE, reconcile, stepDelta, totals, waitHotspots, wipEstimate,
} from '../src/modules/process/model.ts';
import { removeStage } from '../src/modules/process/store.ts';
import { completeWorkflow, completeWorkflowWithRepair, DRAFT_LABOR_COST_PER_HOUR_JPY, DRAFT_METRIC_DEFAULTS, workflowGaps, workflowPrompt } from '../src/modules/process/workflowDraft.ts';
import { loc } from '../src/state/text.ts';
import { buildMeasurement, measurementPeriod } from '../src/modules/process/measurement.ts';
import { workflowAnswer } from './fixtures/workflow.ts';
import { metricStatus } from '../src/modules/process/model.ts';
import { changeCandidates, dataCoverage, leadTimeRange, valueBasis, valueClassSplit, valueLines } from '../src/modules/process/deep.ts';
import { BenefitLineSchema } from '../src/modules/project/valueModel.ts';

const demo = buildProcess(WorkflowExtension.parse(demoWorkflow));

describe('FR-380 business process model', () => {
  it('adds up the demo steps to the order-to-ship KPI in both states (as-is: current value, to-be: target)', () => {
    const [lead] = reconcile(demo, samplePack.entities);
    expect(lead!.kpiId).toBe('kpi-lead-time');
    const asIs = lead!.rows.find((r) => r.state === 'asIs')!;
    const toBe = lead!.rows.find((r) => r.state === 'toBe')!;
    expect(asIs.stepsHours! / 24).toBeCloseTo(16.96, 1);
    expect(Math.abs(asIs.gap!)).toBeLessThanOrEqual(RECONCILE_TOLERANCE);
    expect(Math.abs(toBe.gap!)).toBeLessThanOrEqual(RECONCILE_TOLERANCE);
    expect(toBe.stepsHours!).toBeLessThan(asIs.stepsHours!);
  });

  describe('evidence-aware process completion', () => {
    it('specifies allowed values and repairs only the invalid response field', async () => {
      const prompt = workflowPrompt(null, 'Purpose', 'en', []);
      expect(prompt).toContain('party.kind=customer|supplier|partner|regulator|department|team|other');
      const draft = workflowAnswer(prompt).workflow;
      const originalParty = draft.parties![0]!;
      const answer = { ...draft, parties: [{ ...originalParty, kind: 'employee' }, { id: 'outside', name: 'Supplier', side: 'external', kind: 'supplier' }] };
      const repairs: string[] = [];
      const result = await completeWorkflowWithRepair(null, answer, 'en', [], async (repairPrompt) => {
        repairs.push(repairPrompt);
        return { fixes: [{ path: ['parties', 0, 'kind'], value: 'team' }] };
      });
      expect(repairs).toHaveLength(1);
      expect(repairs[0]).toContain('"path":["parties",0,"kind"]');
      expect(result.parties).toMatchObject([{ ...originalParty, kind: 'team' }, { id: 'outside', kind: 'supplier' }]);
      expect(result.stages[0]!.id).toBe(draft.stages[0]!.id);
      expect(workflowGaps(result)).toEqual([]);
      expect(answer.parties[0]!.kind).toBe('employee');
    });

    it('applies only the corrections asked for and never changes another field', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'en', [])).workflow;
      const answer = { ...draft, parties: [{ ...draft.parties![0]!, kind: 'employee' }] };
      let attempts = 0;
      const result = await completeWorkflowWithRepair(null, answer, 'en', [], async () => {
        attempts++;
        return { fixes: [{ path: ['parties', 0, 'kind'], value: 'team' }, { path: ['title'], value: 'Changed' }] };
      });
      expect(attempts).toBe(1);
      expect(result.parties![0]!.kind).toBe('team');
      expect(result.title).toEqual(draft.title);
      expect(answer.parties[0]!.kind).toBe('employee');
    });

    it('D-63: drops a value the schema still rejects after the last repair instead of failing the run', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'en', [])).workflow;
      const answer = { ...draft, parties: [{ ...draft.parties![0]!, kind: 'employee' }] };
      let attempts = 0;
      const result = await completeWorkflowWithRepair(null, answer, 'en', [], async () => {
        attempts++;
        return { fixes: [{ path: ['title'], value: 'Changed' }] };
      });
      expect(attempts).toBe(2);
      expect(result.parties![0]!.id).toBe(draft.parties![0]!.id);
      expect(result.parties![0]!.kind).toBeUndefined();
      expect(workflowGaps(result)).toEqual([]);
    });

    it('treats null as an omitted value and asks for the missing numbers instead of failing the run', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'ja', [])).workflow;
      const answer = {
        ...draft, laborCostPerHourJpy: null, laborCostEvidence: null, draftNote: null,
        stages: draft.stages.map((s) => ({ ...s, team: null, asIs: { ...s.asIs, touchMinutes: null, evidence: null }, hiddenWork: null })),
      };
      const repairs: string[] = [];
      const result = await completeWorkflowWithRepair(null, answer, 'ja', [], async (repairPrompt) => {
        repairs.push(repairPrompt);
        const { problems } = JSON.parse(repairPrompt.split('\n').at(-1)!) as { problems: { path: (string | number)[] }[] };
        expect(problems.map((p) => p.path)).toEqual([['laborCostPerHourJpy'], ['stages', 0, 'asIs', 'touchMinutes']]);
        return { fixes: [{ path: ['laborCostPerHourJpy'], value: 4200 }, { path: ['stages', 0, 'asIs', 'touchMinutes'], value: 25 }] };
      });
      expect(repairs).toHaveLength(1);
      expect(repairs[0]).toContain('provisional');
      expect(result.laborCostPerHourJpy).toBe(4200);
      expect(result.laborCostEvidence!.status).toBe('estimate');
      expect(result.stages[0]!.asIs).toMatchObject({ touchMinutes: 25, waitHours: 4 });
      expect(result.stages[0]!.asIs!.evidence!.touchMinutes!.status).toBe('estimate');
      expect(workflowGaps(result)).toEqual([]);
    });

    it('fills numbers of a step whose whole as-is block was null without touching the other stages', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'en', [])).workflow;
      const answer = { ...draft, stages: draft.stages.map((s) => ({ ...s, asIs: null })) };
      const result = await completeWorkflowWithRepair(null, answer, 'en', [], async (repairPrompt) => {
        const { problems } = JSON.parse(repairPrompt.split('\n').at(-1)!) as { problems: { path: (string | number)[] }[] };
        return { fixes: problems.map((p) => ({ path: p.path, value: p.path.at(-1) === 'firstPassPct' ? 80 : 2 })) };
      });
      expect(result.stages[0]!.asIs).toMatchObject({ touchMinutes: 2, waitHours: 2, volumePerMonth: 2, firstPassPct: 80, people: 2, basis: 'estimate' });
      expect(result.stages).toHaveLength(draft.stages.length);
    });

    it('repairs the measured failure in one call: 14 steps with every number null and an invalid evidence status', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'ja', [])).workflow;
      const nulls = { touchMinutes: null, waitHours: null, volumePerMonth: null, firstPassPct: null, people: null };
      for (const status of ['missing', null, undefined]) {
        const answer = {
          ...draft, laborCostPerHourJpy: null, laborCostEvidence: { status, method: '資料に記載なし', sourceIds: [] },
          stages: Array.from({ length: 14 }, (_, i) => ({
            ...draft.stages[0]!, id: `s${i}`, next: i < 13 ? [`s${i + 1}`] : [],
            asIs: { ...nulls, basis: 'provisional', evidence: { touchMinutes: { status: 'none', method: '' } } },
            toBe: { ...draft.stages[0]!.toBe!, basis: 'guess', metrics: { ...nulls } },
          })),
        };
        let calls = 0;
        const result = await completeWorkflowWithRepair(null, answer, 'ja', [], async (repairPrompt) => {
          calls++;
          const { problems, contexts } = JSON.parse(repairPrompt.split('\n').at(-1)!) as { problems: { path: (string | number)[]; message: string }[]; contexts: unknown[] };
          expect(problems).toHaveLength(1 + 14 * 5 * 2);
          expect(problems.every((p) => p.message.startsWith('Missing required value'))).toBe(true);
          expect(contexts).toHaveLength(15);
          return { fixes: problems.map((p) => ({ path: p.path, value: p.path.at(-1) === 'laborCostPerHourJpy' ? 4500 : 1, note: 'extra keys are ignored' })) };
        });
        expect(calls).toBe(1);
        expect(workflowGaps(result)).toEqual([]);
        expect(result.laborCostEvidence!.status).toBe('estimate');
        expect(result.stages[13]!.asIs).toMatchObject({ touchMinutes: 1, basis: 'estimate' });
        expect(result.stages[13]!.toBe!.basis).toBe('hypothesis');
      }
    });

    it('D-63: drafts what the repair calls leave open (measured 2026-11-29: 141 numbers, the model filled only people)', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'ja', [])).workflow;
      const nulls = { touchMinutes: null, waitHours: null, volumePerMonth: null, firstPassPct: null };
      const answer = {
        ...draft, laborCostPerHourJpy: null,
        stages: [
          { ...draft.stages[0]!, id: 'a', next: ['b'], asIs: { ...nulls, people: 2 }, toBe: { ...draft.stages[0]!.toBe!, metrics: { ...nulls } } },
          { ...draft.stages[0]!, id: 'b', next: [], asIs: { ...nulls, touchMinutes: 40 }, toBe: { ...draft.stages[0]!.toBe!, metrics: undefined } },
          { ...draft.stages[0]!, id: 'c', next: [], inputs: [], outputs: [], activities: [], data: [], description: undefined, partyId: undefined, asIs: undefined, toBe: undefined },
        ],
      };
      let attempts = 0;
      const result = await completeWorkflowWithRepair(null, answer, 'ja', [], async (prompt) => {
        attempts++;
        expect(prompt).not.toContain('leave that path out');
        const { problems } = JSON.parse(prompt.split('\n').at(-1)!) as { problems: { path: (string | number)[] }[] };
        return { fixes: problems.filter((p) => p.path.at(-1) === 'people').map((p) => ({ path: p.path, value: 3 })) };
      });
      expect(attempts).toBe(2);
      expect(workflowGaps(result)).toEqual([]);
      expect(result.laborCostPerHourJpy).toBe(DRAFT_LABOR_COST_PER_HOUR_JPY);
      expect(result.laborCostEvidence).toMatchObject({ status: 'estimate', method: expect.stringContaining('自動補完') });
      const [a, b, c] = result.stages;
      // Another step states 40 minutes: its median is used; nothing states a wait, so the default is used.
      expect(a!.asIs).toMatchObject({ touchMinutes: 40, waitHours: DRAFT_METRIC_DEFAULTS.waitHours, people: 2, basis: 'estimate' });
      expect(a!.asIs!.evidence!.touchMinutes).toMatchObject({ status: 'estimate', method: expect.stringContaining('中央値') });
      expect(a!.asIs!.evidence!.waitHours!.method).toContain('既定');
      // The to-be number is assumed unchanged from the as-is one; the value the repair gave (people) is kept.
      expect(a!.toBe!.metrics).toMatchObject({ touchMinutes: 40, people: 3 });
      expect(a!.toBe!.metrics!.evidence!.touchMinutes!.method).toContain('現状から変わらない');
      expect(b!.asIs!.touchMinutes).toBe(40);
      expect(c).toMatchObject({ partyId: b!.partyId, phaseId: b!.phaseId, toBe: { change: 'keep', basis: 'hypothesis' } });
      expect(JSON.stringify([c!.description, c!.activities, c!.outputs, c!.data, c!.inputs])).toContain('要確認');
      expect(loc(result.draftNote!, 'ja')).toContain('自動補完');
    });

    it('accepts an empty correction list and drafts the fields that are still missing', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'ja', [])).workflow;
      let attempts = 0;
      const result = await completeWorkflowWithRepair(null, { ...draft, laborCostPerHourJpy: null }, 'ja', [], async () => {
        attempts++;
        return { fixes: [] };
      });
      expect(attempts).toBe(2);
      expect(result.laborCostPerHourJpy).toBe(DRAFT_LABOR_COST_PER_HOUR_JPY);
      expect(workflowGaps(result)).toEqual([]);
    });

    it('repairs duplicate ids and dangling references in the answer instead of failing the run (D-58)', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'ja', [])).workflow;
      const stage = draft.stages[0]!;
      const answer = {
        ...draft,
        parties: [draft.parties![0]!, { ...draft.parties![0]!, name: '別の部署' }, { ...draft.parties![0]! }],
        phases: [draft.phases![0]!, draft.phases![0]!],
        stages: [
          { ...stage, id: 'a', next: ['a', 'ghost', 'b'], partyId: 'nobody', toBe: { ...stage.toBe!, into: 'ghost' } },
          { ...stage, id: 'b', next: [], inputs: [{ name: '依頼', form: 'email', partyId: 'nobody' }] },
          { ...stage, id: 'b', name: '同じ id の別の段', next: [] },
          { ...stage, id: 'a', next: ['a', 'ghost', 'b'], partyId: 'nobody', toBe: { ...stage.toBe!, into: 'ghost' } },
        ],
        loops: [{ id: 'l', from: 'b', to: 'a', kind: 'rework' }, { id: 'l', from: 'b', to: 'a', kind: 'rework' }, { id: 'l2', from: 'ghost', to: 'a', kind: 'rework' }],
      };
      const result = await completeWorkflowWithRepair(null, answer, 'ja', [], async (repairPrompt) => {
        const { problems } = JSON.parse(repairPrompt.split('\n').at(-1)!) as { problems: { path: (string | number)[]; message: string }[] };
        return { fixes: problems.map((p) => ({ path: p.path, value: p.path.at(-1) === 'partyId' ? draft.parties![0]!.id : 1 })) };
      });
      expect(result.stages.map((s) => s.id)).toEqual(['a', 'b', 'b-2']);
      expect(result.parties!.map((p) => p.id)).toEqual([draft.parties![0]!.id, `${draft.parties![0]!.id}-2`]);
      expect(result.phases).toHaveLength(1);
      expect(result.loops).toHaveLength(1);
      expect(result.stages[0]!.next).toEqual(['a', 'b']);
      expect(result.stages[0]!.partyId).toBe(draft.parties![0]!.id);
      expect(result.stages[0]!.toBe!.into).toBeUndefined();
      expect(workflowGaps(result)).toEqual([]);
      expect(() => completeWorkflow(null, answer, 'ja', [])).not.toThrow(/Duplicate|Invalid workflow/);
    });

    it('makes a stored process with repeated ids consistent before completing it, in the prompt and in the result', async () => {
      const original = WorkflowExtension.parse({
        phases: [{ id: 'p', name: '受付' }, { id: 'p', name: '受付' }],
        stages: [{ id: 's', name: '既存', next: ['s'] }, { id: 's', name: '既存の別案' }, { id: 's', name: '既存', next: ['s'] }],
      });
      expect(JSON.parse(workflowPrompt(original, 'Purpose', 'ja', []).split('\n')[2]!).existing.stages.map((s: { id: string }) => s.id)).toEqual(['s', 's-2']);
      const draft = workflowAnswer(workflowPrompt(original, 'Purpose', 'ja', [])).workflow;
      const result = await completeWorkflowWithRepair(original, draft, 'ja', [], async () => ({ fixes: [] }));
      expect(result.stages.map((s) => s.id)).toEqual(['s', 's-2']);
      expect(result.phases!.map((p) => p.id)).toEqual(['p']);
      expect(completeWorkflow(original, draft, 'ja', []).stages.map((s) => s.id)).toEqual(['s', 's-2']);
    });

    it('does not let a draft stage that repeats an existing stage id duplicate it', () => {
      const original = WorkflowExtension.parse({ stages: [{ id: 's', name: '既存' }] });
      const draft = workflowAnswer(workflowPrompt(original, 'Purpose', 'ja', [])).workflow;
      const result = completeWorkflow(original, { ...draft, stages: [...draft.stages, { ...draft.stages[0]!, name: '同じ id' }] }, 'ja', []);
      expect(result.stages.map((s) => s.id)).toEqual(['s', 's-2']);
    });

    it('does not request repairs for a valid workflow', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'en', [])).workflow;
      let calls = 0;
      await completeWorkflowWithRepair(null, draft, 'en', [], async () => { calls++; return {}; });
      expect(calls).toBe(0);
    });

    it('propagates a repair transport failure rather than treating it as invalid data', async () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'en', [])).workflow;
      const answer = { ...draft, parties: [{ ...draft.parties![0]!, kind: 'employee' }] };
      const failure = new Error('transport failed');
      await expect(completeWorkflowWithRepair(null, answer, 'en', [], async () => { throw failure; })).rejects.toBe(failure);
    });

    it('fills every missing metric but preserves edited values, references and provenance', () => {
      const original = WorkflowExtension.parse({
        stages: [{ id: 's', name: '独自の受付', asIs: { touchMinutes: 0, basis: 'stated' }, inputs: ['実際の依頼'] }],
      });
      const prompt = workflowPrompt(original, '受付を改善', 'ja', []);
      const result = completeWorkflow(original, workflowAnswer(prompt).workflow, 'ja', []);
      expect(workflowGaps(result)).toEqual([]);
      expect(result.stages[0]).toMatchObject({ id: 's', name: '独自の受付', inputs: ['実際の依頼'], asIs: { touchMinutes: 0 } });
      expect(result.stages[0]!.asIs!.evidence!.waitHours!.status).toBe('estimate');
      expect(result.stages[0]!.asIs!.evidence!.touchMinutes!.status).toBe('stated');
      expect(result.laborCostEvidence!.status).toBe('estimate');
    });

    it('drafts an incomplete answer and drops references to nothing instead of failing', () => {
      const bare = completeWorkflow(null, { stages: [{ id: 's', name: 'S' }] }, 'ja', []);
      expect(workflowGaps(bare)).toEqual([]);
      expect(bare.stages[0]!.asIs!.evidence!.touchMinutes!.status).toBe('estimate');
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'en', [])).workflow;
      draft.stages[0]!.next = ['missing'];
      expect(completeWorkflow(null, draft, 'en', []).stages[0]!.next).toEqual([]);
    });

    it('downgrades unsupported measured claims, retaining only exact quoted stated numbers', () => {
      const draft = workflowAnswer(workflowPrompt(null, 'Purpose', 'en', [])).workflow;
      draft.stages[0]!.asIs!.evidence = {
        touchMinutes: { status: 'measured', method: 'AI says measured', sourceIds: ['s'], quote: '30 minutes' },
        waitHours: { status: 'stated', method: 'Quoted', sourceIds: ['s'], quote: 'wait 4 hours' },
      };
      const result = completeWorkflow(null, draft, 'en', [{ ref: 's', text: 'wait 4 hours' }]);
      expect(result.stages[0]!.asIs!.evidence).toMatchObject({ touchMinutes: { status: 'estimate' }, waitHours: { status: 'stated' } });
      const view = buildProcess(result);
      expect(metricStatus(view.steps[0]!.asIs, 'touchMinutes')).toEqual(['estimate']);
    });
  });

  describe('work-record measurement', () => {
    const period = { start: '2026-11-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z' };
    const record = (id: string, kind: 'calendar' | 'worklog' | 'email' | 'chat', start: string, end?: string) => ({
      id, kind, category: kind === 'worklog' ? '実作業' : '案件A', description: '根拠から分類', start, end, ref: 's',
      quote: `${id} ${start} ${end ?? ''}${kind === 'worklog' ? ' actual work' : ''}`,
    });
    it('uses a calendar month with month-end clamping and validates custom dates', () => {
      const p = measurementPeriod({ processPeriod: 'month', processPeriodStart: '', processPeriodEnd: '' }, new Date(2026, 2, 31, 12));
      expect(new Date(p.start).getMonth()).toBe(1);
      expect(new Date(p.start).getDate()).toBe(28);
      expect(() => measurementPeriod({ processPeriod: 'custom', processPeriodStart: '2026-02-30', processPeriodEnd: '2026-03-01' })).toThrow('date');
      expect(() => measurementPeriod({ processPeriod: 'custom', processPeriodStart: '2026-11-05', processPeriodEnd: '2026-11-01' })).toThrow('precede');
    });

    it('calculates from verified records, deduplicates, clips the period and removes overlapping scheduled time', () => {
      const records = [
        record('cal', 'calendar', '2026-11-01T09:00:00Z', '2026-11-01T10:00:00Z'),
        record('log', 'worklog', '2026-11-01T09:30:00Z', '2026-11-01T10:30:00Z'),
        record('email', 'email', '2026-11-01T11:00:00Z'),
        record('chat', 'chat', '2026-11-01T11:05:00Z'),
        record('clip', 'calendar', '2026-10-31T23:30:00Z', '2026-11-01T00:30:00Z'),
      ];
      const source = { ref: 's', title: '原記録', url: '', text: records.map((r) => r.quote).join('\n') };
      const result = buildMeasurement({ records: [...records, records[2], { ...records[0], id: 'invented' }], warnings: [] }, [source], period, '自分', 'UTC', null, 'ja');
      expect(result.records).toHaveLength(5);
      expect(result.categories.find((c) => c.name === '実作業')!.measuredMinutes).toBe(60);
      expect(result.categories.find((c) => c.name === '案件A')).toMatchObject({ calendarMinutes: 60, emailCount: 1, chatCount: 1, estimatedMinutes: 64 });
      expect(result.categories.reduce((n, c) => n + c.sharePct, 0)).toBeCloseTo(100);
      expect(result.coverage).toBe('partial');
      expect(result.warnings.join(' ')).toContain('重複');
      expect(result.warnings.join(' ')).toContain('invented');
    });

    it('never labels a scheduled meeting as actual work and never saves an empty retrieval as zero', () => {
      const r = record('meeting', 'worklog', '2026-11-01T09:00:00Z', '2026-11-01T10:00:00Z');
      r.quote = 'meeting 2026-11-01T09:00:00Z 2026-11-01T10:00:00Z scheduled';
      expect(() => buildMeasurement({ records: [r] }, [{ ref: 's', title: '', url: '', text: r.quote }], period, 'me', 'UTC', null, 'ja')).toThrow('原記録');
      expect(() => buildMeasurement({ records: [] }, [], period, 'me', 'UTC', null, 'ja')).toThrow('原記録');
    });
  });

  it('bypasses removed and combined steps in the to-be flow and counts them as fully removed', () => {
    const toBe = flowEdges(demo, 'toBe');
    expect(toBe).toContainEqual(['st-request', 'st-quote']);
    expect(toBe).toContainEqual(['st-order-entry', 'st-plan']);
    expect(toBe.flat()).not.toContain('st-order-confirm');
    expect(flowEdges(demo, 'asIs')).toContainEqual(['st-request', 'st-stock-check']);
    expect(stepDelta(demo.byId.get('st-stock-check')!)).toEqual({ lead: -1, effort: -1 });
    expect(criticalPath(demo, 'toBe')!.ids).not.toContain('st-ship-instr');
  });

  it('keeps the own lead time apart from outside waiting; the working share falls while the own time shrinks 3x', () => {
    const a = totals(demo, 'asIs');
    const b = totals(demo, 'toBe');
    expect(a.ownLeadHours! / 24).toBeCloseTo(22.8, 1);
    expect(b.ownLeadHours! / 24).toBeCloseTo(7.5, 1);
    expect(a.ownLeadHours! + a.externalHours!).toBeCloseTo(a.leadHours!, 6);
    // The working share is a diagnosis: it can fall when the process improves, so it must not be read as better/worse.
    expect(b.efficiency!).toBeLessThan(a.efficiency!);
    expect(b.ownLeadHours!).toBeLessThan(a.ownLeadHours!);
  });

  it('estimates work in process by Little\'s law and lists the own steps that wait longest', () => {
    const invoice = demo.byId.get('st-invoice')!;
    expect(wipEstimate(invoice.asIs)).toBeCloseTo((120 / 730) * (0.58333 + 96), 1);
    expect(wipEstimate({ touchMin: 10, waitH: null, volume: null, firstPass: null, people: null, estimate: false })).toBeNull();
    const hot = waitHotspots(demo, 'asIs', 3);
    expect(hot.map((h) => h.stepId)).toEqual(['st-plan', 'st-invoice', 'st-make']);
    expect(hot.every((h) => demo.lanes.find((l) => l.id === demo.byId.get(h.stepId)!.laneId)!.side === 'internal')).toBe(true);
    expect(waitHotspots(demo, 'asIs', 100).reduce((n, h) => n + h.share, 0)).toBeCloseTo(1, 6);
  });

  it('turns time into people and money, and leaves money out without a rate', () => {
    const a = totals(demo, 'asIs');
    const b = totals(demo, 'toBe');
    expect(a.effortHours).toBeCloseTo(1423, 0);
    expect(b.effortHours).toBeCloseTo(773.5, 1);
    expect(a.costJpy).toBeCloseTo(1423 * 4500, 0);
    expect(b.steps).toBe(a.steps - 3 + 1);
    expect(b.hiddenWork).toBeLessThan(a.hiddenWork);
    const noRate = buildProcess(WorkflowExtension.parse({ ...demoWorkflow, laborCostPerHourJpy: undefined }));
    expect(totals(noRate, 'asIs').costJpy).toBeNull();
  });

  it('draws a next that goes back as a loop, not as flow', () => {
    const w = WorkflowExtension.parse({ stages: [
      { id: 'a', name: 'A', next: ['b'] }, { id: 'b', name: 'B', next: ['c'] }, { id: 'c', name: 'C', next: ['a'] },
    ] });
    expect(backEdges(buildProcess(w).steps)).toEqual([['c', 'a']]);
    const v = buildProcess(w);
    expect(v.loops).toMatchObject([{ from: 'c', to: 'a', implicit: true }]);
    expect(flowEdges(v, 'asIs')).not.toContainEqual(['c', 'a']);
    expect(criticalPath(v, 'asIs')!.ids).toEqual(['a', 'b', 'c']);
  });

  it('keeps outside parties above the company and every step in the same place in both states', () => {
    const layout = layoutProcess(demo);
    const external = layout.lanes.filter((l) => l.side === 'external');
    const internal = layout.lanes.filter((l) => l.side === 'internal');
    expect(Math.max(...external.map((l) => l.y))).toBeLessThan(layout.internalTop);
    expect(Math.min(...internal.map((l) => l.y))).toBe(layout.internalTop);
    expect(layout.steps.size).toBe(demo.steps.length);
    const cols = (id: string) => layout.steps.get(id)!.col;
    expect(cols('st-quote')).toBeGreaterThan(cols('st-stock-check'));
    expect(cols('st-make')).toBeGreaterThan(cols('st-supply'));
  });

  it('FR-389: stretches the columns to a wide canvas but never narrows them', () => {
    const base = layoutProcess(demo);
    expect(base.colW).toBe(GEO.colW);
    const wide = layoutProcess(demo, 3);
    expect(wide.colW).toBeGreaterThan(GEO.colW);
    expect(wide.colW).toBeLessThanOrEqual(GEO.maxColW);
    expect(wide.width / wide.height).toBeGreaterThan(base.width / base.height);
    expect(wide.cardW - GEO.cardW).toBe(wide.colW - GEO.colW);
    expect(layoutProcess(demo, 0.5).colW).toBe(GEO.colW);
  });

  it('reads an older pack workflow (team names, plain inputs, no numbers)', () => {
    const v = buildProcess(WorkflowExtension.parse({ stages: [
      { id: 's1', name: { ja: '受付', en: 'Intake' }, team: 'Sales', inputs: ['Request'], outputs: ['Ticket'], next: ['s2'] },
      { id: 's2', name: 'Fulfil', team: 'Ops', inputs: ['Ticket'], outputs: [] },
    ] }));
    expect(v.lanes.map((l) => [l.side, l.name])).toEqual([['internal', 'Sales'], ['internal', 'Ops']]);
    expect(v.phases).toHaveLength(1);
    expect(v.hasToBe).toBe(false);
    expect(totals(v, 'asIs')).toMatchObject({ leadHours: 0, unknownOnPath: 2, effortHours: null });
    expect(ioAnalysis(v, 'asIs').map((r) => r.status)).toEqual(['partial', 'missing']);
  });

  it('verifies references of the process and keeps the demo valid', () => {
    const ok = verifyPack({ ...samplePack, extensions: { workflow: demoWorkflow } });
    expect(ok.problems.filter((i) => i.path.startsWith('extensions.workflow'))).toEqual([]);
    const broken = { ...demoWorkflow, stages: demoWorkflow.stages.map((s, i) => (i === 1 ? { ...s, partyId: 'party-missing' } : s)), loops: [{ id: 'l', from: 'st-x', to: 'st-make', kind: 'rework' }] };
    const bad = verifyPack({ ...samplePack, extensions: { workflow: broken } }).problems.filter((i) => i.code === 'DANGLING_REF').map((i) => i.path);
    expect(bad).toEqual(expect.arrayContaining(['extensions.workflow.stages[1].partyId', 'extensions.workflow.loops[0].from']));
  });

  it('rejects duplicate workflow stage ids during pack verification', () => {
    const duplicate = {
      ...demoWorkflow,
      stages: [...demoWorkflow.stages, { ...demoWorkflow.stages[0]!, name: { ja: '同じ id の別工程', en: 'Another stage with the same id' } }],
    };
    const result = verifyPack({ ...samplePack, extensions: { workflow: duplicate } });
    expect(result.ok).toBe(false);
    expect(result.problems).toContainEqual(expect.objectContaining({
      severity: 'error',
      code: 'DUPLICATE_ID',
      path: `extensions.workflow.stages[${demoWorkflow.stages.length}].id`,
      cause: `Workflow stage id "${demoWorkflow.stages[0]!.id}" is not unique.`,
      causeJa: `業務プロセスの工程 id「${demoWorkflow.stages[0]!.id}」が重複しています。`,
    }));
  });

  it('removes a step together with every reference to it', () => {
    const next = removeStage(WorkflowExtension.parse(demoWorkflow), 'st-plan')!;
    expect(next.stages.some((s) => s.next.includes('st-plan'))).toBe(false);
    expect(next.loops!.some((l) => l.from === 'st-plan' || l.to === 'st-plan')).toBe(false);
    expect(WorkflowExtension.safeParse(next).success).toBe(true);
  });

  it('repairs a generated hidden workflow written as plain text', () => {
    const pack = repairExtensions({ entities: [], extensions: { workflow: { stages: [{ name: 'A', hiddenWork: 'Collect sheets by email' }] } } } as never) as { extensions: { workflow: unknown } };
    const w = WorkflowExtension.parse(pack.extensions.workflow);
    expect(w.stages[0]!.id).toBe('stage-1');
    expect(w.stages[0]!.hiddenWork).toEqual([{ name: 'Collect sheets by email' }]);
  });
});

describe('deeper analyses of the business process (run on request)', () => {
  const variant = (patch: (s: WorkflowExtension['stages'][number]) => WorkflowExtension['stages'][number], top: Partial<WorkflowExtension> = {}) =>
    buildProcess(WorkflowExtension.parse({ ...demoWorkflow, ...top, stages: demoWorkflow.stages.map(patch) }));
  const conversion = { low: 0.5, mode: 0.7, high: 0.9 };

  it('measures how much of the company\'s own data exists, leaving outside parties out', () => {
    const c = dataCoverage(demo, 'asIs');
    expect(c.steps + c.outsideSteps).toBe(totals(demo, 'asIs').steps);
    expect(c.outsideSteps).toBe(5);
    for (const f of c.fields) expect(f.stated + f.estimate + f.unlabelled + f.missing).toBe(c.steps);
    expect(c.core).toBeLessThanOrEqual(c.steps);
    // A number without a stated basis is counted as unlabelled, not as missing.
    expect(c.fields.find((f) => f.field === 'touchMinutes')!.unlabelled).toBeGreaterThan(0);
  });

  it('gives a single figure, not a range, when no step states a spread', () => {
    const r = leadTimeRange(demo, 'asIs');
    expect(r.rangedSteps).toBe(0);
    expect(r.total.low).toBeCloseTo(totals(demo, 'asIs').leadHours!, 6);
    expect(r.total.high).toBeCloseTo(r.total.point, 6);
    expect(r.own.point / 24).toBeCloseTo(22.79, 1);
  });

  it('turns a wait\'s shortest and longest into P10-P90 that match the triangular closed form, with the same result every time', () => {
    const v = variant((s) => (s.id === 'st-plan' ? { ...s, asIs: { ...s.asIs, waitMinHours: 50, waitMaxHours: 200 } } : s));
    const r = leadTimeRange(v, 'asIs');
    expect(r.rangedSteps).toBe(1);
    // st-plan waits 110 h (mode) between 50 and 200: P10 = 50 + sqrt(.1·150·60) = 80, P90 = 200 − sqrt(.1·150·90) ≈ 163.26.
    const rest = r.total.point - 110;
    expect(r.total.low).toBeCloseTo(rest + 80, -1);
    expect(r.total.high).toBeCloseTo(rest + 163.26, -1);
    expect(r.total.low).toBeLessThan(r.total.mid);
    expect(r.total.mid).toBeLessThan(r.total.high);
    expect(leadTimeRange(v, 'asIs')).toEqual(r);
    // A spread that does not enclose the stated wait is ignored on that side, never reversed.
    const odd = variant((s) => (s.id === 'st-plan' ? { ...s, asIs: { ...s.asIs, waitMinHours: 150, waitMaxHours: 60 } } : s));
    expect(leadTimeRange(odd, 'asIs').total.low).toBeCloseTo(leadTimeRange(odd, 'asIs').total.point, 6);
  });

  it('splits hands-on time by a person\'s class and never shows a value-added ratio without one', () => {
    expect(valueClassSplit(demo, 'asIs').valueAddedRatio).toBeNull();
    const v = variant((s) => (s.id === 'st-make' ? { ...s, valueClass: 'value' as const } : s.id === 'st-inspect' ? { ...s, valueClass: 'necessary' as const } : s));
    const x = valueClassSplit(v, 'asIs');
    expect(x.touch.value).toBeCloseTo(4, 6);
    expect(x.touch.value + x.touch.necessary + x.touch.waste + x.touch.unclassified).toBeCloseTo(totals(v, 'asIs').touchHours!, 6);
    expect(x.valueAddedRatio).toBeCloseTo(4 / x.ownLead!, 6);
    expect(x.classifiedShare).toBeGreaterThan(0);
    expect(x.classifiedShare).toBeLessThan(1);
  });

  it('prices saved hours only through the conversion share and the wage, and prices work in process only when given a value per item', () => {
    const b = valueBasis(demo, { valuePerItem: null });
    expect(b.effortSaved).toBeCloseTo(649.5, 6);
    expect(b.annualCostJpy).toBeCloseTo(649.5 * 12 * 4500, 0);
    expect(b.capitalJpy).toBeNull();
    const lines = valueLines(b, { conversion, valuePerItem: null }, { solutionId: 'sol-x', owner: 'Head of planning' });
    expect(lines.map((l) => l.id)).toEqual(['val-proc-sol-x-cost', 'val-proc-sol-x-capital']);
    for (const l of lines) expect(BenefitLineSchema.safeParse(l).success).toBe(true);
    expect(lines[0]!.amountJpy!.mode).toBeCloseTo(b.annualCostJpy!, 0);
    expect(lines[0]!.conversion).toEqual(conversion);
    expect(lines[0]!.basis).toBe('assumption');
    // Without the money one item ties up, the capital effect is counted, not priced.
    expect(lines[1]!.nature).toBe('quantifiable');
    expect(lines[1]!.amountJpy).toBeUndefined();
    const priced = valueLines(valueBasis(demo, { valuePerItem: 100_000 }), { conversion, valuePerItem: 100_000 }, { solutionId: 'sol-x', owner: 'o' })[1]!;
    expect(priced.nature).toBe('financial');
    expect(priced.amountJpy!.mode).toBeCloseTo(b.wipReduction! * 100_000, 0);
    expect(BenefitLineSchema.safeParse(priced).success).toBe(true);
  });

  it('proposes no line without a wage, or without a saving', () => {
    const noRate = valueBasis(variant((s) => s, { laborCostPerHourJpy: undefined }), { valuePerItem: null });
    expect(noRate.annualCostJpy).toBeNull();
    expect(valueLines(noRate, { conversion, valuePerItem: null }, { solutionId: 's', owner: 'o' }).map((l) => l.lever)).toEqual(['capital']);
    const unchanged = valueBasis(variant(({ toBe: _t, ...s }) => s), { valuePerItem: null });
    expect(unchanged.effortSaved).toBeCloseTo(0, 6);
    expect(valueLines(unchanged, { conversion, valuePerItem: null }, { solutionId: 's', owner: 'o' })).toEqual([]);
  });

  it('lists the changed steps with the biggest effort saving first', () => {
    const c = changeCandidates(demo);
    expect(c.every((x) => x.change !== 'keep')).toBe(true);
    expect(c[0]).toMatchObject({ stepId: 'st-stock-check', change: 'combine', effortSaved: 240 });
    const known = c.map((x) => x.effortSaved).filter((x): x is number => x !== null);
    expect([...known].sort((a, b) => b - a)).toEqual(known);
  });
});
