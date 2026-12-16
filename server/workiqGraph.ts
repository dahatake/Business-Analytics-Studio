import { DEFAULT_WORKIQ_GRAPH_DEPTH, type WorkIqGraphDepth } from '../src/ai/policy.ts';
import type { WorkIqSearchRoute } from './workiqSearchRoute.ts';

export interface GraphPassage {
  url: string;
  title: string;
  text: string;
}

interface Assertion {
  from: string;
  to: string;
  relation: string;
  quote: string;
  source: GraphPassage;
}

interface TopicEvidence {
  quote: string;
  source: GraphPassage;
}

interface EntityPath {
  edges: Assertion[];
  rank: number;
  key: string;
}

interface GraphSearchOptions {
  maxChars?: number;
  depth?: WorkIqGraphDepth | 3;
  citationBudget?: { known: ReadonlySet<string>; maxTotal: number };
  route?: Exclude<WorkIqSearchRoute, 'ordinary'>;
}

const MAX_ENTITY_ASSERTIONS = 4096;
const name = String.raw`(?:"[^"\r\n]{2,80}"|「[^」\r\n]{2,80}」|[A-Z][\p{L}\d&-]*(?: (?:[A-Z][\p{L}\d&-]*|of|the)){0,5})`;
const english = new RegExp(`^(${name}) (works for|is located in|owns|depends on|supplies|uses|measures) (${name})[.!]?$`, 'u');
const japaneseName = String.raw`(?:「[^」\r\n]{2,80}」|(?:(?![はが])[\p{L}\d&-]){2,48})`;
const japanese = new RegExp(`^(${japaneseName})(?:は|が)(${japaneseName})(で働く|に所在する|を所管する|に依存する|に供給する|を使用する|を測定する)。?$`, 'u');
const englishAlias = new RegExp(`^(${name}) (?:is also known as|is abbreviated as) (${name})[.!]?$`, 'iu');
const japaneseAlias = /^「([^」\r\n]{2,80})」(?:の別名|の略称)は「([^」\r\n]{2,80})」。?$/u;
const predicates = new Map([
  ['works for', 'worksFor'], ['is located in', 'locatedIn'], ['owns', 'owns'], ['depends on', 'dependsOn'],
  ['supplies', 'supplies'], ['uses', 'uses'], ['measures', 'measures'],
  ['で働く', 'worksFor'], ['に所在する', 'locatedIn'], ['を所管する', 'owns'], ['に依存する', 'dependsOn'],
  ['に供給する', 'supplies'], ['を使用する', 'uses'], ['を測定する', 'measures'],
]);

const requestedRelations = [
  [/where|locat|所在地|どこ/iu, 'locatedIn'],
  [/dependenc|depends|依存/iu, 'dependsOn'],
  [/supplier|supplies|供給/iu, 'supplies'],
  [/employ|work(?:s)? for|勤め|勤務/iu, 'worksFor'],
  [/approval|responsib|所管|担当/iu, 'owns'],
] as const;
const edgeKey = (edge: Assertion) => JSON.stringify([edge.from, edge.relation, edge.to]);

const themes = [
  { parent: 'Operations', topic: 'Lead time', terms: /lead time|cycle time|リードタイム|所要時間/iu },
  { parent: 'Operations', topic: 'Quality', terms: /defects?|rework|不良|手戻り/iu },
  { parent: 'Technology', topic: 'Integration', terms: /integration|data interchange|連携|データ交換/iu },
  { parent: 'Technology', topic: 'Data quality', terms: /data quality|duplicates|欠損|データ品質/iu },
  { parent: 'Governance', topic: 'Approval', terms: /approvals?|sign-off|承認|決裁/iu },
  { parent: 'Governance', topic: 'Risk', terms: /risks?|constraints?|リスク|制約/iu },
] as const;

