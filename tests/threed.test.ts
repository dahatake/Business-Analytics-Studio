import { describe, expect, it } from 'vitest';
import { lodForDistance, LodTracker, LOD_HYSTERESIS, visibleAtLevel } from '../src/modules/threed/lod.ts';
import {
  FPS_DOWNGRADE_HOLD_MS, FPS_DOWNGRADE_THRESHOLD, FPS_UPGRADE_HOLD_MS, QualityController,
} from '../src/modules/threed/quality.ts';
import { angleDelta, flyDurationMs, flyPose } from '../src/modules/threed/flythrough.ts';
import { buildArchitecture, compareArchitecture, productLayer, resolveArchView } from '../src/modules/threed/architecture.ts';
import { buildArchModel, buildMapModel } from '../src/modules/threed/models.ts';
import { ancestry, poseFor, type Pose } from '../src/modules/threed/model.ts';
import { entitiesOf, loadPack } from '../src/data/pack.ts';
import { samplePack } from '../src/data/sample.ts';

const data = loadPack(samplePack);

describe('FR-031/032 LOD with hysteresis (PARAM-023)', () => {
  const T = [40, 18];

  it('uses 10 % hysteresis', () => expect(LOD_HYSTERESIS).toBe(0.1));

  it('raw levels without history', () => {
    expect(lodForDistance(100, T)).toBe(0);
    expect(lodForDistance(40, T)).toBe(1);
    expect(lodForDistance(30, T)).toBe(1);
    expect(lodForDistance(18, T)).toBe(2);
    expect(lodForDistance(5, T)).toBe(2);
  });

  it('switches closer at the threshold, farther only beyond threshold × 1.1', () => {
    expect(lodForDistance(40.01, T, 0)).toBe(0);
    expect(lodForDistance(40, T, 0)).toBe(1);
    expect(lodForDistance(43.9, T, 1)).toBe(1);
    expect(lodForDistance(44, T, 1)).toBe(1);
    expect(lodForDistance(44.01, T, 1)).toBe(0);
    expect(lodForDistance(19.5, T, 2)).toBe(2);
    expect(lodForDistance(19.81, T, 2)).toBe(1);
  });

  it('does not flicker when the distance jitters around a boundary', () => {
    const tracker = new LodTracker(T);
    tracker.update(60);
    const levels: number[] = [];
    // Zoom in to just past the boundary, then jitter ±3 % around it.
    for (const d of [45, 41, 39.9, 40.5, 39.5, 41.2, 40.1, 42, 39.8, 43.5]) levels.push(tracker.update(d).level);
    expect(levels).toEqual([0, 0, 1, 1, 1, 1, 1, 1, 1, 1]);
    let changes = 0;
    for (let i = 0; i < 200; i++) if (tracker.update(40 + Math.sin(i) * 1.5).changed) changes++;
    expect(changes).toBe(0);
  });

  it('jumps several levels at once when the camera moves far', () => {
    expect(lodForDistance(5, T, 0)).toBe(2);
    expect(lodForDistance(500, T, 2)).toBe(0);
  });

  it('FR-036 visibility range', () => {
    expect(visibleAtLevel(0, 0, 0)).toBe(true);
    expect(visibleAtLevel(1, 0, 0)).toBe(false);
    expect(visibleAtLevel(1, 1)).toBe(true);
    expect(visibleAtLevel(0, 1)).toBe(false);
  });
});

