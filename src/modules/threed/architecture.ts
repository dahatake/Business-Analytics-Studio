import { ArchitectureExtension } from '../../data/extensionSchemas.ts';
export { ArchitectureExtension } from '../../data/extensionSchemas.ts';
import { entitiesOf, getEntity, loaded, type LoadedPack } from '../../data/pack.ts';
import { isHidden } from '../../ui/cardSpecs.ts';
import type { Audience } from '../../state/settings.ts';
import type { MessageKey } from '../../i18n/core.ts';
import type { Label } from './model.ts';

export type ArchMode = 'asis' | 'tobe';
export type ArchView = ArchMode | 'compare';
export const ARCH_VIEWS: ArchView[] = ['compare', 'asis', 'tobe'];

/** Existing 3D links without an architecture state continue to open the future model. */
export function resolveArchView(arch: string | null, format: string | null): ArchView {
  if (arch === 'asis' || arch === 'tobe' || arch === 'compare') return arch;
  return format === '3d' ? 'tobe' : 'compare';
}

/** C4-like container layers, bottom (devices) to top (people-facing). */
export type ArchLayerId = 'edge' | 'data' | 'intelligence' | 'process' | 'experience';
export const ARCH_LAYERS: ArchLayerId[] = ['edge', 'data', 'intelligence', 'process', 'experience'];

export interface ArchBlock {
  id: string;
  layer: ArchLayerId;
  label: Label;
  /** 'product' = a future component; 'current' = a current component; 'painPoint' = an issue to resolve. */
  role: 'product' | 'current' | 'painPoint';
  /** Solutions that use (ToBe) or will replace (AsIs) the block. */
  solutionIds: string[];
  entityId?: string;
  product?: string;
}

export interface ArchLayer {
  id: ArchLayerId;
  label: MessageKey;
  blocks: ArchBlock[];
}

export interface Architecture {
  mode: ArchMode;
  source: 'pack' | 'derived';
  layers: ArchLayer[];
  /** Pairs of block ids that work together for one solution (drawn as links). */
  links: { from: string; to: string; solutionId: string }[];
}

const KNOWN_LAYER: Record<string, ArchLayerId> = {
  'power bi': 'experience',
  'microsoft 365 copilot': 'experience',
  'microsoft teams': 'experience',
  'power apps': 'experience',
  'power automate': 'process',
  'dynamics 365 finance': 'process',
  'dynamics 365 supply chain management': 'process',
  'azure machine learning': 'intelligence',
  'azure ai vision': 'intelligence',
  'azure ai search': 'intelligence',
  'microsoft foundry': 'intelligence',
  'microsoft fabric': 'data',
  'azure digital twins': 'data',
  'azure sql database': 'data',
  'azure cosmos db': 'data',
  'azure iot operations': 'edge',
  'azure iot hub': 'edge',
  'azure arc': 'edge',
};

