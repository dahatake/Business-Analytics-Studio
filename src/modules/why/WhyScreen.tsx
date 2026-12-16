import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, Input, Select, Tooltip } from '@fluentui/react-components';
import {
  Add16Regular, ArrowLeft16Regular, Checkmark16Regular, Delete16Regular, Sparkle16Regular, ZoomIn16Regular, ZoomOut16Regular,
} from '@fluentui/react-icons';
import { isWorkIqSource, workIqCitations } from '../../data/workIqSources.ts';
import type { Lang } from '../../i18n/core.ts';
import { useI18n, type T } from '../../i18n/index.ts';
import { hrefFor, navigate, useRoute } from '../../state/router.ts';
import { useSettings } from '../../state/settings.ts';
import { loc } from '../../state/text.ts';
import { PageHeader } from '../../ui/Panel.tsx';
import { PlainText } from '../../ui/PlainText.tsx';
import { useCheckContext } from '../project/deliverablesUi.tsx';
import {
  addWhy, removeWhy, setWhyStatus, updateWhy, useWhyChains, WHY_MAX_DEPTH, type WhyStep,
} from './chains.ts';
import {
  buildWhyGraph, consequencesOf, reasonsOf, resolveFocus, WHY_KINDS, WHY_RELS,
  type WhyEdge, type WhyGraph, type WhyMeter, type WhyNode, type WhyRel,
} from './graph.ts';
import { citationExcerpt, mergeCitations, type WhyCitation } from './citations.ts';
import { CitationLinks } from './CitationLinks.tsx';
import { WHY_ZOOMS, type WhyZoom } from './link.ts';
import { NextActions } from './NextActions.tsx';
import { nextActions } from './next.ts';
import { useWhyNotes, type WhyNotes } from './notes.ts';
import { WhyDigDialog } from './WhyDigDialog.tsx';
import './why.css';

type Move = 'why' | 'so' | 'jump';
const SHOWN = 3;
const LANE_CAP = 8;

/**
 * FR-407: one item at a time, with its "why?" on the right and its "so what?" on the left. The reader walks the graph
 * by clicking (or with the arrow keys); the path walked stays visible as a trail, and zoom switches between the whole
 * map, the connections of one item and the item's own figures and why ladder.
 */
