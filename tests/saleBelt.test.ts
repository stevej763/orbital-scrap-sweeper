import { describe, expect, it } from 'vitest';
import { emptyCargo } from '../src/game/economy';
import { sampleSale } from '../src/game/saleBelt';

describe('sale belt sample', () => {
  it('shows every kind sold, never more than were sold, and caps the total', () => {
    const cargo = { ...emptyCargo(), dust: 120_000, bolt: 40, core: 1 };
    const ids = sampleSale(cargo, 44);
    expect(ids).toHaveLength(44);
    expect(ids).toContain('core');
    expect(ids).toContain('bolt');
    expect(ids.filter((i) => i === 'core')).toHaveLength(1);
    expect(ids.filter((i) => i === 'dust').length).toBeGreaterThan(ids.filter((i) => i === 'bolt').length);
  });

  it('shows a small hold part for part', () => {
    const ids = sampleSale({ ...emptyCargo(), nut: 3, gear: 2 }, 44);
    expect(ids.sort()).toEqual(['gear', 'gear', 'nut', 'nut', 'nut']);
    expect(sampleSale(emptyCargo())).toEqual([]);
  });
});
