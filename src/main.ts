import './style.css';
import { loadLevel, type Level } from './core/level';
import { LEVELS } from './core/levels';
import { describe, parse, type Action, type Meta, type Quip } from './core/parser';
import { apply, initialState, laserOn, stars, type State } from './core/sim';
import { Sound } from './game/audio';
import { GameScene } from './game/scene';
import { Voice, type VoiceStatus } from './speech/voice';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const input = $<HTMLInputElement>('input');
const SAVE = 'command.stars.v1';

function loadStars(): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

const best = loadStars();
const sound = new Sound();
let scene: GameScene;
let index = 0;
let level: Level;
let state: State;
/** Commands waiting their turn, with the chip that shows each one. */
let queue: { action?: Action; quip?: Quip; chip?: HTMLElement }[] = [];
let running = false;
/** Bumped on every level load so that a stale command loop stops. */
let generation = 0;
let timeLeft: number | null = null;
let timing = false;
let bubbleTimer = 0;

function el(tag: string, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function load(i: number) {
  generation++;
  index = i;
  level = loadLevel(LEVELS[i]);
  state = initialState(level);
  queue = [];
  running = false;
  timing = false;
  timeLeft = level.def.timeLimit ?? null;
  $('overlay').hidden = true;
  $('bubble').hidden = true;
  for (const chip of $('heard').querySelectorAll('span')) chip.remove();
  $('title').textContent = `${i + 1}. ${level.def.name}`;
  $('hint').textContent = level.def.hint;
  scene.load(level, state);
  hud();
}

function hud() {
  $('moves').textContent = `${state.commands} / ★★★ ${level.def.par}`;
  $('timer').hidden = timeLeft === null;
  if (timeLeft !== null) {
    $('timer').textContent = `⏱ ${Math.ceil(timeLeft)}s`;
    $('timer').classList.toggle('low', timeLeft <= 20);
  }
  const beats = $('beats');
  beats.textContent = '';
  for (const l of level.lasers) {
    if (l.on >= l.period) continue;
    const row = el('div', 'laser');
    for (let k = 0; k < l.period; k++) {
      // Dot k is the tick that falls k steps after the current position in the cycle.
      const t = state.tick - (state.tick % l.period) + k;
      row.append(el('b', '', `${laserOn(l, t) ? 'on' : ''} ${k === state.tick % l.period ? 'now' : ''}`));
    }
    beats.append(row);
  }
}

function say(line: string) {
  if (!line) return;
  const bubble = $('bubble');
  bubble.textContent = line;
  bubble.hidden = false;
  const stage = $('stage');
  const p = scene.robotScreen();
  const half = bubble.offsetWidth / 2 + 6;
  bubble.style.left = `${Math.min(Math.max(p.x, half), stage.clientWidth - half)}px`;
  bubble.style.top = `${Math.max(p.y, bubble.offsetHeight + 40)}px`;
  sound.babble();
  clearTimeout(bubbleTimer);
  bubbleTimer = window.setTimeout(() => (bubble.hidden = true), 3800);
}

function command(text: string) {
  sound.unlock();
  const parsed = parse(text);
  const heard = $('heard');
  heard.textContent = 'Heard: ';
  heard.append(el('q', parsed.heard || '(nothing)'), el('br'));
  if (parsed.meta) return meta(parsed.meta);
  if (!$('overlay').hidden || state.status !== 'playing') return;
  for (const action of parsed.actions) {
    const chip = el('span', describe(action));
    heard.append(chip);
    queue.push({ action, chip });
  }
  for (const quip of parsed.quips) queue.push({ quip });
  if (!parsed.actions.length) heard.append(el('span', 'no action'));
  if (parsed.actions.length && timeLeft !== null) timing = true;
  void run();
}

function meta(m: Meta) {
  if (m === 'restart') load(index);
  else if (m === 'menu') menu();
  else if (m === 'next' && (best[index] || state.status === 'won')) load((index + 1) % LEVELS.length);
  else if (m === 'next') say('Next? We have not finished this one. I have standards.');
  else help();
}

async function run() {
  if (running) return;
  running = true;
  const mine = generation;
  while (queue.length && state.status === 'playing') {
    const item = queue.shift()!;
    if (item.quip) {
      say(item.quip.line);
      await scene.gag(item.quip.gag);
    } else if (item.action) {
      item.chip?.classList.add('now');
      const result = apply(level, state, item.action);
      state = result.state;
      // A finished run stops the clock at once, not after the animation.
      if (state.status !== 'playing') timing = false;
      const blocked = result.events.find((e) => e.type === 'bump' || e.type === 'fail');
      if (blocked?.type === 'bump') say(`Ow. That is a ${blocked.reason}. I went anyway, briefly.`);
      else if (blocked?.type === 'fail') {
        say({
          'nothing-there': 'Picking up… the concept of air. Face a crate first.',
          'hands-full': 'My hands are full. I only have the two.',
          'empty-handed': 'Dropping nothing. Flawlessly.',
          'no-room': 'No room there. I refuse to merge the crate with the wall.',
        }[blocked.reason]);
      }
      await scene.play(result.events, state);
      if (mine !== generation) return;
      item.chip?.classList.replace('now', 'done');
      hud();
    }
    if (mine !== generation) return;
  }
  running = false;
  if (state.status === 'won') won();
  else if (state.status === 'zapped') lost('Zapped!', 'The robot would like it noted that it only did what you said.');
}

function show(...nodes: Node[]) {
  timing = false;
  $('card').replaceChildren(...nodes);
  $('overlay').hidden = false;
}

function buttons(...list: [string, () => void, boolean?][]) {
  const row = el('div', '', 'row');
  for (const [label, fn, primary] of list) {
    const b = el('button', label, primary ? 'primary' : '');
    b.onclick = () => {
      sound.unlock();
      fn();
    };
    row.append(b);
  }
  return row;
}

function close() {
  $('overlay').hidden = true;
  if (timeLeft !== null && state.commands > 0 && state.status === 'playing') timing = true;
}

function won() {
  const got = stars(level.def.par, state.commands);
  best[index] = Math.max(best[index] ?? 0, got);
  localStorage.setItem(SAVE, JSON.stringify(best));
  queue = [];
  const row = el('div', '', 'stars');
  for (let i = 0; i < 3; i++) {
    const star = el('i', '★', i < got ? 'lit' : '');
    star.style.animationDelay = `${0.2 + i * 0.3}s`;
    if (i < got) setTimeout(() => sound.star(i), 200 + i * 300);
    row.append(star);
  }
  const last = index === LEVELS.length - 1;
  show(
    row,
    el('h2', last ? 'All deliveries done!' : 'Delivered!'),
    el('p', `${state.commands} commands. Three stars takes ${level.def.par}.`),
    buttons(
      ['Replay', () => load(index)],
      last ? ['Levels', menu, true] : ['Next level', () => load(index + 1), true],
    ),
  );
}

function lost(title: string, why: string) {
  queue = [];
  show(el('h2', title), el('p', why), buttons(['Levels', menu], ['Try again', () => load(index), true]));
}

function menu() {
  const grid = el('div', '', 'levels');
  LEVELS.forEach((l, i) => {
    const b = el('button', String(i + 1), i === index ? 'current' : '');
    b.title = l.name;
    b.append(el('small', '★'.repeat(best[i] ?? 0)));
    b.onclick = () => load(i);
    grid.append(b);
  });
  show(el('h2', 'Levels'), grid, buttons(['How to play', help], ['Back', close, true]));
}

function help() {
  show(
    el('h2', 'Command the robot'),
    el('p', 'Put every crate on a green pad. Say or type: forward 3, back, turn left, turn right, turn around, pick up, drop, wait 2, restart.'),
    el('p', 'Chain them: "forward 2, pick up". Fewer commands earn more stars.'),
    el('p', 'Keys: arrows move and turn, space picks up or drops, W waits, R restarts, M talks.'),
    el('p', 'The first use of the mic downloads a speech model (about 40 MB). Your voice stays on your device.'),
    buttons(['Play', close, true]),
  );
}

const voice = new Voice(command, (s: VoiceStatus) => {
  const mic = $('mic');
  mic.classList.toggle('listening', s.state === 'listening');
  mic.textContent = s.state === 'thinking' || s.state === 'loading' ? '…' : '🎤';
  sound.duck(s.state === 'listening');
  const heard = $('heard');
  if (s.state === 'listening') heard.textContent = 'Listening… speak, then pause.';
  if (s.state === 'thinking') heard.textContent = 'Working out what you said…';
  if (s.state === 'loading') heard.textContent = `Downloading the speech model (first time only): ${s.percent}%`;
  if (s.state === 'error') heard.textContent = `Voice is unavailable: ${s.message}`;
});

async function start() {
  scene = await GameScene.create($('stage'), sound);
  const firstUnsolved = LEVELS.findIndex((_, i) => !best[i]);
  load(firstUnsolved < 0 ? 0 : firstUnsolved);

  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim()) command(input.value);
    input.value = '';
  });
  $('mic').onclick = () => {
    sound.unlock();
    void voice.toggle();
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>('#pad button')) {
    b.onclick = () => command(b.dataset.say!);
  }
  $('menuBtn').onclick = () => {
    sound.unlock();
    menu();
  };
  $('restartBtn').onclick = () => load(index);
  $('muteBtn').onclick = () => {
    sound.unlock();
    sound.setMuted(!sound.muted);
    $('muteBtn').textContent = sound.muted ? '🔇' : '🔊';
  };
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.key === 'Escape') return $('overlay').hidden ? menu() : close();
    if (document.activeElement === input && input.value) return;
    const keys: Record<string, string> = {
      ArrowUp: 'forward', ArrowDown: 'back', ArrowLeft: 'turn left', ArrowRight: 'turn right',
    };
    const typing = document.activeElement === input;
    let text = keys[e.key];
    if (!typing && e.key === ' ' && !(e.target instanceof HTMLButtonElement)) text = state.carrying ? 'drop' : 'pick up';
    if (!typing && e.key.toLowerCase() === 'w') text = 'wait';
    if (!typing && e.key.toLowerCase() === 'r') text = 'restart';
    if (!typing && e.key.toLowerCase() === 'm') {
      sound.unlock();
      void voice.toggle();
      return;
    }
    if (!text) return;
    e.preventDefault();
    command(text);
  });

  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    if (!timing || timeLeft === null || document.hidden) return;
    timeLeft = Math.max(0, timeLeft - dt);
    hud();
    if (timeLeft === 0) {
      generation++;
      running = false;
      state = { ...state, status: 'zapped' };
      lost('Out of time', 'The delivery window closed. The robot blames traffic.');
    }
  }, 100);

  if (!best.length) help();
}

start().catch((err) => {
  console.error(err);
  $('heard').textContent = 'This browser could not start the 3D game. Try an up to date Chrome, Edge, Firefox or Safari.';
});
