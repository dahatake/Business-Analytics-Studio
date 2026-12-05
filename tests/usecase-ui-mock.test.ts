import { describe, expect, it } from 'vitest';
import { loaded } from '../src/data/pack.ts';
import { demoUseCases } from '../src/modules/usecases/seed.ts';
import { parseUiMock, uiMockContext, uiMockRequest, UiMockError, uiMockVisible, type UiMockContext, type UiMockRecord } from '../src/modules/usecases/uiMock.ts';

const seed = demoUseCases()[0]!;
const ctx = (pattern: UiMockContext['pattern'], audience: UiMockContext['audience'] = 'internal') =>
  uiMockContext({ uc: seed, pack: loaded, lang: 'en', audience, pattern, company: 'Contoso', project: 'Demo' });

const screen = (id: string, blocks: unknown[]) => ({ id, title: `Screen ${id}`, purpose: 'Do the step', blocks });
const answer = (pattern: string, screens: unknown[]) => JSON.stringify({ pattern, title: 'Mock', rationale: 'Fits the persona.', screens });

describe('FR-393 Copilot UI mock', () => {
  it('asks for the requested pattern with the project data and no markup', () => {
    const req = uiMockRequest(ctx('chat'), 'p1');
    expect(req.use).toBe('deliverableDraft');
    expect(req.stage).toBe(`usecase-ui:${seed.id}`);
    expect(req.prompt).toContain('Use the UI pattern "chat".');
    expect(req.prompt).toContain('no markup');
    expect(JSON.parse(req.prompt.split('PROJECT DATA: ')[1]!).useCase.id).toBe(seed.id);
  });

  it('normalizes ids, table rows, links and empty selects', () => {
    const spec = parseUiMock(answer('app', [
      screen('s1', [
        { type: 'table', columns: ['A', 'B'], rows: [['1'], ['1', '2', '3']] },
        { type: 'form', fields: [{ label: 'Pick', input: 'select' }], submit: 'Save' },
        { type: 'actions', items: [{ label: 'Next', goTo: 's1-2' }, { label: 'Lost', goTo: 'nowhere' }] },
      ]),
      screen('s1', [{ type: 'text', text: 'Done' }]),
      screen('s1', [{ type: 'text', text: 'Again' }]),
    ]), ctx('auto'));
    expect(spec.screens.map((s) => s.id)).toEqual(['s1', 's1-2', 's1-3']);
    const [table, form, actions] = spec.screens[0]!.blocks;
    expect(table).toMatchObject({ rows: [['1', ''], ['1', '2']] });
    expect(form).toMatchObject({ fields: [{ input: 'text' }] });
    expect(actions).toEqual({ type: 'actions', items: [{ label: 'Next', goTo: 's1-2' }, { label: 'Lost' }] });
  });

  it('rejects answers that ignore the requested channel', () => {
    const appSpec = answer('app', [screen('s1', [{ type: 'text', text: 'Hi' }])]);
    expect(() => parseUiMock(appSpec, ctx('chat'))).toThrow(UiMockError);
    const chatWithoutChat = answer('chat', [screen('s1', [{ type: 'text', text: 'Hi' }])]);
    expect(() => parseUiMock(chatWithoutChat, ctx('auto'))).toThrowError(/chat block/);
    const board = answer('dashboard', [screen('s1', [{ type: 'list', items: [{ title: 'x' }] }])]);
    expect(() => parseUiMock(board, ctx('dashboard'))).toThrowError(/kpis or a chart/);
    expect(() => parseUiMock('<div>ui</div>', ctx('auto'))).toThrow(UiMockError);
  });

  it('accepts a chat mock with cards and suggestions', () => {
    const spec = parseUiMock(answer('chat', [screen('c1', [{
      type: 'chat',
      messages: [{ from: 'user', text: 'When can we ship?' }, { from: 'assistant', text: 'Friday.', card: { title: 'Order 12', facts: [{ label: 'ETA', value: 'Fri' }], actions: ['Notify'] } }],
      suggestions: ['Show stock'],
    }])]), ctx('chat'));
    expect(spec.pattern).toBe('chat');
  });

  it('validates linked sample datasets and rejects broken references or values', () => {
    const dataset = {
      id: 'orders', label: 'Orders',
      fields: [{ id: 'name', label: 'Order', input: 'text', required: true }, { id: 'status', label: 'Status', input: 'select', options: ['Open', 'Done'] }],
      rows: [['Order 1', 'Open']],
    };
    const make = (data: unknown, editScreen = 'edit') => JSON.stringify({
      pattern: 'app', title: 'Mock', rationale: 'For the team.', datasets: [data],
      screens: [
        screen('list', [{ type: 'recordTable', dataset: 'orders', editScreen }, { type: 'recordCount', dataset: 'orders', label: 'Orders' }]),
        screen('edit', [{ type: 'recordForm', dataset: 'orders' }]),
      ],
    });
    expect(parseUiMock(make(dataset), ctx('app')).datasets?.[0]?.rows).toEqual([['Order 1', 'Open']]);
    expect(() => parseUiMock(make(dataset, 'missing'), ctx('app'))).toThrow(/edit screen/);
    expect(() => parseUiMock(make({ ...dataset, rows: [['Order 1', 'Unknown']] }), ctx('app'))).toThrow(/Invalid option/);
    expect(() => parseUiMock(make({ ...dataset, rows: [['Order 1']] }), ctx('app'))).toThrow(/match its fields/);
    expect(() => parseUiMock(make({ ...dataset, fields: [dataset.fields[0], dataset.fields[0]] }), ctx('app'))).toThrow(/unique/);
    expect(uiMockRequest(ctx('app'), 'p1').prompt).toContain('additional feature catalog selectively');
  });

  it('sends only shareable related data for an external audience', () => {
    const internal = ctx('auto').related.map((r) => r.id);
    const external = ctx('auto', 'external').related.map((r) => r.id);
    for (const id of external) expect(loaded.byId.get(id)?.classification).toBe('shareable');
    expect(external.every((id) => internal.includes(id))).toBe(true);
  });

  it('only exposes a saved UI externally while its original inputs remain shareable', () => {
    const record: UiMockRecord = {
      createdAt: '2026-11-29T00:00:00.000Z', requested: 'auto', lang: 'en', classification: 'shareable',
      inputEntityIds: ['issue-lead-time', 'src-annual-report'],
      spec: parseUiMock(answer('app', [screen('s1', [{ type: 'text', text: 'Example' }])]), ctx('auto')),
    };
    const current = { ...seed, relatedIds: [] };
    expect(uiMockVisible(record, current, 'external', loaded.byId)).toBe(true);
    expect(uiMockVisible({ ...record, inputEntityIds: undefined }, current, 'external', loaded.byId)).toBe(false);
    expect(uiMockVisible(record, { ...current, relatedIds: ['issue-skills'] }, 'external', loaded.byId)).toBe(true);
    const changed = new Map(loaded.byId);
    const source = changed.get('src-annual-report')!;
    const issue = changed.get('issue-lead-time')!;
    changed.set(issue.id, { ...issue, sourceIds: [] });
    changed.set(source.id, { ...source, classification: 'internal' });
    expect(uiMockVisible(record, current, 'external', changed)).toBe(false);
    changed.delete('issue-lead-time');
    expect(uiMockVisible(record, current, 'external', changed)).toBe(false);
    expect(uiMockVisible(record, current, 'internal', changed)).toBe(true);
  });
});