const normalizedName = (value: string) => value.normalize('NFKC').replace(/^["「]|["」]$/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
const clauses = (text: string) => text.split(/(?<=[。.!?])\s+|(?<=。)|\r?\n/).map((s) => s.trim().replace(/^[-*]\s+/, '')).filter(Boolean);

type WordVector = Map<string, number>;
interface TopicCluster {
  center: WordVector;
  norm: number;
  members: { sample: TopicEvidence; vector: WordVector }[];
  urls: Set<string>;
}

const commonWords = new Set('about across after also before been connected documents from have here into main more must only over related should than that their them there these they this those through themes topics under were what when where which while will with would'.split(' '));
const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
const words = (quote: string) => new Set([...segmenter.segment(quote.normalize('NFKC').toLowerCase())]
  .filter(({ isWordLike, segment }) => isWordLike && /\p{L}/u.test(segment) && segment.length >= 2 && !commonWords.has(segment))
  .map(({ segment }) => segment));
const magnitude = (vector: WordVector) => Math.sqrt([...vector.values()].reduce((sum, weight) => sum + weight ** 2, 0));
const similarity = (vector: WordVector, group: TopicCluster) => {
  let shared = 0;
  let product = 0;
  for (const [word, weight] of vector) {
    const inCenter = group.center.get(word);
    if (inCenter) { shared++; product += weight * inCenter; }
  }
  return shared >= 2 ? product / group.norm : 0;
};

/** Corpus-derived subtopics: cluster recurring terms, then keep representatives from different sources. */
function discoverTopics(samples: readonly TopicEvidence[]): TopicCluster[] {
  const documents = new Map<string, Set<string>>();
  const tokenized = samples.map((sample) => {
    const terms = words(sample.quote);
    const url = sample.source.url;
    const aggregate = documents.get(url) ?? new Set<string>();
    for (const term of terms) aggregate.add(term);
    documents.set(url, aggregate);
    return { sample, terms };
  });
  const frequency = new Map<string, number>();
  for (const terms of documents.values()) for (const term of terms) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  const groups: TopicCluster[] = [];
  for (const { sample, terms } of tokenized) {
    const vector: WordVector = new Map();
    for (const term of terms) {
      const count = frequency.get(term) ?? 0;
      if (count >= 2) vector.set(term, 1 + Math.log(documents.size / count));
    }
    if (vector.size < 2) continue;
    const norm = magnitude(vector);
    for (const [term, weight] of vector) vector.set(term, weight / norm);
    let best: TopicCluster | undefined;
    let score = 0.45;
    for (const group of groups) {
      const candidate = similarity(vector, group);
      if (candidate > score) { best = group; score = candidate; }
    }
    if (!best) {
      best = { center: new Map(), norm: 0, members: [], urls: new Set() };
      groups.push(best);
    }
    // Repeated passages from one document should not dominate the centroid.
    if (best.urls.has(sample.source.url)) continue;
    best.urls.add(sample.source.url);
    best.members.push({ sample, vector });
    for (const [term, weight] of vector) best.center.set(term, (best.center.get(term) ?? 0) + weight);
    best.norm = magnitude(best.center);
  }
  return groups.filter((group) => group.urls.size >= 2).sort((a, b) => b.urls.size - a.urls.size);
}

function mentions(query: string, entity: string) {
  if (query.includes(`「${entity}」`) || query.includes(`"${entity}"`)) return true;
  const escaped = entity.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(entity)) {
    return new RegExp(`${escaped}(?=$|[\\s、。！？?]|の|が|は|を|に|で|と|も|へ|から|まで)`, 'u').test(query);
  }
  return new RegExp(`(?<![\\p{Script=Latin}\\p{N}])${escaped}(?![\\p{Script=Latin}\\p{N}])`, 'u').test(query);
}

function quotedNames(query: string): string[] {
  return [...query.matchAll(/「([^」\r\n]{2,80})」|"([^"\r\n]{2,80})"/g)]
    .map((match) => normalizedName(match[1] ?? match[2]!)).filter(Boolean);
}

/** Separate, request-local entity and topic indexes derived only from source passages with authorized URLs. */
export class WorkIqGraph {
  private readonly edges = new Map<string, Assertion[]>();
  private readonly topics = new Map<typeof themes[number], TopicEvidence[]>();
  private readonly topicSamples: TopicEvidence[] = [];
  private discoveredTopics?: TopicCluster[];

