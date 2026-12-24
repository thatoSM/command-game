/** Tap to talk: records until you pause, then asks Whisper what you said. */
import type { FromWorker, ToWorker } from './worker';

export type VoiceStatus =
  | { state: 'idle' | 'listening' | 'thinking' }
  | { state: 'loading'; percent: number }
  | { state: 'error'; message: string };

const MAX_MS = 8000;
const SILENCE_MS = 900;

export class Voice {
  private worker: Worker | null = null;
  private ready = false;
  private stopRecording: (() => void) | null = null;
  private busy = false;

  constructor(
    private onText: (text: string) => void,
    private onStatus: (s: VoiceStatus) => void,
  ) {}

  private send(m: ToWorker) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
      this.worker.onerror = () => this.receive({ type: 'error', message: 'the speech engine did not start' });
    }
    this.worker.postMessage(m);
  }

  private receive(m: FromWorker) {
    if (m.type === 'progress') {
      if (!this.ready && !this.stopRecording) this.onStatus({ state: 'loading', percent: m.percent });
      return;
    }
    if (m.type === 'ready') {
      this.ready = true;
      if (!this.busy && !this.stopRecording) this.onStatus({ state: 'idle' });
      return;
    }
    this.busy = false;
    if (m.type === 'text') {
      this.onStatus({ state: 'idle' });
      this.onText(m.text);
    } else {
      this.worker?.terminate();
      this.worker = null;
      this.ready = false;
      this.onStatus({ state: 'error', message: m.message });
    }
  }

  /** Starts listening, or finishes early if already listening. */
  async toggle() {
    if (this.stopRecording) return this.stopRecording();
    if (this.busy) return;
    this.busy = true;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
    } catch {
      this.busy = false;
      this.onStatus({ state: 'error', message: 'no microphone access. Type your command instead.' });
      return;
    }
    this.send({ type: 'load' });
    const ctx = new AudioContext();
    await ctx.resume();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);

    const samples = new Float32Array(analyser.fftSize);
    const started = performance.now();
    let heardAt = 0;
    const watch = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((a, v) => a + v * v, 0) / samples.length);
      const now = performance.now();
      if (rms > 0.02) heardAt = now;
      if (now - started > MAX_MS || (heardAt && now - heardAt > SILENCE_MS)) this.stopRecording?.();
    }, 80);

    this.stopRecording = () => {
      this.stopRecording = null;
      clearInterval(watch);
      recorder.stop();
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      this.onStatus({ state: 'thinking' });
      try {
        const audio = await resample(await new Blob(chunks).arrayBuffer(), ctx);
        this.send({ type: 'transcribe', audio });
      } catch {
        this.busy = false;
        this.onStatus({ state: 'error', message: 'that recording could not be read. Try again.' });
      }
      void ctx.close();
    };
    recorder.start();
    this.onStatus({ state: 'listening' });
  }
}

/** Whisper wants 16 kHz mono. */
async function resample(data: ArrayBuffer, ctx: AudioContext): Promise<Float32Array> {
  const decoded = await ctx.decodeAudioData(data);
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  return (await offline.startRendering()).getChannelData(0);
}