export function WhyScreen() {
  const { t, lang } = useI18n();
  const ctx = useCheckContext();
  const audience = useSettings((s) => s.audience);
  const chains = useWhyChains((s) => s.value);
  const notes = useWhyNotes((s) => s.value);
  const [digOpen, setDigOpen] = useState(false);
  const { query } = useRoute();
  const g = useMemo(() => buildWhyGraph({ ctx, chains, lang, audience }), [ctx, chains, lang, audience]);
  const focusKey = resolveFocus(g, query.get('focus'));
  const zoomParam = query.get('zoom');
  const zoom: WhyZoom = (WHY_ZOOMS as readonly string[]).includes(zoomParam ?? '') ? (zoomParam as WhyZoom) : 'link';
  const trail = useMemo(() => (query.get('trail') ?? '').split(',').filter((k) => g.nodes.has(k) && k !== focusKey), [query, g, focusKey]);
  const focus = focusKey ? g.nodes.get(focusKey) : undefined;

  const move = useRef<Move>('jump');
  const userMoved = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [announce, setAnnounce] = useState('');

  const go = (to: string, kind: Move, nextTrail: string[]) => {
    const node = g.nodes.get(to);
    if (!node || !focusKey) return;
    move.current = kind;
    userMoved.current = true;
    setAnnounce(t(kind === 'why' ? 'why.moved.why' : kind === 'so' ? 'why.moved.so' : 'why.moved.jump', { name: node.name }));
    navigate(hrefFor('/why', { focus: to, zoom: zoom === 'link' ? undefined : zoom, trail: nextTrail.join(',') || undefined }));
  };
  const toReason = (to: string) => go(to, 'why', [...trail, focusKey!]);
  const toConsequence = (to: string) => (trail.at(-1) === to ? go(to, 'so', trail.slice(0, -1)) : go(to, 'so', [...trail, focusKey!]));
  const back = () => {
    const prev = trail.at(-1);
    if (prev) go(prev, 'so', trail.slice(0, -1));
  };
  const setZoom = (z: WhyZoom) => {
    move.current = 'jump';
    navigate(hrefFor('/why', { focus: focusKey, zoom: z === 'link' ? undefined : z, trail: trail.join(',') || undefined }));
  };
  const stepZoom = (d: 1 | -1) => {
    const i = WHY_ZOOMS.indexOf(zoom) + d;
    if (i >= 0 && i < WHY_ZOOMS.length) setZoom(WHY_ZOOMS[i]!);
  };

  useEffect(() => {
    if (userMoved.current) headingRef.current?.focus({ preventScroll: false });
  }, [focusKey]);

  const reasons = focusKey ? reasonsOf(g, focusKey) : [];
  const consequences = focusKey ? consequencesOf(g, focusKey) : [];

  const keys = useRef({ reasons, consequences, back, stepZoom, toReason, toConsequence, trail });
  keys.current = { reasons, consequences, back, stepZoom, toReason, toConsequence, trail };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest('[role="dialog"], [role="menu"], [role="listbox"]'))) return;
      const k = keys.current;
      if (e.key === 'ArrowRight' && k.reasons[0]) k.toReason(k.reasons[0].to);
      else if (e.key === 'ArrowLeft') {
        const prev = k.trail.at(-1);
        const target = prev && k.consequences.some((c) => c.from === prev) ? prev : k.consequences[0]?.from;
        if (!target) return;
        k.toConsequence(target);
      } else if (e.key === 'Backspace' && k.trail.length) k.back();
      else if (e.key === '+' || e.key === '=') k.stepZoom(1);
      else if (e.key === '-') k.stepZoom(-1);
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  if (!focus || !focusKey) {
    return (
      <div className="why-screen">
        <PageHeader title={t('why.title')} subtitle={t('why.subtitle')} />
        <p className="why-empty" role="status">{t(query.get('focus') ? 'why.missing' : 'why.empty')}</p>
        {query.get('focus') && <a href={hrefFor('/why')}>{t('why.trail.start')}</a>}
      </div>
    );
  }

  const depth = whyDepth(g, [...trail, focusKey]);
  const internal = audience === 'internal';
  const cited = internal ? focusCitations(g, focus, ctx.pack, chains, notes, lang) : [];
  const ladderAnchor = audience === 'internal' ? (focus.kind === 'why' ? focus.anchor : focus.ladder ? focusKey : undefined) : undefined;

  return (
    <div className="why-screen" data-testid="why-screen">
      <PageHeader title={t('why.title')} subtitle={<PlainText text={t('why.subtitle')} />} />

      <section className="why-bottom" aria-labelledby="why-bottom-h" data-testid="why-bottom-line">
        <h2 id="why-bottom-h" className="why-bottom-label">{t('why.bottomLine')}</h2>
        <p key={focusKey} className="why-bottom-text"><PlainText text={focus.bottomLine} /></p>
      </section>

      <div className="why-toolbar">
        <nav className="why-trail" aria-label={t('why.trail')} data-testid="why-trail">
          <ol>
            {trail.map((k, i) => (
              <li key={`${k}-${i}`}>
                <button type="button" className={`why-crumb is-${g.nodes.get(k)!.kind}`} onClick={() => go(k, 'jump', trail.slice(0, i))}>
                  {g.nodes.get(k)!.name}
                </button>
              </li>
            ))}
            <li aria-current="location"><span className={`why-crumb is-current is-${focus.kind}`}>{focus.name}</span></li>
          </ol>
        </nav>
        <div className="why-tools">
          <DepthDots n={depth} label={t('why.depth', { n: depth })} />
          <Button size="small" appearance="subtle" icon={<ArrowLeft16Regular />} disabled={!trail.length} onClick={back} data-testid="why-back">{t('why.back')}</Button>
          {g.start && focusKey !== g.start && <Button size="small" appearance="subtle" onClick={() => go(g.start!, 'jump', [])}>{t('why.trail.start')}</Button>}
          <div className="why-zoom" role="group" aria-label={t('why.zoom.label')}>
            <Tooltip content={t('why.zoom.label')} relationship="description">
              <Button size="small" appearance="subtle" icon={<ZoomOut16Regular />} aria-label={t('why.zoom.map')} disabled={zoom === 'map'} onClick={() => stepZoom(-1)} />
            </Tooltip>
            {WHY_ZOOMS.map((z) => (
              <Button key={z} size="small" appearance={zoom === z ? 'primary' : 'subtle'} aria-pressed={zoom === z} onClick={() => setZoom(z)} data-testid={`why-zoom-${z}`}>
                {t(`why.zoom.${z}`)}
              </Button>
            ))}
            <Tooltip content={t('why.zoom.label')} relationship="description">
              <Button size="small" appearance="subtle" icon={<ZoomIn16Regular />} aria-label={t('why.zoom.detail')} disabled={zoom === 'detail'} onClick={() => stepZoom(1)} />
            </Tooltip>
          </div>
        </div>
      </div>

      {audience === 'external' && <p className="why-note">{t('why.external')}</p>}

      <div key={`${focusKey}|${zoom}`} className={`why-stage is-from-${move.current}`}>
        {zoom === 'map'
          ? <WhyMap g={g} focusKey={focusKey} trail={trail} near={new Set([...reasons.map((e) => e.to), ...consequences.map((e) => e.from)])} onPick={(k) => go(k, 'jump', [...trail, focusKey])} t={t} />
          : (
            <div className="why-columns">
              <Column title={t('why.soWhat')} testId="why-so">
                {consequences.length
                  ? <EdgeList edges={consequences} pick={(e) => e.from} g={g} onPick={toConsequence} t={t} side="so" previous={trail.at(-1)} />
                  : <p className="why-none">{t('why.none.so')}</p>}
              </Column>
              <FocusCard
                node={focus} headingRef={headingRef} t={t} detail={zoom === 'detail'}
                onAnchor={focus.kind === 'why' && focus.anchor ? () => go(focus.anchor!, 'jump', [...trail, focusKey]) : undefined}
                onDig={internal ? () => setDigOpen(true) : undefined}
                citations={cited}
                noteCount={internal ? (notes[focusKey]?.length ?? 0) : 0}
              />
              <Column title={t('why.reasons')} testId="why-reasons">
                {reasons.length
                  ? WHY_RELS.filter((r) => reasons.some((e) => e.rel === r)).map((rel) => (
                    <RelGroup key={rel} rel={rel} t={t}>
                      <EdgeList edges={reasons.filter((e) => e.rel === rel)} pick={(e) => e.to} g={g} onPick={toReason} t={t} side="why" />
                    </RelGroup>
                  ))
                  : <p className="why-none">{t(ladderAnchor ? 'why.none.reasonsLadder' : 'why.none.reasons')}</p>}
              </Column>
            </div>
          )}
        {zoom !== 'map' && ladderAnchor && <LadderEditor anchor={ladderAnchor} g={g} t={t} />}
      </div>

      <NextActions actions={nextActions(g, focus, notes, audience)} onResearch={internal ? () => setDigOpen(true) : undefined} />
      {digOpen && internal && <WhyDigDialog key={focusKey} g={g} node={focus} onClose={() => setDigOpen(false)} />}

      <p className="why-keys">{t('why.keys')}</p>
      <div className="visually-hidden" aria-live="polite" data-testid="why-announce">{announce}</div>
    </div>
  );
}