  constructor(passages: readonly GraphPassage[]) {
    const seen = new Set<string>();
    const aliases = new Map<string, Map<string, Assertion>>();
    const insert = (edge: Assertion) => {
      for (const node of [edge.from, edge.to]) {
        const edges = this.edges.get(node) ?? [];
        edges.push(edge);
        this.edges.set(node, edges);
      }
    };
    const sampledPerUrl = new Map<string, number>();
    for (const source of passages.slice(0, 360)) {
      for (const quote of clauses(source.text.slice(0, 8000))) {
        if (quote.length > 260) continue;
        const assertion = quote.normalize('NFKC').replace(/\s+/g, ' ');
        const en = english.exec(assertion);
        const ja = en ? null : japanese.exec(assertion);
        if ((en || ja) && seen.size < MAX_ENTITY_ASSERTIONS) {
          const [from, to, relation] = en ? [en[1]!, en[3]!, en[2]!] : [ja![1]!, ja![2]!, ja![3]!];
          const a = normalizedName(from);
          const b = normalizedName(to);
          const key = JSON.stringify([a, relation, b, source.url]);
          if (a && b && a !== b && !seen.has(key)) {
            seen.add(key);
            insert({ from: a, to: b, relation: predicates.get(relation)!, quote, source });
          }
        }
        const alias = englishAlias.exec(assertion) ?? japaneseAlias.exec(assertion);
        if (alias) {
          const from = normalizedName(alias[1]!);
          const to = normalizedName(alias[2]!);
          if (from && to && from !== to) {
            const targets = aliases.get(to) ?? new Map<string, Assertion>();
            if (!targets.has(from)) targets.set(from, { from, to, relation: 'alias', quote, source });
            aliases.set(to, targets);
          }
        }
        let knownTopic = false;
        for (const theme of themes) {
          if (!theme.terms.test(quote)) continue;
          knownTopic = true;
          const examples = this.topics.get(theme) ?? [];
          if (examples.length < 8 && !examples.some((e) => e.source.url === source.url)) examples.push({ quote, source });
          this.topics.set(theme, examples);
        }
        const sampled = sampledPerUrl.get(source.url) ?? 0;
        if (!knownTopic && quote.length >= 16 && sampled < 4 && this.topicSamples.length < 400) {
          this.topicSamples.push({ quote, source });
          sampledPerUrl.set(source.url, sampled + 1);
        }
      }
    }
    const ambiguous = new Set([...aliases].filter(([, targets]) => targets.size !== 1).map(([alias]) => alias));
    const aliasEdges = [...aliases.values()].flatMap((targets) => [...targets.values()].slice(0, 1));
    // A cited alias is an edge, not a global name merge; omit conflicted aliases and chains of aliases.
    for (const edge of aliasEdges) {
      if (seen.size >= MAX_ENTITY_ASSERTIONS) break;
      if (ambiguous.has(edge.to) || aliases.has(edge.from)) continue;
      insert(edge);
      seen.add(edgeKey(edge));
    }
  }

  bridgeTerms(query: string, depth: number, multipleSteps: boolean): string[] {
    const q = query.normalize('NFKC').toLowerCase();
    const anchors = [...new Set([...quotedNames(q), ...[...this.edges.keys()].filter((name) => mentions(q, name))])].slice(0, 4);
    if (!anchors.length || this.entityPaths(q, depth).some(({ edges }) =>
      edges.some((edge) => edge.relation !== 'alias') &&
      (anchors.length >= 2 ? !multipleSteps || edges.length >= 2 : !multipleSteps && edges.length >= 2))) return [];
    const frontier = anchors.flatMap((anchor) => {
      const visited = new Set(anchors);
      const queue = [{ name: anchor, distance: 0 }];
      for (let cursor = 0; cursor < queue.length; cursor++) {
        const { name, distance } = queue[cursor]!;
        if (distance + 1 >= depth) continue;
        for (const edge of this.edges.get(name) ?? []) {
          const next = edge.from === name ? edge.to : edge.from;
          if (visited.has(next)) continue;
          visited.add(next);
          queue.push({ name: next, distance: distance + 1 });
        }
      }
      return queue.slice(1).reverse().slice(0, 2).map(({ name }) => name);
    });
    const names = [...new Set([...anchors, ...frontier])].slice(0, 8);
    return names.length >= 2 ? names : [];
  }

  private entityPaths(query: string, depth: number): EntityPath[] {
    const mentioned = [...this.edges.keys()].filter((name) => mentions(query, name)).sort((a, b) => b.length - a.length);
    const anchors = new Set([...new Set([...quotedNames(query), ...mentioned])].slice(0, 8));
    const wanted = new Set<string>(requestedRelations.flatMap(([pattern, relation]) => pattern.test(query) ? [relation] : []));
    const paths: EntityPath[] = [];
    for (const anchor of anchors) {
      // Breadth-first: expand each reached entity once per anchor instead of enumerating all paths in a cyclic graph.
      const reached = new Set([anchor]);
      const queue: { nodes: string[]; edges: Assertion[] }[] = [{ nodes: [anchor], edges: [] }];
      for (let cursor = 0; cursor < queue.length; cursor++) {
        const { nodes, edges } = queue[cursor]!;
        if (edges.length >= depth) continue;
        const node = nodes[nodes.length - 1]!;
        const adjacent = [...this.edges.get(node) ?? []].sort((a, b) => Number(wanted.has(b.relation)) - Number(wanted.has(a.relation)));
        for (const edge of adjacent) {
          const next = edge.from === node ? edge.to : edge.from;
          if (nodes.includes(next)) continue;
          const path = [...edges, edge];
          if (!reached.has(next) && path.length < depth) {
            reached.add(next);
            queue.push({ nodes: [...nodes, next], edges: path });
          }
          const crossSource = path.some((e) => e.source.url !== path[0]!.source.url);
          const matched = new Set(path.filter((e) => wanted.has(e.relation)).map((e) => e.relation)).size;
          // Don't pass off a prefix as the connection between two named endpoints.
          if (anchors.size > 1 ? !anchors.has(next) : wanted.size ? !matched : !crossSource) continue;
          const rank = 20 * matched + Number(crossSource) - path.length;
          if (paths.length >= 32 && rank <= paths[paths.length - 1]!.rank) continue;
          const key = path.map(edgeKey).sort().join('\n');
          if (paths.some((candidate) => candidate.key === key)) continue;
          const index = paths.findIndex((candidate) => candidate.rank < rank);
          paths.splice(index < 0 ? paths.length : index, 0, { edges: path, rank, key });
          if (paths.length > 32) paths.pop();
        }
      }
    }
    return paths;
  }

