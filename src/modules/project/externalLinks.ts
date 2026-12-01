import { artifactName, ExternalLinksExtension, LINK_STEPS, WorkflowExtension, type LinkStep } from '../../data/extensionSchemas.ts';
import type { LoadedPack } from '../../data/pack.ts';
import type { Lang } from '../../i18n/core.ts';
import { createScopedStore } from '../../state/projects.ts';
import { loc, type Localizable } from '../../state/text.ts';

/**
 * FR-392: what the project connects to at business grain (other companies and departments, external APIs and external
 * data) with the improvement steps each one affects. One list feeds the external-links screen, every step's brief and
 * draft prompt and the requirements definition, so they can never name different partners.
 */

export type LinkPartner = NonNullable<ExternalLinksExtension['partners']>[number];
export type LinkResource = NonNullable<ExternalLinksExtension['resources']>[number];
export interface ExternalLinks {
  partners: LinkPartner[];
  resources: LinkResource[];
}
/** edited = changed in this project; pack = the pack's extension; derived = built from the pack's workflow parties; demo = sample data. */
export type LinksOrigin = 'edited' | 'pack' | 'derived' | 'demo' | 'none';

export const EMPTY_LINKS: ExternalLinks = { partners: [], resources: [] };
const l = (ja: string, en: string) => ({ ja, en });
const normalize = (x: ExternalLinksExtension): ExternalLinks => ({ partners: x.partners ?? [], resources: x.resources ?? [] });
export const linksEmpty = (links: ExternalLinks): boolean => !links.partners.length && !links.resources.length;

/** Demo company (sample pack): partners match the parties of the demo order-to-cash process. */
export const demoExternalLinks: ExternalLinks = {
  partners: [
    { id: 'link-customer', name: l('顧客（自動車・医療機器メーカーほか）', 'Customers (automotive, medical devices…)'), kind: 'company', relation: l('見積依頼を受け、納期を約束して出荷する相手。', 'Sends quote requests; receives the promised delivery date and shipments.'), partyId: 'party-customer', steps: ['asis', 'tobe', 'kpi', 'solution', 'deliverable'], sourceIds: ['src-interview'] },
    { id: 'link-supplier', name: l('素材・部品の仕入先', 'Material and parts suppliers'), kind: 'company', relation: l('調達の納期と数量を受け取る相手。計画の変更を伝える。', 'Gives procurement lead times and quantities; is told when the plan changes.'), partyId: 'party-supplier', steps: ['asis', 'tobe', 'solution'], sourceIds: ['src-interview'] },
    { id: 'link-sales', name: l('営業部', 'Sales'), kind: 'department', relation: l('顧客の見積依頼と注文を受け、納期と変更を伝える。', 'Receives quote requests and orders and communicates delivery dates and changes.'), partyId: 'party-sales', steps: ['asis', 'tobe', 'solution', 'deliverable'], sourceIds: ['src-interview'] },
    { id: 'link-planning', name: l('生産管理部', 'Production planning'), kind: 'department', relation: l('受注・在庫・能力を突き合わせて工場別の計画を作る。', 'Matches orders, stock and capacity to prepare each plant plan.'), partyId: 'party-planning', steps: ['asis', 'tobe', 'kpi', 'solution', 'deliverable'], sourceIds: ['src-interview'] },
    { id: 'link-scm', name: l('サプライチェーン部（調達・物流）', 'Supply chain (procurement, logistics)'), kind: 'department', relation: l('在庫・空き能力の回答を出し、出荷を手配する部署。', 'Answers stock and free capacity and arranges shipment.'), partyId: 'party-scm', steps: ['asis', 'tobe', 'solution', 'deliverable'], sourceIds: ['src-interview'] },
    { id: 'link-plant', name: l('工場（製造）', 'Plants (manufacturing)'), kind: 'department', relation: l('資材と計画を受け取り、製造と設備の運転を行う。', 'Receives materials and plans, manufactures products and operates machines.'), partyId: 'party-plant', steps: ['asis', 'tobe', 'kpi', 'solution', 'deliverable'], sourceIds: ['src-interview'] },
    { id: 'link-qa', name: l('品質保証部', 'Quality assurance'), kind: 'department', relation: l('製品を検査し、判定と記録を出荷へ引き継ぐ。', 'Inspects products and hands judgments and records to shipping.'), partyId: 'party-qa', steps: ['asis', 'tobe', 'kpi', 'solution', 'deliverable'], sourceIds: ['src-annual-report'] },
    { id: 'link-finance', name: l('経理部', 'Finance'), kind: 'department', relation: l('請求と入金の消込みを行い、売掛金の回収日数（DSO）を管理する部署。', 'Invoices and applies payments; owns the days sales outstanding (DSO).'), partyId: 'party-finance', steps: ['asis', 'kpi', 'deliverable'], sourceIds: ['src-interview'] },
  ],
  resources: [
    { id: 'res-carrier', name: l('運送会社の出荷追跡 API', 'Carrier shipment-tracking API'), type: 'api', provider: l('運送会社', 'Carriers'), direction: 'receive', purpose: l('出荷後の納期遅れを早く検知し、顧客へ知らせる。', 'Detects late deliveries early so customers can be told.'), steps: ['tobe', 'kpi', 'solution', 'deliverable'], sourceIds: ['src-interview'] },
    { id: 'res-credit', name: l('与信・企業信用データ', 'Credit and company-rating data'), type: 'data', provider: l('信用調査会社', 'Credit bureaus'), direction: 'receive', purpose: l('新規の受注前に与信を確かめ、回収日数の悪化を防ぐ。', 'Checks credit before new orders to keep days sales outstanding from rising.'), steps: ['asis', 'solution', 'deliverable'], sourceIds: ['src-interview'] },
  ],
};