/** Layer of a Microsoft product: known table first, then name patterns, else the business-process layer. */
export function productLayer(product: string): ArchLayerId {
  const n = product.trim().toLowerCase();
  const known = KNOWN_LAYER[n];
  if (known) return known;
  if (/power bi|copilot|teams|power apps|portal|viva/.test(n)) return 'experience';
  if (/\bai\b|openai|machine learning|cognitive|vision|speech|search/.test(n)) return 'intelligence';
  if (/fabric|sql|cosmos|data|twins|synapse|storage|lake|purview/.test(n)) return 'data';
  if (/iot|edge|arc|sphere/.test(n)) return 'edge';
  return 'process';
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';

function uniqueBlockId(base: string, blocks: Map<string, ArchBlock>): string {
  let id = base;
  for (let suffix = 2; blocks.has(id); suffix++) id = `${base}-${suffix}`;
  return id;
}

const AS_IS_GENERIC: Record<ArchLayerId, MessageKey> = {
  experience: 'td.arch.asis.experience',
  process: 'td.arch.asis.process',
  intelligence: 'td.arch.asis.intelligence',
  data: 'td.arch.asis.data',
  edge: 'td.arch.asis.edge',
};

export const LAYER_LABEL: Record<ArchLayerId, MessageKey> = {
  experience: 'td.arch.layer.experience',
  process: 'td.arch.layer.process',
  intelligence: 'td.arch.layer.intelligence',
  data: 'td.arch.layer.data',
  edge: 'td.arch.layer.edge',
};

/**
 * FR-040: AsIs / ToBe architecture from the pack.
 * ToBe = one block per Microsoft product (msProducts of the visible solutions), placed on its layer.
 * AsIs (interpretation, the pack has no AsIs inventory) = the current way of working on each layer, plus the issues the
 * solutions resolve as pain points on the layer where they will be solved. A pack can override both via extensions.
 */
export function buildArchitecture(mode: ArchMode, data: LoadedPack = loaded, audience: Audience = 'internal'): Architecture {
  const solutions = entitiesOf('solution', data).filter((s) => !isHidden(s, audience));
  const blocks = new Map<string, ArchBlock>();
  const links: Architecture['links'] = [];
  const ext = ArchitectureExtension.safeParse(data.pack.extensions?.architecture);
  const override = ext.success ? (mode === 'asis' ? ext.data.asIs : ext.data.toBe) : undefined;
  const source = override && override.length > 0 ? 'pack' : 'derived';

  if (source === 'pack' && override) {
    for (const item of override) {
      const id = uniqueBlockId(`blk-${mode}-${slug(item.name)}`, blocks);
      blocks.set(id, { id, layer: item.layer, label: { text: item.name }, role: mode === 'tobe' ? 'product' : 'current', solutionIds: [] });
    }
  } else if (mode === 'tobe') {
    const productIds = new Map<string, string>();
    for (const s of solutions) {
      const ids: string[] = [];
      for (const p of s.msProducts) {
        let id = productIds.get(p);
        if (!id) {
          id = uniqueBlockId(`blk-tobe-${slug(p)}`, blocks);
          productIds.set(p, id);
        }
        const b = blocks.get(id) ?? { id, layer: productLayer(p), label: { text: p }, role: 'product' as const, solutionIds: [], product: p };
        if (!b.solutionIds.includes(s.id)) b.solutionIds.push(s.id);
        blocks.set(id, b);
        if (!ids.includes(id)) ids.push(id);
      }
      for (let i = 1; i < ids.length; i++) links.push({ from: ids[i - 1]!, to: ids[i]!, solutionId: s.id });
    }
  } else {
    const allIds = solutions.map((s) => s.id);
    for (const layer of ARCH_LAYERS) {
      const id = `blk-asis-${layer}`;
      blocks.set(id, { id, layer, label: { key: AS_IS_GENERIC[layer] }, role: 'current', solutionIds: [...allIds] });
    }
    for (const s of solutions) {
      const layer = productLayer(s.msProducts[0] ?? '');
      for (const issueId of s.issueIds) {
        const issue = getEntity(issueId, data);
        if (!issue || isHidden(issue, audience)) continue;
        const id = `blk-asis-${issueId}`;
        const b = blocks.get(id) ?? { id, layer, label: { text: issue.name }, role: 'painPoint' as const, solutionIds: [], entityId: issueId };
        if (!b.solutionIds.includes(s.id)) b.solutionIds.push(s.id);
        blocks.set(id, b);
        links.push({ from: `blk-asis-${layer}`, to: id, solutionId: s.id });
      }
    }
  }

  const layers: ArchLayer[] = ARCH_LAYERS.map((id) => ({ id, label: LAYER_LABEL[id], blocks: [...blocks.values()].filter((b) => b.layer === id) }));
  return { mode, source, layers, links };
}

export type ArchComparisonStatus = 'same' | 'asisOnly' | 'tobeOnly' | 'unmatched';
export type ArchComparisonRow =
  | { status: 'same'; asis: ArchBlock; tobe: ArchBlock }
  | { status: 'asisOnly' | 'unmatched'; asis: ArchBlock; tobe?: never }
  | { status: 'tobeOnly' | 'unmatched'; asis?: never; tobe: ArchBlock };
export interface ArchComparisonLayer {
  id: ArchLayerId;
  rows: ArchComparisonRow[];
}
export interface ArchComparison {
  layers: ArchComparisonLayer[];
  counts: Record<ArchComparisonStatus, number>;
}

function comparableName(block: ArchBlock): string | null {
  if (block.role === 'painPoint' || !('text' in block.label) || typeof block.label.text !== 'string') return null;
  return block.label.text.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Match only an unambiguous name in the same layer; absence is not evidence of removal or adoption. */
export function compareArchitecture(asis: Architecture, tobe: Architecture): ArchComparison {
  const counts: ArchComparison['counts'] = { same: 0, asisOnly: 0, tobeOnly: 0, unmatched: 0 };
  const layers = [...ARCH_LAYERS].reverse().map((id) => {
    const before = asis.layers.find((l) => l.id === id)?.blocks ?? [];
    const after = tobe.layers.find((l) => l.id === id)?.blocks ?? [];
    const frequencies = (blocks: ArchBlock[]) => {
      const result = new Map<string, number>();
      for (const block of blocks) {
        const name = comparableName(block);
        if (name) result.set(name, (result.get(name) ?? 0) + 1);
      }
      return result;
    };
    const beforeCounts = frequencies(before);
    const afterCounts = frequencies(after);
    const beforeHasUncomparable = before.some((b) => !comparableName(b));
    const afterHasUncomparable = after.some((b) => !comparableName(b));
    const afterByName = new Map(after.flatMap((b) => {
      const name = comparableName(b);
      return name ? [[name, b] as const] : [];
    }));
    const matched = new Set<string>();
    const rows: ArchComparisonRow[] = before.map((b) => {
      const name = comparableName(b);
      if (!name || beforeCounts.get(name) !== 1) return { status: 'unmatched', asis: b };
      if (!afterCounts.has(name)) return { status: afterHasUncomparable ? 'unmatched' : 'asisOnly', asis: b };
      if (afterCounts.get(name) !== 1) return { status: 'unmatched', asis: b };
      const counterpart = afterByName.get(name)!;
      matched.add(counterpart.id);
      return { status: 'same', asis: b, tobe: counterpart };
    });
    for (const b of after) {
      if (matched.has(b.id)) continue;
      const name = comparableName(b);
      rows.push({ status: !name || afterCounts.get(name) !== 1 || beforeCounts.has(name) || beforeHasUncomparable ? 'unmatched' : 'tobeOnly', tobe: b });
    }
    for (const row of rows) counts[row.status]++;
    return { id, rows };
  });
  return { layers, counts };
}
