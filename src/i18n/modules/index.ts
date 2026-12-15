import { wsJa } from './ws.ja.ts';
import { wsEn } from './ws.en.ts';
import { showJa } from './show.ja.ts';
import { showEn } from './show.en.ts';
import { inkJa } from './ink.ja.ts';
import { inkEn } from './ink.en.ts';
import { tdJa } from './td.ja.ts';
import { tdEn } from './td.en.ts';
import { bpJa } from './bp.ja.ts';
import { bpEn } from './bp.en.ts';
import { projJa } from './proj.ja.ts';
import { projEn } from './proj.en.ts';
import { ucJa } from './uc.ja.ts';
import { ucEn } from './uc.en.ts';
import { aiJa } from './ai.ja.ts';
import { aiEn } from './ai.en.ts';
import { opsJa } from './ops.ja.ts';
import { opsEn } from './ops.en.ts';
import { dlvJa } from './dlv.ja.ts';
import { dlvEn } from './dlv.en.ts';
import { entryJa } from './entry.ja.ts';
import { entryEn } from './entry.en.ts';
import { solJa } from './sol.ja.ts';
import { solEn } from './sol.en.ts';
import { stgJa } from './stg.ja.ts';
import { stgEn } from './stg.en.ts';
import { resJa } from './res.ja.ts';
import { resEn } from './res.en.ts';
import { valJa } from './val.ja.ts';
import { valEn } from './val.en.ts';
import { ckJa } from './ck.ja.ts';
import { ckEn } from './ck.en.ts';
import { aifJa } from './aif.ja.ts';
import { aifEn } from './aif.en.ts';
import { baJa } from './ba.ja.ts';
import { baEn } from './ba.en.ts';
import { whyJa } from './why.ja.ts';
import { whyEn } from './why.en.ts';

/** Feature-module dictionaries. Keys are prefixed with the module name, so modules never collide (checked by tests). */
export const moduleDictionaries = {
  ws: { ja: wsJa, en: wsEn },
  show: { ja: showJa, en: showEn },
  ink: { ja: inkJa, en: inkEn },
  td: { ja: tdJa, en: tdEn },
  bp: { ja: bpJa, en: bpEn },
  proj: { ja: projJa, en: projEn },
  uc: { ja: ucJa, en: ucEn },
  ai: { ja: aiJa, en: aiEn },
  ops: { ja: opsJa, en: opsEn },
  dlv: { ja: dlvJa, en: dlvEn },
  entry: { ja: entryJa, en: entryEn },
  sol: { ja: solJa, en: solEn },
  stg: { ja: stgJa, en: stgEn },
  res: { ja: resJa, en: resEn },
  val: { ja: valJa, en: valEn },
  ck: { ja: ckJa, en: ckEn },
  aif: { ja: aifJa, en: aifEn },
  ba: { ja: baJa, en: baEn },
  why: { ja: whyJa, en: whyEn },
} as const;

export const modulesJa = { ...wsJa, ...showJa, ...inkJa, ...tdJa, ...bpJa, ...projJa, ...ucJa, ...aiJa, ...opsJa, ...dlvJa, ...entryJa, ...solJa, ...stgJa, ...resJa, ...valJa, ...ckJa, ...aifJa, ...baJa, ...whyJa };
export const modulesEn: Record<keyof typeof modulesJa, string> = { ...wsEn, ...showEn, ...inkEn, ...tdEn, ...bpEn, ...projEn, ...ucEn, ...aiEn, ...opsEn, ...dlvEn, ...entryEn, ...solEn, ...stgEn, ...resEn, ...valEn, ...ckEn, ...aifEn, ...baEn, ...whyEn };