describe('FR-069 quality controller (PARAM-027 45 fps, PARAM-028 2 s)', () => {
  it('downgrades only after 2 s continuously below 45 fps', () => {
    const q = new QualityController('high', true);
    expect(FPS_DOWNGRADE_THRESHOLD).toBe(45);
    expect(FPS_DOWNGRADE_HOLD_MS).toBe(2000);
    for (let t = 0; t < 2000; t += 500) expect(q.sample(30, t)).toBeNull();
    expect(q.current).toBe('high');
    expect(q.sample(30, 2000)).toEqual({ from: 'high', to: 'medium', reason: 'downgrade' });
    expect(q.current).toBe('medium');
  });

  it('a single good sample restarts the timer; exactly 45 fps is not "below"', () => {
    const q = new QualityController('high', true);
    for (let t = 0; t <= 1500; t += 500) q.sample(30, t);
    q.sample(50, 1900);
    for (let t = 2400; t < 4400; t += 500) expect(q.sample(30, t)).toBeNull();
    expect(q.current).toBe('high');
    expect(q.sample(30, 4400)?.to).toBe('medium');
    const r = new QualityController('high', true);
    for (let t = 0; t <= 5000; t += 500) r.sample(45, t);
    expect(r.current).toBe('high');
  });

  it('needs another 2 s for each further step and never goes below low', () => {
    const q = new QualityController('high', true);
    for (let t = 0; t <= 10_000; t += 500) q.sample(10, t);
    expect(q.current).toBe('low');
    expect(q.sample(10, 10_500)).toBeNull();
  });

  it('a pause between samples (render on demand) restarts the timer', () => {
    const q = new QualityController('high', true);
    q.sample(30, 0);
    q.sample(30, 1500);
    expect(q.sample(30, 5000)).toBeNull();
    expect(q.current).toBe('high');
  });

  it('upgrades back after 5 s at ≥ 55 fps, never above the chosen preset', () => {
    const q = new QualityController('medium', true);
    for (let t = 0; t <= 2000; t += 500) q.sample(20, t);
    expect(q.current).toBe('low');
    let t = 2500;
    for (; t < 2500 + FPS_UPGRADE_HOLD_MS; t += 500) expect(q.sample(60, t)).toBeNull();
    expect(q.sample(60, t)?.to).toBe('medium');
    for (let u = t + 500; u < t + 20_000; u += 500) q.sample(60, u);
    expect(q.current).toBe('medium');
  });

  it('values between 45 and 55 fps hold the level (no oscillation)', () => {
    const q = new QualityController('high', true);
    for (let t = 0; t <= 2000; t += 500) q.sample(20, t);
    for (let t = 2500; t < 30_000; t += 500) q.sample(50, t);
    expect(q.current).toBe('medium');
  });

  it('stops re-upgrading to a level it had to leave twice', () => {
    const q = new QualityController('high', true);
    let t = 0;
    const slow = () => { for (let i = 0; i <= 4; i++, t += 500) q.sample(20, t); };
    const fast = () => { for (let i = 0; i <= 11; i++, t += 500) q.sample(60, t); };
    slow(); expect(q.current).toBe('medium');
    fast(); expect(q.current).toBe('high');
    slow(); expect(q.current).toBe('medium');
    fast(); expect(q.current).toBe('medium');
  });

  it('manual mode never changes the level; choosing a preset resets the history', () => {
    const q = new QualityController('high', false);
    for (let t = 0; t <= 10_000; t += 500) q.sample(5, t);
    expect(q.current).toBe('high');
    q.setPreset('medium', true);
    expect(q.current).toBe('medium');
    expect(q.ceiling).toBe('medium');
  });
});

describe('FR-023 fly-through', () => {
  const a: Pose = { target: [0, 0, 0], distance: 50, azimuth: 3, polar: 1 };
  const b: Pose = { target: [10, 2, -4], distance: 8, azimuth: -3, polar: 0.6 };

  it('starts and ends exactly at the endpoints', () => {
    expect(flyPose(a, b, 0)).toEqual(a);
    expect(flyPose(a, b, 1)).toEqual(b);
    expect(flyPose(a, b, -1)).toEqual(a);
    expect(flyPose(a, b, 2)).toEqual(b);
  });

  it('pulls back midway and turns the short way round', () => {
    const mid = flyPose(a, b, 0.5);
    expect(mid.distance).toBeGreaterThan((a.distance + b.distance) / 2);
    expect(Math.abs(angleDelta(a.azimuth, b.azimuth))).toBeLessThan(Math.PI);
    expect(mid.azimuth).toBeGreaterThan(a.azimuth);
  });

  it('is instant under reduced motion and bounded otherwise', () => {
    expect(flyDurationMs(a, b, true)).toBe(0);
    const ms = flyDurationMs(a, b, false);
    expect(ms).toBeGreaterThanOrEqual(700);
    expect(ms).toBeLessThanOrEqual(1400);
  });
});