/** Parties of a workflow as partners: customers, suppliers and other companies are companies; own departments are departments. */
export function partnersFromWorkflow(w: WorkflowExtension): LinkPartner[] {
  return (w.parties ?? []).map((p) => {
    const traded: Localizable[] = [];
    for (const s of w.stages) {
      for (const a of [...s.inputs, ...s.outputs]) {
        if (typeof a === 'object' && 'name' in a && a.partyId === p.id) traded.push(artifactName(a));
      }
    }
    const names = (lang: Lang) => [...new Set(traded.map((t) => loc(t, lang)))].join(lang === 'ja' ? '、' : ', ');
    return {
      id: `link-${p.id}`,
      name: p.name,
      kind: p.side === 'external' ? 'company' as const : 'department' as const,
      relation: traded.length ? l(`業務プロセスで受け渡すもの: ${names('ja')}`, `Handed over in the process: ${names('en')}`) : l('業務プロセスで関わる相手。', 'Takes part in the business process.'),
      partyId: p.id,
      steps: ['asis', 'tobe'] as LinkStep[],
      ...(p.sourceIds?.length ? { sourceIds: p.sourceIds } : {}),
    };
  });
}

/** The pack's links, else (sample) the demo's, else the partners its workflow already names. */
export function packExternalLinks(pack: LoadedPack): { links: ExternalLinks; origin: LinksOrigin } {
  const raw = pack.pack.extensions?.externalLinks;
  const own = ExternalLinksExtension.safeParse(raw);
  if (own.success) {
    const links = normalize(own.data);
    if (!linksEmpty(links)) return { links, origin: 'pack' };
  }
  const workflow = WorkflowExtension.safeParse(pack.pack.extensions?.workflow);
  if (workflow.success) {
    const partners = partnersFromWorkflow(workflow.data);
    if (partners.length) return { links: { partners, resources: [] }, origin: 'derived' };
  }
  if (pack.pack.isSample) return { links: demoExternalLinks, origin: 'demo' };
  return { links: EMPTY_LINKS, origin: 'none' };
}

