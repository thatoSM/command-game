/** All sound is synthesised with Web Audio, so there are no audio files to license. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private music: GainNode | null = null;
  private musicTimer = 0;
  muted = false;

  /** Browsers only allow audio after a user gesture, so call this from one. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.muted ? 0 : 0.6;
      this.out.connect(this.ctx.destination);
      this.startMusic();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.out.gain.value = m ? 0 : 0.6;
  }

  /** Quietens the music while the microphone is listening. */
  duck(on: boolean) {
    if (this.ctx && this.music) this.music.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  private tone(
    freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.2,
    slideTo?: number, delay = 0, dest?: AudioNode,
  ) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(dest ?? this.out);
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

  private startMusic() {
    const ctx = this.ctx!;
    this.music = ctx.createGain();
    this.music.connect(this.out);
    const chords = [[220, 277.2, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6], [196, 246.9, 329.6]];
    let i = 0;
    const play = () => {
      if (ctx.state === 'running') {
        for (const f of chords[i % chords.length]) this.tone(f / 2, 3.8, 'sine', 0.035, undefined, 0, this.music!);
        this.tone(chords[i % chords.length][i % 3] * 2, 1.2, 'triangle', 0.02, undefined, 1.6, this.music!);
        i++;
      }
    };
    play();
    this.musicTimer = window.setInterval(play, 3600);
  }

  dispose() {
    clearInterval(this.musicTimer);
    void this.ctx?.close();
    this.ctx = null;
  }

  step() { this.noise(0.09, 0.25, 700); this.tone(110, 0.09, 'square', 0.05, 80); }
  turn() { this.tone(300, 0.16, 'sawtooth', 0.04, 520); }
  bump() { this.noise(0.18, 0.5, 400); this.tone(90, 0.2, 'sine', 0.3, 50); }
  pickup() { this.tone(330, 0.12, 'triangle', 0.2, 660); this.tone(660, 0.15, 'triangle', 0.15, 990, 0.1); }
  drop() { this.noise(0.25, 0.6, 500); this.tone(120, 0.25, 'sine', 0.35, 45); }
  door() { this.tone(160, 0.35, 'sawtooth', 0.05, 90); this.noise(0.3, 0.12, 1800); }
  tick() { this.tone(1400, 0.03, 'square', 0.02); }
  zap() { this.tone(900, 0.5, 'sawtooth', 0.2, 60); this.noise(0.5, 0.45, 5000); }
  fail() { this.tone(220, 0.2, 'square', 0.1); this.tone(160, 0.35, 'square', 0.1, undefined, 0.2); }
  star(i: number) { this.tone([660, 880, 1320][i], 0.4, 'triangle', 0.25); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.2, undefined, i * 0.11)); }
  /** Robot chatter: a few random beeps. */
  babble() {
    for (let i = 0; i < 6; i++) {
      this.tone(380 + Math.random() * 700, 0.07, 'square', 0.05, undefined, i * 0.08);
    }
  }
}