type PackRef = Parameters<typeof workIqCitations>[1];
type ChainsValue = ReturnType<typeof useWhyChains.getState>['value'];

/**
 * FR-414: the sources Copilot found for the item in focus: those kept with its notes, those given for its why steps
 * (or for the why step itself), and the Work IQ citations of the pack sources that back it up, each with the words
 * that rest on it when known.
 */
function focusCitations(g: WhyGraph, node: WhyNode, pack: PackRef, chains: ChainsValue, notes: WhyNotes, lang: Lang): WhyCitation[] {
  const steps = node.kind === 'why' && node.anchor
    ? (chains[node.anchor] ?? []).filter((s) => s.id === node.id)
    : (chains[node.key] ?? []);
  const sourceIds = [node, ...reasonsOf(g, node.key).filter((e) => e.rel === 'evidence').map((e) => g.nodes.get(e.to)!)]
    .filter((n) => n.kind === 'source').map((n) => n.id);
  const fromPack = sourceIds.flatMap((id) => {
    const source = pack.byId.get(id);
    if (!isWorkIqSource(source)) return [];
    const about = loc(source.description, lang);
    return workIqCitations([id], pack).citations.map((c, i) => {
      const excerpt = citationExcerpt(about, c, i + 1);
      return { ...c, ...(excerpt ? { excerpt } : {}), ...(source.accessedDate ? { fetchedAt: source.accessedDate } : {}) };
    });
  });
  return mergeCitations((notes[node.key] ?? []).flatMap((n) => n.citations), steps.flatMap((s) => s.citations ?? []), fromPack);
}