/** The project's own edit of the links (scoped store, exported with the project file); the pack is never rewritten. */
export interface StoredLinks {
  links: unknown;
  /** The pack the edit started from; a different pack means the pack was replaced after editing. */
  basePackId: string;
  at: string;
}

export const LINKS_STORE = 'ops.externalLinks';
export const useLinksEdits = createScopedStore<StoredLinks | null>(LINKS_STORE, () => null);

export function effectiveExternalLinks(pack: LoadedPack, stored: StoredLinks | null): { links: ExternalLinks; origin: LinksOrigin } {
  if (stored && stored.basePackId === pack.pack.packId) {
    const r = ExternalLinksExtension.safeParse(stored.links);
    if (r.success) return { links: normalize(r.data), origin: 'edited' };
  }
  return packExternalLinks(pack);
}

/** For code that has no component state (briefs, drafts, requirements): the links as the project holds them now. */
export const externalLinksOf = (pack: LoadedPack): ExternalLinks => effectiveExternalLinks(pack, useLinksEdits.getState().value).links;

export function saveExternalLinks(pack: LoadedPack, links: ExternalLinks) {
  useLinksEdits.getState().set({ links, basePackId: pack.pack.packId, at: new Date().toISOString() });
}

/* ---------- Pure edits ---------- */

export function addPartner(links: ExternalLinks, partner: LinkPartner): ExternalLinks {
  return { ...links, partners: [...links.partners, partner] };
}

export function addResource(links: ExternalLinks, resource: LinkResource): ExternalLinks {
  return { ...links, resources: [...links.resources, resource] };
}

/** Removing a partner keeps the resources it provided; only the reference to it is dropped. */
export function removeLink(links: ExternalLinks, id: string): ExternalLinks {
  return {
    partners: links.partners.filter((p) => p.id !== id),
    resources: links.resources.filter((r) => r.id !== id).map((r) => {
      if (r.partnerId !== id) return r;
      const { partnerId: _drop, ...rest } = r;
      return rest;
    }),
  };
}

export function setLinkSteps(links: ExternalLinks, id: string, steps: LinkStep[]): ExternalLinks {
  const ordered = LINK_STEPS.filter((s) => steps.includes(s));
  return {
    partners: links.partners.map((p) => (p.id === id ? { ...p, steps: ordered } : p)),
    resources: links.resources.map((r) => (r.id === id ? { ...r, steps: ordered } : r)),
  };
}