  retrieve(
    query: string, lang: 'ja' | 'en', { maxChars = 1600, depth = DEFAULT_WORKIQ_GRAPH_DEPTH, citationBudget, route }: GraphSearchOptions = {},
  ): { text: string; sources: GraphPassage[] } | null {
    const q = query.normalize('NFKC').toLowerCase();
    const heading = lang === 'ja'
      ? '関係やテーマをたどって見つけた根拠（引用の範囲のみ。つながり自体は確定事項ではありません）:'
      : 'Evidence found by following relationships or topics (quotes only; a path is not a verified conclusion):';
    const parts: string[] = [];
    const sources = new Map<string, GraphPassage>();
    const cited = new Set(citationBudget?.known);
    let remaining = maxChars - heading.length;
    const add = (lines: string[], evidence: GraphPassage[]) => {
      const part = lines.join('\n');
      if (part.length + 2 > remaining) return false;
      if (citationBudget) {
        const newSources = new Set(evidence.map(({ url }) => url).filter((url) => !cited.has(url)));
        if (cited.size + newSources.size > citationBudget.maxTotal) return false;
        for (const url of newSources) cited.add(url);
      }
      parts.push(part);
      remaining -= part.length + 2;
      for (const source of evidence) sources.set(source.url, source);
      return true;
    };
    const paths = route === 'topic' ? [] : this.entityPaths(q, depth);
    const included = new Set<string>();
    for (const { edges } of paths) {
      const keys = edges.map(edgeKey);
      if (keys.every((key) => included.has(key))) continue;
      if (add(edges.map((edge) => `- ${edge.quote} <${edge.source.url}>`), edges.map((edge) => edge.source))) {
        for (const key of keys) included.add(key);
        if (parts.length >= 2) break;
      }
    }
    if (route === 'topic' || route === 'both' || (route === undefined && /patterns|\b(?:themes?|topics?)\b|across (?:these )?documents|傾向|横断|テーマ|話題/iu.test(q))) {
      const focused = /(?:themes?|topics?) (?:are )?(?:about|related to|connected to)|に(?:関連する|関する)(?:話題|テーマ)/iu.test(q);
      let candidates = depth;
      const parents = new Set<string>();
      for (const [theme, examples] of [...this.topics].sort(([a], [b]) => Number(b.terms.test(q)) - Number(a.terms.test(q)))) {
        if (!candidates) break;
        if (focused && !theme.terms.test(q)) continue;
        if (parents.has(theme.parent)) continue;
        const example = examples.find((e) => !sources.has(e.source.url));
        if (!example) continue;
        candidates--;
        if (add([`- ${theme.parent} / ${theme.topic}: ${example.quote} <${example.source.url}>`], [example.source])) parents.add(theme.parent);
      }
      this.discoveredTopics ??= discoverTopics(this.topicSamples);
      const termsInQuery = words(q);
      const relevant = this.discoveredTopics.map((group) => ({
        group, score: [...termsInQuery].reduce((sum, term) => sum + (group.center.get(term) ?? 0), 0) / group.norm,
      })).filter(({ score }) => !focused || score > 0).sort((a, b) => b.score - a.score);
      for (const { group } of relevant.slice(0, candidates)) {
        const examples = group.members
          .filter(({ sample }) => !sources.has(sample.source.url))
          .sort((a, b) => similarity(b.vector, group) - similarity(a.vector, group))
          .slice(0, 2);
        if (examples.length < 2) continue;
        const terms = [...group.center].filter(([term]) => examples.every(({ vector }) => vector.has(term)))
          .sort((a, b) => b[1] - a[1]).slice(0, 2).map(([term]) => term);
        if (terms.length < 2) continue;
        add([`${lang === 'ja' ? '資料に共通する語' : 'Terms shared by sources'}: ${terms.join(' / ')}`,
          ...examples.map(({ sample }) => `- ${sample.quote} <${sample.source.url}>`)], examples.map(({ sample }) => sample.source));
      }
    }
    return parts.length ? { text: `${heading}\n${parts.join('\n\n')}`, sources: [...sources.values()] } : null;
  }
}
