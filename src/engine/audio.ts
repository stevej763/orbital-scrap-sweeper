// All sound is synthesised with Web Audio: no files to load.

const MUTE_KEY = 'orbital-scrap-sweeper/muted';

/** Sound effects. Call unlock() from a user gesture before anything plays. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private beamGain!: GainNode;
  private thrustGain!: GainNode;
  private noiseBuf!: AudioBuffer;
  private lastGrab = 0;
  muted = localStorage.getItem(MUTE_KEY) === '1';

  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.noiseBuf = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.buildLoops();
    }
    void this.ctx.resume();
  }

  /** The audio graph, once unlocked: music plays through the same master (so M mutes it too). */
  get context() {
    return this.ctx;
  }

  get output(): AudioNode | null {
    return this.ctx ? this.master : null;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.02);
    return this.muted;
  }

  /** Beam hum and thruster hiss run all the time; these set their volume. */
  setBeam(on: boolean) {
    if (this.ctx) this.beamGain.gain.setTargetAtTime(on ? 0.12 : 0, this.ctx.currentTime, 0.05);
  }

  setThrust(on: boolean) {
    if (this.ctx) this.thrustGain.gain.setTargetAtTime(on ? 0.08 : 0, this.ctx.currentTime, 0.08);
  }

  /** A pickup pop, higher for more valuable tiers (0..3). Throttled so the beam doesn't roar. */
  grab(tier: number, gold: boolean) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!gold && now - this.lastGrab < 0.06) return;
    this.lastGrab = now;
    const f = [520, 620, 760, 980][tier] * (0.95 + Math.random() * 0.1);
    this.tone(f, 0.07, 'triangle', 0.12, f * 1.6);
    if (gold) {
      this.tone(1320, 0.3, 'sine', 0.1, 1320, 0.05);
      this.tone(1760, 0.35, 'sine', 0.08, 1760, 0.12);
    }
  }

  /** Receipt printer: a dry click per line, and a till chime when "Paid" lands. */
  printLine(last: boolean) {
    this.noise(0.025, 0.15, 2500);
    if (last) {
      this.tone(880, 0.18, 'triangle', 0.12);
      this.tone(1320, 0.35, 'triangle', 0.12, 1320, 0.09);
    }
  }

  /** A sold part going into the counter's intake: a soft, low clunk. */
  intake() {
    this.noise(0.05, 0.07, 500);
  }

  buy() {
    this.noise(0.05, 0.2, 900);
    this.tone(330, 0.1, 'square', 0.05, 220);
  }

  /** Teleport: a rising whoosh and a soft landing chime. */
  teleport() {
    this.tone(220, 0.45, 'sine', 0.12, 1760);
    this.noise(0.4, 0.12, 3000);
    this.tone(1320, 0.35, 'triangle', 0.07, 880, 0.4);
  }

  holdFull() {
    this.tone(150, 0.25, 'sawtooth', 0.08, 120);
  }

  alert() {
    [0, 0.25].forEach((t) => {
      this.tone(660, 0.12, 'square', 0.06, 660, t);
      this.tone(440, 0.12, 'square', 0.06, 440, t + 0.12);
    });
  }

  rumble() {
    this.noise(1.6, 0.25, 180);
  }

  fanfare() {
    [523, 659, 784, 1047].forEach((f, k) => this.tone(f, 0.35, 'triangle', 0.12, f, k * 0.13));
  }

  private buildLoops() {
    const ctx = this.ctx!;
    // Beam: two detuned saws through a low-pass, with a slow wobble.
    this.beamGain = ctx.createGain();
    this.beamGain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    for (const f of [110, 111.7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(lp);
      o.start();
    }
    const lfo = ctx.createOscillator();
    const lfoAmt = ctx.createGain();
    lfo.frequency.value = 5;
    lfoAmt.gain.value = 200;
    lfo.connect(lfoAmt).connect(lp.frequency);
    lfo.start();
    lp.connect(this.beamGain).connect(this.master);
    // Thrusters: looping band-passed noise.
    this.thrustGain = ctx.createGain();
    this.thrustGain.gain.value = 0;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 500;
    bp.Q.value = 0.7;
    src.connect(bp).connect(this.thrustGain).connect(this.master);
    src.start();
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo = freq, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, cutoff: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
}