/** How many "why?" steps the trail took: moves from an item to one of its reasons. */
function whyDepth(g: WhyGraph, path: string[]): number {
  let n = 0;
  for (let i = 1; i < path.length; i += 1) if (reasonsOf(g, path[i - 1]!).some((e) => e.to === path[i])) n += 1;
  return n;
}

function DepthDots({ n, label }: { n: number; label: string }) {
  return (
    <span className="why-depth" role="img" aria-label={label} title={label} data-testid="why-depth" data-depth={n}>
      {Array.from({ length: WHY_MAX_DEPTH }, (_, i) => <span key={i} className={`why-depth-dot ${i < n ? 'is-on' : ''}`} />)}
    </span>
  );
}

function Column({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return (
    <section className="why-col" aria-label={title} data-testid={testId}>
      <h3 className="why-col-title">{title}</h3>
      {children}
    </section>
  );
}

function RelGroup({ rel, t, children }: { rel: WhyRel; t: T; children: ReactNode }) {
  return (
    <div className={`why-rel is-${rel}`}>
      <h4 className="why-rel-title">{t(`why.rel.${rel}`)}</h4>
      {children}
    </div>
  );
}

function EdgeList({ edges, pick, g, onPick, t, side, previous }: {
  edges: WhyEdge[]; pick: (e: WhyEdge) => string; g: WhyGraph; onPick: (key: string) => void; t: T; side: 'why' | 'so'; previous?: string;
}) {
  const [open, setOpen] = useState(false);
  const keys = [...new Set(edges.map(pick))];
  // The item the reader came from stays visible even when it is not among the first few.
  const first = previous && keys.indexOf(previous) >= SHOWN ? [previous, ...keys.filter((k) => k !== previous)] : keys;
  const shown = open ? first : first.slice(0, SHOWN);
  return (
    <ul className="why-list">
      {shown.map((k) => (
        <li key={k}><NodeChip node={g.nodes.get(k)!} onClick={() => onPick(k)} side={side} t={t} isPrevious={k === previous} /></li>
      ))}
      {first.length > SHOWN && (
        <li>
          <Button size="small" appearance="transparent" onClick={() => setOpen((o) => !o)}>
            {open ? t('why.less') : t('why.more', { n: first.length - SHOWN })}
          </Button>
        </li>
      )}
    </ul>
  );
}

function NodeChip({ node, onClick, side, t, isPrevious }: { node: WhyNode; onClick: () => void; side: 'why' | 'so'; t: T; isPrevious?: boolean }) {
  return (
    <button type="button" className={`why-chip is-${node.kind} tone-${node.tone} ${isPrevious ? 'is-previous' : ''}`} onClick={onClick} data-key={node.key} data-testid="why-chip">
      <span className="why-chip-kind">{t(`why.kind.${node.kind}`)}</span>
      <span className="why-chip-name"><PlainText text={node.name} /></span>
      {node.figure && <span className="why-chip-figure">{node.figure}</span>}
      {node.status && <span className="why-chip-status">{node.status}</span>}
      <span className="why-chip-arrow" aria-hidden="true">{side === 'why' ? '→' : '←'}</span>
    </button>
  );
}

function FocusCard({ node, headingRef, t, detail, onAnchor, onDig, citations, noteCount }: {
  node: WhyNode; headingRef: React.RefObject<HTMLHeadingElement | null>; t: T; detail: boolean; onAnchor?: () => void;
  onDig?: () => void; citations: readonly WhyCitation[]; noteCount: number;
}) {
  return (
    <article className={`why-focus is-${node.kind} tone-${node.tone}`} aria-label={t('why.focus')} data-testid="why-focus" data-key={node.key}>
      <span className="why-chip-kind">{t(`why.kind.${node.kind}`)}</span>
      <h2 ref={headingRef} tabIndex={-1} className="why-focus-name"><PlainText text={node.name} /></h2>
      {node.figure && <p className="why-focus-figure">{node.figure}</p>}
      {node.status && <p className="why-focus-status"><PlainText text={node.status} /></p>}
      {node.meter && <Meter meter={node.meter} t={t} />}
      {onAnchor && <Button size="small" appearance="secondary" onClick={onAnchor}>{t('why.ladder.openAnchor')}</Button>}
      {onDig && (
        <Button size="small" appearance="primary" icon={<Sparkle16Regular />} onClick={onDig} data-testid="why-dig-open">
          {noteCount ? t('why.dig.openWithNotes', { n: noteCount }) : t('why.dig.open')}
        </Button>
      )}
      {citations.length > 0 && (
        <section className="why-focus-cites" aria-label={t('why.cite.title')}>
          <h3 className="why-lines-title">{t('why.cite.title')}</h3>
          <CitationLinks citations={citations} testId="why-focus-cites" />
        </section>
      )}
      {(detail ? node.lines : node.lines.slice(0, 2)).length > 0 && (
        <section className="why-lines" aria-label={t('why.lines')} data-testid="why-lines">
          {detail && <h3 className="why-lines-title">{t('why.lines')}</h3>}
          <dl>
            {(detail ? node.lines : node.lines.slice(0, 2)).map((l, i) => (
              <div key={i} className="why-line">
                <dt>{l.label}</dt>
                <dd>
                  <PlainText text={l.value} />
                  {detail && l.how && <small className="why-how"><PlainText text={l.how} /></small>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  );
}

function Meter({ meter, t }: { meter: WhyMeter; t: T }) {
  if (meter.kind === 'share') {
    const pct = Math.round(meter.value * 100);
    return (
      <div className="why-meter" role="img" aria-label={`${t('why.meter.share')} ${pct} / 100`}>
        <span className="why-meter-label">{t('why.meter.share')}</span>
        <span className="why-bar"><span className="why-bar-fill" style={{ width: `${pct}%` }} /></span>
        <span className="why-meter-value">{`${pct} / 100`}</span>
      </div>
    );
  }
  if (meter.kind === 'depth') {
    return (
      <div className="why-meter" role="img" aria-label={`${t('why.meter.depth')} ${meter.value}/${WHY_MAX_DEPTH}`}>
        <span className="why-meter-label">{t('why.meter.depth')}</span>
        <span className="why-depth">
          {Array.from({ length: WHY_MAX_DEPTH }, (_, i) => (
            <span key={i} className={`why-depth-dot ${i < meter.confirmed ? 'is-on' : i < meter.value ? 'is-half' : ''}`} />
          ))}
        </span>
      </div>
    );
  }
  const values = [meter.baseline, meter.current, meter.target, ...(meter.p50 !== undefined ? [meter.p50] : [])];
  const lo = Math.min(...values), hi = Math.max(...values);
  const pos = (v: number) => (hi === lo ? 50 : ((v - lo) / (hi - lo)) * 100);
  const marks: Array<{ k: string; v: number }> = [
    { k: 'baseline', v: meter.baseline }, { k: 'current', v: meter.current }, { k: 'target', v: meter.target },
    ...(meter.p50 !== undefined ? [{ k: 'p50', v: meter.p50 }] : []),
  ];
  const fmt = (v: number) => `${Number.isInteger(v) ? v : v.toFixed(1)}${meter.unit ? ` ${meter.unit}` : ''}`;
  const label = marks.map((m) => `${t(`why.meter.${m.k as 'baseline'}`)} ${fmt(m.v)}`).join(' / ');
  return (
    <div className="why-kpi" role="img" aria-label={label} title={label}>
      <span className="why-kpi-track">
        <span className="why-kpi-span" style={{ left: `${Math.min(pos(meter.baseline), pos(meter.current))}%`, width: `${Math.abs(pos(meter.current) - pos(meter.baseline))}%` }} />
        {marks.map((m) => <span key={m.k} className={`why-kpi-mark is-${m.k}`} style={{ left: `${pos(m.v)}%` }} />)}
      </span>
      <span className="why-kpi-legend">
        {marks.map((m) => (
          <span key={m.k} className={`why-kpi-key is-${m.k}`}>{`${t(`why.meter.${m.k as 'baseline'}`)} ${fmt(m.v)}`}</span>
        ))}
      </span>
    </div>
  );
}

function WhyMap({ g, focusKey, trail, near, onPick, t }: { g: WhyGraph; focusKey: string; trail: string[]; near: Set<string>; onPick: (key: string) => void; t: T }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const onTrail = new Set(trail);
  const all = [...g.nodes.values()];
  return (
    <section className="why-map" aria-label={t('why.zoom.map')} data-testid="why-map">
      <p className="why-note">{t('why.map.note')}</p>
      <div className="why-lanes">
        {WHY_KINDS.filter((k) => all.some((n) => n.kind === k)).map((kind) => {
          const nodes = all.filter((n) => n.kind === kind).sort((a, b) => a.order - b.order);
          const marked = (n: WhyNode) => n.key === focusKey || onTrail.has(n.key) || near.has(n.key);
          const ordered = [...nodes.filter(marked), ...nodes.filter((n) => !marked(n))];
          const cap = Math.max(LANE_CAP, nodes.filter(marked).length);
          const shown = open.has(kind) ? ordered : ordered.slice(0, cap);
          return (
            <div key={kind} className={`why-lane is-${kind}`}>
              <h3 className="why-lane-title">{t(`why.kind.${kind}`)}</h3>
              <ul>
                {shown.map((n) => (
                  <li key={n.key}>
                    <button
                      type="button"
                      data-key={n.key}
                      className={`why-dot tone-${n.tone} ${n.key === focusKey ? 'is-focus' : onTrail.has(n.key) ? 'is-trail' : near.has(n.key) ? 'is-near' : ''}`}
                      aria-current={n.key === focusKey ? 'true' : undefined}
                      onClick={() => onPick(n.key)}
                    >
                      <PlainText text={n.name} />
                    </button>
                  </li>
                ))}
              </ul>
              {ordered.length > cap && (
                <Button size="small" appearance="transparent" onClick={() => setOpen((s) => new Set(s.has(kind) ? [...s].filter((x) => x !== kind) : [...s, kind]))}>
                  {open.has(kind) ? t('why.less') : t('why.map.more', { n: ordered.length - cap })}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function LadderEditor({ anchor, g, t }: { anchor: string; g: WhyGraph; t: T }) {
  const chains = useWhyChains((s) => s.value);
  const set = useWhyChains((s) => s.set);
  const steps = chains[anchor] ?? [];
  const [text, setText] = useState('');
  const sources = [...g.nodes.values()].filter((n) => n.kind === 'source');
  const now = () => new Date().toISOString();
  const add = () => {
    if (!text.trim()) return;
    set((c) => addWhy(c, anchor, text, now()));
    setText('');
  };
  const anchorName = g.nodes.get(anchor)?.name ?? '';
  return (
    <section className="why-ladder" aria-labelledby="why-ladder-h" data-testid="why-ladder">
      <h3 id="why-ladder-h" className="why-ladder-title">{t('why.ladder.title')}</h3>
      <p className="why-note">{t('why.ladder.note')}</p>
      <ol className="why-ladder-steps">
        <li className="why-ladder-anchor">{anchorName}</li>
        {steps.map((s, i) => <LadderStep key={`${s.id}`} step={s} n={i + 1} anchor={anchor} sources={sources} t={t} />)}
      </ol>
      {steps.length < WHY_MAX_DEPTH
        ? (
          <form className="why-ladder-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <Input
              value={text}
              onChange={(_, d) => setText(d.value)}
              placeholder={t('why.ladder.text')}
              aria-label={t('why.ladder.next', { n: steps.length + 1 })}
              data-testid="why-ladder-input"
            />
            <Button type="submit" appearance="primary" icon={<Add16Regular />} disabled={!text.trim()} data-testid="why-ladder-add">{t('why.ladder.add')}</Button>
            <span className="why-ladder-left">{t('why.ladder.left', { n: WHY_MAX_DEPTH - steps.length })}</span>
          </form>
        )
        : <p className="why-ladder-full" data-testid="why-ladder-full">{t('why.ladder.full')}</p>}
    </section>
  );
}

function LadderStep({ step, n, anchor, sources, t }: { step: WhyStep; n: number; anchor: string; sources: WhyNode[]; t: T }) {
  const set = useWhyChains((s) => s.set);
  const now = () => new Date().toISOString();
  const [evidence, setEvidence] = useState(step.evidence);
  useEffect(() => setEvidence(step.evidence), [step.evidence]);
  const confirmed = step.status === 'confirmed';
  const canConfirm = evidence.trim() !== '' || !!step.sourceId;
  const commitEvidence = () => {
    if (evidence !== step.evidence) set((c) => updateWhy(c, anchor, step.id, { evidence }, now()));
  };
  return (
    <li className={`why-ladder-step ${confirmed ? 'is-confirmed' : ''}`} data-testid="why-ladder-step" data-status={step.status}>
      <div className="why-ladder-head">
        <span className="why-ladder-n">{t('why.ladder.step', { n })}</span>
        <span className="why-ladder-text">{step.text}</span>
        <span className={`why-ladder-status ${confirmed ? 'is-confirmed' : ''}`}>{t(confirmed ? 'why.status.confirmed' : 'why.status.hypothesis')}</span>
      </div>
      <div className="why-ladder-fields">
        <Input
          value={evidence}
          onChange={(_, d) => setEvidence(d.value)}
          onBlur={commitEvidence}
          placeholder={t('why.ladder.evidence')}
          aria-label={t('why.ladder.evidence')}
          data-testid="why-ladder-evidence"
        />
        <Select
          aria-label={t('why.ladder.source')}
          value={step.sourceId ?? ''}
          onChange={(_, d) => set((c) => updateWhy(c, anchor, step.id, { sourceId: d.value || undefined }, now()))}
        >
          <option value="">{t('why.ladder.noSource')}</option>
          {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Tooltip content={t('why.ladder.confirmHint')} relationship="description">
          <Button
            size="small"
            appearance={confirmed ? 'secondary' : 'primary'}
            icon={confirmed ? undefined : <Checkmark16Regular />}
            disabledFocusable={!confirmed && !canConfirm}
            onClick={() => {
              commitEvidence();
              set((c) => setWhyStatus(c, anchor, step.id, confirmed ? 'hypothesis' : 'confirmed', now()));
            }}
            data-testid="why-ladder-confirm"
          >
            {t(confirmed ? 'why.ladder.unconfirm' : 'why.ladder.confirm')}
          </Button>
        </Tooltip>
        <Tooltip content={t('why.ladder.remove')} relationship="label">
          <Button size="small" appearance="subtle" icon={<Delete16Regular />} onClick={() => set((c) => removeWhy(c, anchor, step.id))} data-testid="why-ladder-remove" />
        </Tooltip>
      </div>
    </li>
  );
}
