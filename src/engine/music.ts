// Soundtrack: every .mp3 in src/music, shuffled and looped, crossfading between songs.
// The folder is read at build time, so adding a song only needs a rebuild.

import type { Sfx } from './audio';

const MUSIC_OFF_KEY = 'orbital-scrap-sweeper/music-off';
/** Music level under the master gain, so effects stay on top. */
const LEVEL = 0.35;
/** Seconds of overlap between one song and the next. */
const FADE = 3;

export interface Track {
  url: string;
  title: string;
}

/** "03-Drifting_Home.mp3" -> "Drifting Home"; "12-Baton - Gleam.mp3" -> "Baton - Gleam". */
export function titleFromPath(path: string): string {
  const name = path.split('/').pop()!.replace(/\.mp3$/i, '');
  const title = name
    .replace(/^\s*\d+\s*[-_.]?\s*/, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return title || name;
}

/** Shuffle a copy; if `avoidFirst` would play first, swap it later so no song plays twice in a row. */
export function shuffled<T>(items: T[], avoidFirst?: T, rand = Math.random): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  if (a.length > 1 && a[0] === avoidFirst) [a[0], a[1]] = [a[1], a[0]];
  return a;
}

const files = import.meta.glob('../music/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>;
const TRACKS: Track[] = Object.entries(files).map(([path, url]) => ({ url, title: titleFromPath(path) }));

interface Playing {
  track: Track;
  el: HTMLAudioElement;
  gain: GainNode;
  fading: boolean;
}

export class Music {
  enabled = localStorage.getItem(MUSIC_OFF_KEY) !== '1';
  onTrackStart?: (title: string) => void;

  private ctx: AudioContext | null = null;
  private bus!: GainNode;
  private bag: Track[] = [];
  private last: Track | undefined;
  private current: Playing | null = null;

  constructor(private tracks: Track[] = TRACKS) {
    document.addEventListener('visibilitychange', () => {
      if (!this.current || !this.enabled) return;
      if (document.hidden) this.pauseAll();
      else void this.current.el.play().catch(() => {});
    });
  }

  /** Call after sfx.unlock() from a user gesture. Safe to call again. */
  start(sfx: Sfx) {
    if (this.ctx || !this.tracks.length) return;
    const ctx = sfx.context;
    const out = sfx.output;
    if (!ctx || !out) return;
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = this.enabled ? LEVEL : 0;
    this.bus.connect(out);
    if (this.enabled) this.next();
  }

  /** Turn the music on or off (remembered). Returns true if music is now on. */
  toggle() {
    this.enabled = !this.enabled;
    localStorage.setItem(MUSIC_OFF_KEY, this.enabled ? '0' : '1');
    if (!this.ctx) return this.enabled;
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(this.enabled ? LEVEL : 0, now, 0.15);
    if (this.enabled) {
      if (this.current) void this.current.el.play().catch(() => this.next());
      else this.next();
    } else {
      // Let the fade out finish before pausing.
      setTimeout(() => {
        if (!this.enabled) this.pauseAll();
      }, 600);
    }
    return this.enabled;
  }

  private pauseAll() {
    // A song still fading out is dropped rather than resumed later.
    for (const p of this.fadingOut) this.stop(p);
    this.current?.el.pause();
  }

  private fadingOut = new Set<Playing>();
  /** Songs that failed in a row; stop trying once every song has failed. */
  private failures = 0;

  private pick(): Track {
    if (!this.bag.length) this.bag = shuffled(this.tracks, this.last);
    const t = this.bag.shift()!;
    this.last = t;
    return t;
  }

  /** Start the next song, fading the current one out over FADE seconds. */
  private next() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const prev = this.current;
    if (prev) {
      prev.fading = true;
      const now = ctx.currentTime;
      prev.gain.gain.cancelScheduledValues(now);
      prev.gain.gain.setValueAtTime(prev.gain.gain.value, now);
      prev.gain.gain.linearRampToValueAtTime(0, now + FADE);
      this.fadingOut.add(prev);
      setTimeout(() => this.stop(prev), FADE * 1000 + 200);
    }

    const track = this.pick();
    const el = new Audio(track.url);
    el.preload = 'auto';
    const gain = ctx.createGain();
    ctx.createMediaElementSource(el).connect(gain);
    gain.connect(this.bus);
    const playing: Playing = { track, el, gain, fading: false };
    this.current = playing;

    // Fade in only when crossfading; the first song starts at full level.
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(prev ? 0 : 1, now);
    if (prev) gain.gain.linearRampToValueAtTime(1, now + FADE);

    el.addEventListener('timeupdate', () => {
      if (playing.fading || this.current !== playing) return;
      if (el.duration && el.duration - el.currentTime <= FADE && el.duration > FADE * 2) this.next();
    });
    el.addEventListener('playing', () => (this.failures = 0), { once: true });
    el.addEventListener('ended', () => {
      if (this.current === playing) this.next();
    });
    el.addEventListener('error', () => {
      console.warn(`Music: could not play "${track.title}", skipping`);
      if (this.current !== playing) return;
      if (++this.failures < this.tracks.length) this.next();
    });

    if (!document.hidden) void el.play().catch(() => {});
    this.onTrackStart?.(track.title);
  }

  private stop(p: Playing) {
    if (!this.fadingOut.delete(p)) return;
    p.el.pause();
    p.gain.disconnect();
    p.el.removeAttribute('src');
    p.el.load();
  }
}
