/** Every sound is synthesised, so there are no audio files to license. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: AudioNode;
  private alarmIn = 0;
  private beatIn = 0;

  /** Browsers only allow audio after a key press or click, so call this from one. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const limit = this.ctx.createDynamicsCompressor();
      limit.connect(this.ctx.destination);
      this.out = limit;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, vol: number, cutoff: number) {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    const f = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    g.gain.value = vol;
    src.buffer = buf;
    src.connect(f).connect(g).connect(this.out);
    src.start();
  }

  /** Alarm and heartbeat, both quickening as `urgency` goes from 0 to 1. */
  tension(urgency: number, dt: number) {
    this.beatIn -= dt;
    this.alarmIn -= dt;
    if (this.beatIn <= 0) {
      this.beatIn = 60 / (70 + 120 * urgency);
      this.tone(62, 0.12, 'sine', 0.5 + 0.3 * urgency, 40);
      this.tone(55, 0.12, 'sine', 0.35 + 0.2 * urgency, 38, this.beatIn * 0.28);
    }
    if (this.alarmIn <= 0) {
      this.alarmIn = 2.4 - 1.95 * urgency;
      this.tone(620 + 260 * urgency, Math.min(0.35, this.alarmIn * 0.6), 'sawtooth', 0.04 + 0.06 * urgency, 420);
    }
  }

  restart() {
    this.alarmIn = 0.2;
    this.beatIn = 0;
    this.tone(440, 0.12, 'square', 0.08, 880);
  }
  dash() { this.noise(0.16, 0.35, 2600); this.tone(240, 0.14, 'sawtooth', 0.06, 900); }
  grab() { this.tone(330, 0.1, 'triangle', 0.25, 660); this.tone(660, 0.12, 'triangle', 0.18, 990, 0.07); }
  toss() { this.noise(0.14, 0.2, 1500); this.tone(520, 0.18, 'triangle', 0.14, 260); }
  deliver(n: number) { this.tone(440 * 2 ** (n / 12), 0.25, 'triangle', 0.3); this.tone(660 * 2 ** (n / 12), 0.3, 'sine', 0.2, undefined, 0.07); }
  windup() { this.tone(180, 0.42, 'sawtooth', 0.16, 760); }
  lunge() { this.noise(0.25, 0.5, 1200); }
  nearMiss() { this.tone(1200, 0.45, 'sine', 0.25, 200); this.noise(0.35, 0.25, 6000); }
  hit() {
    this.noise(0.55, 1.4, 3200);
    this.tone(110, 0.7, 'sine', 1, 28);
    this.tone(320, 0.3, 'square', 0.25, 60);
  }
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.45, 'triangle', 0.3, undefined, i * 0.09)); }
  meltdown() { this.noise(1.8, 1.6, 900); this.tone(70, 1.8, 'sawtooth', 0.6, 20); }
}
