# Command

A 3D puzzle game you play by talking. Tell the robot `forward 3`, `turn left`, `pick up`, `drop` or
`wait`, and get every crate onto a green pad. It takes you very literally.

**Play:** https://thatosm.github.io/command-game/

## How to play

- Tap the mic and speak, then pause. Or type, or use the on-screen buttons.
- Chain commands: `forward 2, pick up`.
- Every step, turn, grab or wait is one tick of the lasers.
- Fewer commands earn more stars (up to three). Some levels have a timer.
- Keys: arrows move and turn, space picks up or drops, W waits, R restarts, M talks.

Speech is recognised on your device by Whisper tiny. Nothing you say is sent anywhere. The first use
of the mic downloads the model (about 40 MB) from Hugging Face, and the speech engine from jsDelivr.

## Reactor

A second, separate game in this repository: https://thatosm.github.io/command-game/reactor/

Get 24 power cores into the reactor in 90 seconds while a hunter robot chases you. WASD moves,
Space dashes, E grabs and throws. A red lane warns of each lunge; one hit costs a core, two end the
round. The rules are in `src/reactor/sim.ts`, and `tests/reactor-tune.test.ts` plays 600 rounds with a
bot to hold the win rate near one in three. It uses only three.js and code-generated art and sound.

## Develop

```sh
npm ci
npm run dev        # play locally
npm test           # parser and level tests; a solver proves every level can be won
npm run build
```

Pushing to `main` deploys to GitHub Pages (**Settings → Pages → Source: GitHub Actions**).

## Licences

Shipped to the browser:

| Library or model | Licence |
| --- | --- |
| [three.js](https://github.com/mrdoob/three.js) | MIT |
| [Rapier](https://github.com/dimforge/rapier.js) (`@dimforge/rapier3d-compat`) | Apache-2.0 |
| [Transformers.js](https://github.com/huggingface/transformers.js) | Apache-2.0 |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (and `onnxruntime-common`) | MIT |
| [@huggingface/tokenizers](https://github.com/huggingface/tokenizers.js) | Apache-2.0 |
| [@huggingface/jinja](https://github.com/huggingface/huggingface.js) | MIT |
| [protobuf.js](https://github.com/protobufjs/protobuf.js) | BSD-3-Clause |
| [FlatBuffers](https://github.com/google/flatbuffers) | Apache-2.0 |
| [long.js](https://github.com/dcodeIO/long.js) | Apache-2.0 |
| [guid-typescript](https://github.com/NicolasDeveloper/guid-typescript) | ISC |
| [platform.js](https://github.com/bestiejs/platform.js) | MIT |
| [Whisper tiny.en](https://github.com/openai/whisper) by OpenAI, [ONNX conversion](https://huggingface.co/onnx-community/whisper-tiny.en) | MIT (OpenAI's repository); [the model card](https://huggingface.co/openai/whisper-tiny.en) says Apache-2.0 |

Used only to build and test:

| Tool | Licence |
| --- | --- |
| [Vite](https://github.com/vitejs/vite) | MIT |
| [Vitest](https://github.com/vitest-dev/vitest) | MIT |
| [TypeScript](https://github.com/microsoft/TypeScript) | Apache-2.0 |
| [@types/three](https://github.com/DefinitelyTyped/DefinitelyTyped) | MIT |

All graphics and sounds are generated in code; the game has no third-party art or audio.
