import './style.css';
import { Sound } from './audio';
import { RULES, newRound, step, type Event, type Input, type State } from './sim';
import { View } from './view';

const $ = (id: string) => document.getElementById(id)!;
const DT = 1 / 120;
/** Keys are ignored this long after a round ends, so a panicked press doesn't skip the result. */
const RESTART_LOCK = 0.35;

const view = new View($('stage'));
const sound = new Sound();
const held = new Set<string>();
let state: State = newRound(Date.now());
let playing = false;
let dashPressed = false;
let usePressed = false;
let debt = 0;
let freeze = 0;
let slow = 0;
let overFor = 0;
let last = performance.now();

function flash(kind: 'hit' | 'close' | 'good' | 'boom', text = '') {
  const el = $('flash');
  el.className = '';
  void el.offsetWidth;
  el.className = kind;
  el.textContent = text;
}

function start() {
  sound.unlock();
  state = newRound(Math.random() * 1e9);
  playing = true;
  dashPressed = usePressed = false;
  debt = freeze = slow = overFor = 0;
  view.reset();
  sound.restart();
  $('menu').hidden = true;
  $('end').hidden = true;
  $('hud').hidden = false;
  $('flash').className = '';
  (document.activeElement as HTMLElement | null)?.blur();
}

function finish(title: string, text: string, good: boolean) {
  $('end').className = good ? 'good' : 'bad';
  $('endTitle').textContent = title;
  $('endText').textContent = text;
  $('end').hidden = false;
}

function react(e: Event) {
  switch (e.type) {
    case 'dash': sound.dash(); break;
    case 'grab': sound.grab(); break;
    case 'throw': sound.toss(); break;
    case 'deliver':
      sound.deliver(e.delivered);
      view.burst({ x: 0, z: 0 }, 0x46f08a, 14);
      break;
    case 'windup': sound.windup(); break;
    case 'lunge': sound.lunge(); break;
    case 'nearMiss':
      slow = 0.45;
      sound.nearMiss();
      flash('close', 'CLOSE! Dash ready');
      break;
    case 'hit':
      freeze = 0.14;
      view.shake = 1;
      sound.hit();
      view.burst(state.player, 0xff2d55, 40);
      flash('hit', e.lostCore ? 'HIT! Core lost' : 'HIT!');
      break;
    case 'win':
      sound.win();
      view.burst({ x: 0, z: 0 }, 0xffd166, 120);
      finish('REACTOR SAVED', `${state.timeLeft.toFixed(1)} seconds to spare`, true);
      break;
    case 'lose':
      if (e.reason === 'meltdown') {
        sound.meltdown();
        view.shake = 2;
        view.burst({ x: 0, z: 0 }, 0xff9f1c, 250);
        flash('boom');
        finish('MELTDOWN', `${RULES.goal - state.delivered} cores short`, false);
      } else {
        finish('CAUGHT', `${state.delivered} of ${RULES.goal} cores, ${Math.ceil(state.timeLeft)} s left`, false);
      }
      break;
  }
}

function input(): Input {
  const down = (...codes: string[]) => (codes.some((c) => held.has(c)) ? 1 : 0);
  const i = {
    x: down('KeyD', 'ArrowRight') - down('KeyA', 'ArrowLeft'),
    z: down('KeyS', 'ArrowDown') - down('KeyW', 'ArrowUp'),
    dash: dashPressed,
    use: usePressed,
  };
  dashPressed = usePressed = false;
  return i;
}

function hud() {
  $('time').textContent = state.timeLeft.toFixed(state.timeLeft < 10 ? 1 : 0);
  $('time').classList.toggle('low', state.timeLeft <= 20);
  $('cores').textContent = `${state.delivered} / ${RULES.goal}`;
  $('lives').textContent = ['♥♥', '♥♡', '♡♡'][state.hits];
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const real = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  let dt = real;
  if (freeze > 0) {
    freeze -= real;
    dt = 0;
  } else if (slow > 0) {
    slow -= real;
    dt = real * 0.35;
  }
  if (playing && state.result === 'playing') {
    debt += dt;
    // A key press is applied on the very next frame, even in slow motion.
    if (dashPressed || usePressed) debt = Math.max(debt, DT);
    while (debt >= DT) {
      debt -= DT;
      for (const e of step(state, input(), DT)) react(e);
    }
    if (state.result === 'playing') sound.tension(1 - state.timeLeft / RULES.time, real);
  } else if (playing) {
    overFor += real;
  }
  hud();
  view.draw(state, dt);
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.code) || e.code === 'Escape') return;
  e.preventDefault();
  if (e.repeat) return;
  if (!playing || state.result !== 'playing') {
    if (!playing || overFor >= RESTART_LOCK) {
      start();
      held.add(e.code);
    }
    return;
  }
  held.add(e.code);
  if (e.code === 'Space') dashPressed = true;
  if (e.code === 'KeyE') usePressed = true;
});
addEventListener('keyup', (e) => held.delete(e.code));
addEventListener('blur', () => held.clear());
$('play').addEventListener('click', start);
requestAnimationFrame(frame);
