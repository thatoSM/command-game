/** Deterministic game rules. The 3D scene only draws what these functions report. */
import { DIRS, type Laser, type Level, type Pos } from './level';
import type { Action } from './parser';

export interface State {
  x: number;
  y: number;
  /** 0 north, 1 east, 2 south, 3 west. Unbounded so turns animate the short way. */
  dir: number;
  carrying: boolean;
  crates: Pos[];
  tick: number;
  commands: number;
  status: 'playing' | 'won' | 'zapped';
}

export type GameEvent =
  | { type: 'move'; x: number; y: number; reverse: boolean }
  | { type: 'bump'; x: number; y: number; reason: 'wall' | 'crate' | 'door' }
  | { type: 'turn'; dir: number }
  | { type: 'pickup'; index: number }
  | { type: 'drop'; index: number; x: number; y: number }
  | { type: 'fail'; reason: 'nothing-there' | 'hands-full' | 'empty-handed' | 'no-room' }
  | { type: 'wait' }
  | { type: 'tick'; tick: number }
  | { type: 'zap'; x: number; y: number }
  | { type: 'win' };

export function initialState(level: Level): State {
  return {
    x: level.start.x, y: level.start.y, dir: level.dir, carrying: false,
    crates: level.crates.map((c) => ({ ...c })), tick: 0, commands: 0, status: 'playing',
  };
}

export const facing = (dir: number) => DIRS[((dir % 4) + 4) % 4];

export const carried = (s: State): number => s.crates.findIndex((c) => c.x < 0);

export function crateAt(s: State, x: number, y: number): number {
  return s.crates.findIndex((c) => c.x === x && c.y === y);
}

const occupied = (s: State, x: number, y: number) =>
  (s.x === x && s.y === y) || crateAt(s, x, y) >= 0;

/** A door is open while its plate is held down, or while something stands in it. */
export function doorOpen(level: Level, s: State, id: 'D' | 'F'): boolean {
  return (
    level.plates.some((p) => p.id === id && occupied(s, p.x, p.y)) ||
    level.doors.some((d) => d.id === id && occupied(s, d.x, d.y))
  );
}

function blocker(level: Level, s: State, x: number, y: number): 'wall' | 'crate' | 'door' | null {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) return 'wall';
  if (level.solid[y * level.width + x]) return 'wall';
  if (crateAt(s, x, y) >= 0) return 'crate';
  const door = level.doors.find((d) => d.x === x && d.y === y);
  if (door && !doorOpen(level, s, door.id)) return 'door';
  return null;
}

export const laserOn = (l: Laser, tick: number) => (tick + l.phase) % l.period < l.on;

/** Cells covered by a beam. Walls, closed doors and crates stop it. */
export function beam(level: Level, s: State, l: Laser): Pos[] {
  const d = DIRS[l.dir];
  const cells: Pos[] = [];
  for (let x = l.x + d.x, y = l.y + d.y; ; x += d.x, y += d.y) {
    const b = blocker(level, s, x, y);
    if (b) break;
    cells.push({ x, y });
  }
  return cells;
}

const zapped = (level: Level, s: State) =>
  level.lasers.some(
    (l) => laserOn(l, s.tick) && beam(level, s, l).some((c) => c.x === s.x && c.y === s.y),
  );

const solved = (level: Level, s: State) =>
  level.pads.length > 0 && level.pads.every((p) => crateAt(s, p.x, p.y) >= 0);

export interface Result {
  state: State;
  events: GameEvent[];
}

/** Runs one command. Every step, turn, grab or wait advances the clock by one tick. */
export function apply(level: Level, before: State, action: Action): Result {
  const s: State = { ...before, crates: before.crates.map((c) => ({ ...c })) };
  const events: GameEvent[] = [];
  if (s.status !== 'playing') return { state: s, events };
  s.commands++;

  /** Advances time and checks for lasers. Returns false when the run is over. */
  const tick = (): boolean => {
    s.tick++;
    events.push({ type: 'tick', tick: s.tick });
    if (zapped(level, s)) {
      s.status = 'zapped';
      events.push({ type: 'zap', x: s.x, y: s.y });
      return false;
    }
    if (solved(level, s)) {
      s.status = 'won';
      events.push({ type: 'win' });
      return false;
    }
    return true;
  };

  const ahead = () => {
    const d = facing(s.dir);
    return { x: s.x + d.x, y: s.y + d.y };
  };

  switch (action.type) {
    case 'forward':
    case 'back': {
      const sign = action.type === 'forward' ? 1 : -1;
      for (let i = 0; i < action.n; i++) {
        const d = facing(s.dir);
        const x = s.x + d.x * sign;
        const y = s.y + d.y * sign;
        const b = blocker(level, s, x, y);
        if (b) {
          events.push({ type: 'bump', x, y, reason: b });
          tick();
          break;
        }
        s.x = x;
        s.y = y;
        events.push({ type: 'move', x, y, reverse: sign < 0 });
        if (!tick()) break;
      }
      break;
    }
    case 'left':
    case 'right':
    case 'around':
      s.dir += action.type === 'left' ? -1 : action.type === 'right' ? 1 : 2;
      events.push({ type: 'turn', dir: s.dir });
      tick();
      break;
    case 'pickup': {
      const a = ahead();
      const index = crateAt(s, a.x, a.y);
      if (s.carrying) events.push({ type: 'fail', reason: 'hands-full' });
      else if (index < 0) events.push({ type: 'fail', reason: 'nothing-there' });
      else {
        s.carrying = true;
        s.crates[index] = { x: -1, y: -1 };
        events.push({ type: 'pickup', index });
      }
      tick();
      break;
    }
    case 'drop': {
      const a = ahead();
      const index = carried(s);
      if (index < 0) events.push({ type: 'fail', reason: 'empty-handed' });
      else if (blocker(level, s, a.x, a.y)) events.push({ type: 'fail', reason: 'no-room' });
      else {
        s.carrying = false;
        s.crates[index] = a;
        events.push({ type: 'drop', index, x: a.x, y: a.y });
      }
      tick();
      break;
    }
    case 'wait':
      for (let i = 0; i < action.n; i++) {
        events.push({ type: 'wait' });
        if (!tick()) break;
      }
      break;
  }
  return { state: s, events };
}

/** 3 stars at par, 2 within three extra commands, otherwise 1. */
export function stars(par: number, commands: number): 1 | 2 | 3 {
  return commands <= par ? 3 : commands <= par + 3 ? 2 : 1;
}
