// Pure helpers for saving the finite scrap field: a seeded generator (so the same seed always
// lays out the same field) and a compact bitset of which pieces have been taken.

/** A bonus-scrap event, saved so its pieces replay on load. */
export interface FieldEvent {
  kind: 'meteors' | 'collision';
  seed: number;
  at: [number, number, number];
  /** Field time it happened at (older saves: 0). */
  t?: number;
  /** Scrap recipe: 2 = the richer wreck-mix scrap; missing = the original dust-heavy mix (older saves replay it). */
  v?: number;
}

export interface FieldSave {
  /** Layout version (FIELD_VERSION in debris.ts). Saves from another layout start a fresh field. */
  v?: number;
  seed: number;
  /** Field time (s): where every orbit has got to. Older saves start at 0. */
  time?: number;
  events?: FieldEvent[];
  /** Base64 bitset over every piece, 1 = taken. */
  taken: string;
  /** Part-emptied Stardust Clusters, as flat [piece index, Stardust left] pairs. */
  loads?: number[];
}

/** Small, fast seeded PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function newSeed() {
  return (Math.random() * 2 ** 32) >>> 0;
}

/** Pack a 0/1 flag array into base64 (8 flags per byte). */
export function encodeBits(flags: ArrayLike<number>): string {
  const bytes = new Uint8Array(Math.ceil(flags.length / 8));
  for (let i = 0; i < flags.length; i++) if (flags[i]) bytes[i >> 3] |= 1 << (i & 7);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function decodeBits(encoded: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  const s = atob(encoded);
  for (let i = 0; i < length; i++) {
    const byte = s.charCodeAt(i >> 3) || 0;
    out[i] = (byte >> (i & 7)) & 1;
  }
  return out;
}
