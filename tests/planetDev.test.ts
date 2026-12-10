import { describe, expect, it } from 'vitest';
import { LAUNCH_FROM, STAGES, buildLayout, development, isLand, revealed, stageOf } from '../src/game/planetDev';

const layout = buildLayout();

describe('planet colony layout', () => {
  it('is the same every time for a seed', () => {
    const again = buildLayout();
    expect(again.buildings.length).toBe(layout.buildings.length);
    expect(again.buildings[10]).toEqual(layout.buildings[10]);
    expect(again.roads.length).toBe(layout.roads.length);
  });

  it('keeps each list sorted by when it shows', () => {
    for (const list of [layout.buildings, layout.roads, layout.lights]) {
      for (let i = 1; i < list.length; i++) expect(list[i].t).toBeGreaterThanOrEqual(list[i - 1].t);
    }
  });

  it('builds only on land', () => {
    for (const b of layout.buildings) expect(isLand(b.n)).toBe(true);
    for (const p of layout.ports) expect(isLand(p.n)).toBe(true);
  });

  it('starts with one port and a few huts, and grows steadily to the end', () => {
    expect(revealed(layout.ports, 0)).toBe(1);
    expect(revealed(layout.buildings, 0)).toBeGreaterThan(0);
    expect(revealed(layout.buildings, 0)).toBeLessThan(10);
    let last = -1;
    for (let d = 0; d <= 1.0001; d += 0.05) {
      const n = revealed(layout.buildings, d);
      expect(n).toBeGreaterThanOrEqual(last);
      last = n;
    }
    expect(revealed(layout.buildings, 1)).toBe(layout.buildings.length);
    expect(revealed(layout.ports, 1)).toBe(layout.ports.length);
    const counts = [0, 0.02, 0.1, 0.25, 0.5, 0.75, 1].map((d) => `${d}: ${revealed(layout.buildings, d)}b ${revealed(layout.roads, d)}r ${revealed(layout.lights, d)}l`);
    console.log(counts.join(' | '));
  });

  it('turns delivered scrap into development', () => {
    expect(development(0, 100)).toBe(0);
    expect(development(1, 100)).toBeCloseTo(0.158, 2);
    expect(development(100, 100)).toBe(1);
    expect(development(500, 100)).toBe(1);
    expect(development(5, 0)).toBe(0);
  });

  it('names the stages in order', () => {
    expect(stageOf(0)).toBe(0);
    expect(stageOf(1)).toBe(STAGES.length - 1);
    expect(STAGES[stageOf(LAUNCH_FROM)].name).toBe('launch');
  });
});
