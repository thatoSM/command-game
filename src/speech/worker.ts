/** Runs Whisper off the main thread. The model is downloaded once, then cached by the browser. */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

env.allowLocalModels = false;

export type ToWorker = { type: 'load' } | { type: 'transcribe'; audio: Float32Array };
export type FromWorker =
  | { type: 'progress'; percent: number }
  | { type: 'ready' }
  | { type: 'text'; text: string }
  | { type: 'error'; message: string };

const post = (m: FromWorker) => self.postMessage(m);
let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null;

function load() {
  const files = new Map<string, { loaded: number; total: number }>();
  asr ??= pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', {
    device: 'wasm',
    dtype: 'q8',
    progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== 'progress' || !p.file || !p.total) return;
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
      let loaded = 0;
      let total = 0;
      for (const f of files.values()) {
        loaded += f.loaded;
        total += f.total;
      }
      post({ type: 'progress', percent: Math.round((loaded / total) * 100) });
    },
  });
  asr.catch(() => (asr = null));
  return asr;
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  try {
    const model = await load();
    if (e.data.type === 'load') return post({ type: 'ready' });
    const out = await model(e.data.audio);
    post({ type: 'text', text: (Array.isArray(out) ? out[0] : out).text });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