/** A free id with a prefix, so an added item never collides with the pack's own. */
export function freeLinkId(links: ExternalLinks, prefix: 'link' | 'res'): string {
  const used = new Set([...links.partners, ...links.resources].map((x) => x.id));
  let n = used.size + 1;
  while (used.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/* ---------- Scope of impact ---------- */

export const stepsOf = (item: { steps?: LinkStep[] | undefined }): LinkStep[] => LINK_STEPS.filter((s) => item.steps?.includes(s));

/** What a step touches: the partners and resources whose scope of impact names it. */
export function linksForStep(links: ExternalLinks, step: LinkStep): ExternalLinks {
  return { partners: links.partners.filter((p) => p.steps?.includes(step)), resources: links.resources.filter((r) => r.steps?.includes(step)) };
}

/** Items that name no step, so no step's analysis shows them yet. */
export const unscopedLinks = (links: ExternalLinks): number =>
  [...links.partners, ...links.resources].filter((x) => !x.steps?.length).length;

/* ---------- Text for prompts and documents ---------- */

const KIND = { company: l('他の企業', 'Other company'), department: l('他の部署', 'Other department') } as const;
const TYPE = { api: l('外部 API', 'External API'), data: l('外部データ', 'External data') } as const;
const DIRECTION = { receive: l('受け取る', 'receive'), send: l('送る', 'send'), both: l('受け取り・送る', 'receive and send') } as const;

export const partnerKindLabel = (kind: LinkPartner['kind'], lang: Lang): string => KIND[kind][lang];
export const resourceTypeLabel = (type: LinkResource['type'], lang: Lang): string => TYPE[type][lang];
export const directionLabel = (direction: LinkResource['direction'], lang: Lang): string => DIRECTION[direction][lang];

export function partnerLine(p: LinkPartner, lang: Lang): string {
  const kind = partnerKindLabel(p.kind, lang);
  return `${loc(p.name, lang)}${lang === 'ja' ? `（${kind}）` : ` (${kind})`}: ${loc(p.relation, lang)}`;
}

export function resourceLine(r: LinkResource, lang: Lang): string {
  const detail = [resourceTypeLabel(r.type, lang), loc(r.provider, lang), directionLabel(r.direction, lang)].join(lang === 'ja' ? '・' : ', ');
  return `${loc(r.name, lang)}${lang === 'ja' ? `（${detail}）` : ` (${detail})`}: ${loc(r.purpose, lang)}`;
}

/** The links as plain JSON for a model prompt (names, kind, relation and scope only). */
export function linksForPrompt(links: ExternalLinks, lang: Lang, step?: LinkStep) {
  const scoped = step ? linksForStep(links, step) : links;
  return {
    partners: scoped.partners.map((p) => ({ id: p.id, name: loc(p.name, lang), kind: p.kind, relation: loc(p.relation, lang), steps: stepsOf(p) })),
    resources: scoped.resources.map((r) => ({ id: r.id, name: loc(r.name, lang), type: r.type, provider: loc(r.provider, lang), direction: r.direction, purpose: loc(r.purpose, lang), steps: stepsOf(r) })),
  };
}

/* ---------- Generated data ---------- */

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Reads generated or imported links defensively: an item that does not parse is dropped, ids are made unique,
 * and source ids, workflow parties, partners and steps that point nowhere are removed from the item that kept them.
 */
export function sanitizeExternalLinks(raw: unknown, known: { sourceIds?: Set<string>; partyIds?: Set<string>; entityIds?: Set<string> } = {}): ExternalLinksExtension | null {
  if (!isObj(raw)) return null;
  const used = new Set<string>(known.entityIds ?? []);
  const clean = (list: unknown, prefix: string, schema: typeof ExternalLinksExtension.shape.partners | typeof ExternalLinksExtension.shape.resources) => {
    const out: unknown[] = [];
    (Array.isArray(list) ? list : []).filter(isObj).forEach((item, i) => {
      const x: Record<string, unknown> = { ...item };
      if (typeof x.id !== 'string' || !x.id || used.has(x.id)) {
        let n = i + 1;
        while (used.has(`${prefix}-${n}`)) n++;
        x.id = `${prefix}-${n}`;
      }
      if (Array.isArray(x.sourceIds)) x.sourceIds = x.sourceIds.filter((s) => typeof s === 'string' && (!known.sourceIds || known.sourceIds.has(s)));
      if (typeof x.partyId === 'string' && known.partyIds && !known.partyIds.has(x.partyId)) delete x.partyId;
      if (Array.isArray(x.steps)) x.steps = [...new Set(x.steps.filter((s): s is LinkStep => (LINK_STEPS as readonly unknown[]).includes(s)))];
      const parsed = schema.safeParse([x]);
      if (!parsed.success) return;
      used.add(String(x.id));
      out.push(x);
    });
    return out;
  };
  const partners = clean(raw.partners, 'link', ExternalLinksExtension.shape.partners);
  const partnerIds = new Set(partners.map((p) => (p as { id: string }).id));
  const resources = clean(raw.resources, 'res', ExternalLinksExtension.shape.resources).map((r) => {
    const x = r as Record<string, unknown>;
    if (typeof x.partnerId === 'string' && !partnerIds.has(x.partnerId)) {
      const { partnerId: _drop, ...rest } = x;
      return rest;
    }
    return x;
  });
  if (!partners.length && !resources.length) return null;
  const parsed = ExternalLinksExtension.safeParse({ ...raw, partners, resources });
  return parsed.success ? parsed.data : null;
}