describe('FR-040 architecture from the pack', () => {
  const products = new Set(entitiesOf('solution', data).flatMap((s) => s.msProducts));

  it('ToBe has one block per Microsoft product on its layer', () => {
    const tobe = buildArchitecture('tobe', data);
    const blocks = tobe.layers.flatMap((l) => l.blocks);
    expect(new Set(blocks.map((b) => b.product))).toEqual(products);
    expect(blocks.length).toBe(products.size);
    expect(blocks.every((b) => b.role === 'product')).toBe(true);
    const fabric = blocks.find((b) => b.product === 'Microsoft Fabric')!;
    expect(fabric.layer).toBe('data');
    expect(fabric.solutionIds.sort()).toEqual(['sol-demand-planning', 'sol-energy-twin']);
    expect(tobe.links.length).toBeGreaterThan(0);
  });

  it('AsIs has no Microsoft products: current systems per layer plus the pain points', () => {
    const asis = buildArchitecture('asis', data);
    const blocks = asis.layers.flatMap((l) => l.blocks);
    expect(blocks.some((b) => b.product)).toBe(false);
    expect(blocks.filter((b) => b.role === 'current')).toHaveLength(5);
    const issueIds = new Set(entitiesOf('solution', data).flatMap((s) => s.issueIds));
    expect(new Set(blocks.filter((b) => b.role === 'painPoint').map((b) => b.entityId))).toEqual(issueIds);
  });

  it('hides internal solutions for an external audience', () => {
    const internal = buildArchitecture('tobe', data, 'internal').layers.flatMap((l) => l.blocks).map((b) => b.product);
    const external = buildArchitecture('tobe', data, 'external').layers.flatMap((l) => l.blocks).map((b) => b.product);
    expect(internal).toContain('Microsoft 365 Copilot');
    expect(external).not.toContain('Microsoft 365 Copilot');
  });

  it('classifies unknown products by name', () => {
    expect(productLayer('Azure AI Foundry')).toBe('intelligence');
    expect(productLayer('Azure Data Explorer')).toBe('data');
    expect(productLayer('Something Else')).toBe('process');
  });

  it('classifies Microsoft Foundry on the intelligence layer', () => {
    expect(productLayer('Microsoft Foundry')).toBe('intelligence');
    expect(productLayer('  MICROSOFT FOUNDRY  ')).toBe('intelligence');
  });

  it('a pack can override the derived blocks', () => {
    const pack = loadPack({ ...samplePack, extensions: { architecture: { asIs: [{ layer: 'data', name: 'Legacy DB' }] } } });
    const blocks = buildArchitecture('asis', pack).layers.flatMap((l) => l.blocks);
    expect(blocks.map((b) => b.label)).toEqual([{ text: 'Legacy DB' }]);
  });

  it('aligns only unique names in the same layer and retains names with colliding slugs', () => {
    const pack = loadPack({ ...samplePack, extensions: { architecture: {
      asIs: [
        { layer: 'data', name: 'Shared System' }, { layer: 'data', name: 'Legacy ERP' },
        { layer: 'data', name: '在庫管理' }, { layer: 'data', name: '顧客管理' },
        { layer: 'data', name: 'Duplicate' }, { layer: 'data', name: 'Duplicate' },
        { layer: 'experience', name: 'Layer Shift' },
      ],
      toBe: [
        { layer: 'data', name: ' shared   system ' }, { layer: 'data', name: 'Future ERP' },
        { layer: 'data', name: '在庫管理' }, { layer: 'data', name: 'Duplicate' },
        { layer: 'data', name: 'Layer Shift' },
      ],
    } } });
    const asis = buildArchitecture('asis', pack);
    const tobe = buildArchitecture('tobe', pack);
    const blocks = asis.layers.flatMap((layer) => layer.blocks);
    expect(blocks).toHaveLength(7);
    expect(new Set(blocks.map((block) => block.id)).size).toBe(7);
    expect(asis.source).toBe('pack');
    expect(tobe.source).toBe('pack');
    const result = compareArchitecture(asis, tobe);
    expect(result.counts).toEqual({ same: 2, asisOnly: 3, tobeOnly: 2, unmatched: 3 });
    const rows = result.layers.flatMap((layer) => layer.rows);
    expect(rows.filter((row) => row.status === 'same').map((row) => row.asis?.label)).toEqual([
      { text: 'Shared System' }, { text: '在庫管理' },
    ]);
    expect(rows.filter((row) => row.status === 'unmatched').every((row) => !row.asis || !row.tobe)).toBe(true);
    expect(rows.find((row) => row.asis?.label && 'text' in row.asis.label && row.asis.label.text === 'Layer Shift')?.status).toBe('asisOnly');
    expect(rows.find((row) => row.tobe?.label && 'text' in row.tobe.label && row.tobe.label.text === 'Layer Shift')?.status).toBe('tobeOnly');
  });

  it('does not claim additions or removals when the other side contains unmatchable examples or issues', () => {
    const asis = buildArchitecture('asis', data);
    const tobe = buildArchitecture('tobe', data);
    const result = compareArchitecture(asis, tobe);
    expect(asis.source).toBe('derived');
    expect(tobe.source).toBe('derived');
    expect(result.counts.same).toBe(0);
    expect(result.counts.asisOnly).toBe(0);
    expect(result.counts.tobeOnly).toBe(0);
    expect(result.counts.unmatched).toBeGreaterThan(0);
    expect(resolveArchView(null, null)).toBe('compare');
    expect(resolveArchView(null, '3d')).toBe('tobe');
    expect(resolveArchView('asis', '3d')).toBe('asis');
    expect(resolveArchView('compare', '3d')).toBe('compare');
  });

  it('marks duplicate names unmatched even when they occur on only one side', () => {
    const pack = loadPack({ ...samplePack, extensions: { architecture: {
      asIs: [{ layer: 'data', name: 'Old' }, { layer: 'data', name: 'Old' }, { layer: 'data', name: 'Only current' }],
      toBe: [{ layer: 'data', name: 'New' }, { layer: 'data', name: 'New' }, { layer: 'data', name: 'Only future' }],
    } } });
    const result = compareArchitecture(buildArchitecture('asis', pack), buildArchitecture('tobe', pack));
    expect(result.counts).toEqual({ same: 0, asisOnly: 1, tobeOnly: 1, unmatched: 4 });
    expect(result.layers.flatMap((layer) => layer.rows).filter((row) => row.status === 'unmatched')).toHaveLength(4);
  });

  it('the 3D model stacks the layers and keeps every block', () => {
    const m = buildArchModel(buildArchitecture('tobe', data));
    expect(m.objects.filter((o) => o.kind === 'layer')).toHaveLength(5);
    expect(m.objects.filter((o) => o.kind === 'block')).toHaveLength(products.size);
  });
});

describe('scene models', () => {
  it('map: every site and flow with both ends resolved, products at LOD 2', () => {
    const m = buildMapModel(data);
    expect(m.objects.filter((o) => o.kind === 'site')).toHaveLength(entitiesOf('site', data).length);
    expect(m.flows).toHaveLength(samplePack.flows.length);
    expect(m.objects.filter((o) => o.kind === 'product').every((o) => o.lod === 2)).toBe(true);
    expect(m.outline.length).toBeGreaterThan(0);
  });

  it('framing a deep object reaches the deepest LOD; the root stays at LOD 0', () => {
    const map = buildMapModel(data);
    const product = map.objects.find((o) => o.kind === 'product')!;
    expect(ancestry(map, product.id).map((o) => o.kind)).toEqual(['country', 'site', 'product']);
    expect(lodForDistance(poseFor(map, product, map.home).distance, map.lodThresholds)).toBe(2);
    expect(lodForDistance(map.home.distance, map.lodThresholds)).toBe(0);
  });
});
