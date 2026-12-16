import { describe, expect, it } from 'vitest';
import { DEFAULT_DECISION_MAKER, decisionMakerOf, draftPersona, expandTitle, jobFamily, personaLevel, readerOf, viewpointOf } from '../src/state/persona.ts';

describe('FR-415 persona draft from the directory', () => {
  it('expands directory abbreviations and reads the level (executive before manager before specialist)', () => {
    expect(expandTitle('Prin Sol Engineer Hub')).toBe('Principal Solution Engineer Hub');
    expect(personaLevel('Prin Sol Engineer Hub')).toBe('specialist');
    expect(personaLevel('Dir Sol Eng Mgmt Hub')).toBe('manager');
    expect(personaLevel('Senior Manager')).toBe('manager');
    expect(personaLevel('CVP, Commercial')).toBe('executive');
    expect(personaLevel('営業本部長')).toBe('executive');
    expect(personaLevel('Account Executive')).toBe('staff');
    expect(personaLevel('Analyst')).toBe('staff');
  });

  it('names the equivalent role at a typical company from the title and department', () => {
    expect(jobFamily('Prin Sol Engineer Hub', 'Microsoft Technology Center')).toBe('技術営業（プリセールス・ソリューション提案）');
    expect(jobFamily('Software Engineer')).toBe('エンジニア（技術職）');
    expect(jobFamily('部長', '経理部')).toBe('経理・財務');
    expect(jobFamily('Coordinator', '', 'en')).toBe('business function');
  });

  it('drafts the role, the general role, the view and the evidence it rests on', () => {
    const d = draftPersona({ jobTitle: 'Prin Sol Engineer Hub', department: 'Microsoft Technology Center', managerTitle: 'Dir Sol Eng Mgmt Hub', fetchedAt: '2026-12-16T01:00:00Z' }, 'ja');
    expect(d).toEqual({
      personaRole: 'Principal Solution Engineer Hub（Microsoft Technology Center）',
      personaGeneralRole: '技術営業（プリセールス・ソリューション提案）の上級専門職',
      personaLevel: 'specialist',
      viewpoint: 'worker',
      personaEvidence: 'Work IQ（Microsoft 365 の組織情報）: 役職「Prin Sol Engineer Hub」、部署「Microsoft Technology Center」、上長の役職「Dir Sol Eng Mgmt Hub」（2026-12-16 取得）',
    });
    const head = draftPersona({ jobTitle: 'Vice President', managerTitle: 'President' }, 'en');
    expect(head).toMatchObject({ personaLevel: 'executive', viewpoint: 'decision' });
    // An "executive" whose manager is not above them is read one level lower.
    expect(draftPersona({ jobTitle: 'General Manager', managerTitle: 'Director' }, 'en').personaLevel).toBe('manager');
  });

  it('always has a business decision maker, and sends only short one-line labels as the reader', () => {
    expect(decisionMakerOf(undefined, 'ja')).toBe(DEFAULT_DECISION_MAKER.ja);
    expect(decisionMakerOf({ decisionMaker: '  ' }, 'en')).toBe(DEFAULT_DECISION_MAKER.en);
    expect(viewpointOf({ personaLevel: 'executive' })).toBe('decision');
    expect(viewpointOf({ personaLevel: 'executive', viewpoint: 'worker' })).toBe('worker');
    expect(readerOf(undefined, 'ja')).toEqual({ viewpoint: 'worker', decisionMaker: DEFAULT_DECISION_MAKER.ja });
    const r = readerOf({ personaRole: `a\nb${'x'.repeat(100)}`, decisionMaker: 'CEO' }, 'en', 'decision');
    expect(r.viewpoint).toBe('decision');
    expect(r.self).toMatch(/^a bx+$/);
    expect(r.self!.length).toBe(80);
  });
});
