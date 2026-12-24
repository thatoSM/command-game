/**
 * The rules of Reactor. No drawing or sound here, so tests and the bot player can run thousands of
 * rounds. The floor is the x/z plane, centred on the reactor.
 */
export interface Vec {
  x: number;
  z: number;
}

export const RULES = {
  time: 90,
  goal: 24,
  halfW: 11,
  halfD: 7,
  playerR: 0.45,
  hunterR: 0.6,
  speed: 7,
  carrySpeed: 6,
  dashSpeed: 20,
  dashTime: 0.16,
  dashCooldown: 1.4,
  dashBuffer: 0.15,
  grabRange: 1.2,
  throwSpeed: 13,
  throwDrag: 14,
  reactorR: 1.2,
  intakeR: 1.95,
  coresOnFloor: 3,
  hunterSpeed: 5.8,
  hunterSpeedEnd: 7.4,
  hunterWake: 0.8,
  lungeRange: 3.4,
  windup: 0.45,
  lungeSpeed: 15,
  lungeTime: 0.28,
  recover: 0.7,
  lungeGap: 2.4,
  standOff: 2.3,
  nearMiss: 1.9,
  stun: 1.4,
  mercy: 1.6,
};

export const PILLAR_R = 0.8;
export const PILLARS: Vec[] = [
  { x: -5.5, z: -3 },
  { x: 5.5, z: -3 },
  { x: -5.5, z: 3 },
  { x: 5.5, z: 3 },
];
export const SPAWNS: Vec[] = [
  { x: -9.5, z: -5.5 }, { x: 0, z: -5.8 }, { x: 9.5, z: -5.5 }, { x: -9.5, z: 0 },
  { x: 9.5, z: 0 }, { x: -9.5, z: 5.5 }, { x: 0, z: 5.8 }, { x: 9.5, z: 5.5 },
];

export interface Input {
  x: number;
  z: number;
  /** True only on the step the key went down. */
  dash: boolean;
  use: boolean;
}

export interface Core {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export type HunterMode = 'wake' | 'chase' | 'windup' | 'lunge' | 'recover' | 'stun';

export type Event =
  | { type: 'dash' }
  | { type: 'grab' }
  | { type: 'throw' }
  | { type: 'deliver'; delivered: number }
  | { type: 'windup' }
  | { type: 'lunge' }
  | { type: 'nearMiss' }
  | { type: 'hit'; lostCore: boolean }
  | { type: 'win' }
  | { type: 'lose'; reason: 'caught' | 'meltdown' };

export interface State {
  t: number;
  timeLeft: number;
  result: 'playing' | 'win' | 'caught' | 'meltdown';
  delivered: number;
  hits: number;
  player: Vec & {
    face: Vec;
    carrying: boolean;
    dash: number;
    cooldown: number;
    buffer: number;
    safe: number;
  };
  hunter: Vec & {
    mode: HunterMode;
    timer: number;
    dir: Vec;
    gap: number;
    /** Closest the current lunge has come to the player. */
    closest: number;
    missed: boolean;
  };
  cores: Core[];
  nextId: number;
  seed: number;
}

export function random(s: { seed: number }) {
  s.seed = (s.seed * 16807) % 2147483647;
  return (s.seed - 1) / 2147483646;
}

export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);

export function unit(x: number, z: number): Vec {
  const l = Math.hypot(x, z);
  return l > 1e-6 ? { x: x / l, z: z / l } : { x: 0, z: 0 };
}

/** Pushes a circle out of the walls, the pillars and the reactor. */
export function collide(p: Vec, r: number) {
  for (const [c, cr] of [[{ x: 0, z: 0 }, RULES.reactorR] as const, ...PILLARS.map((c) => [c, PILLAR_R] as const)]) {
    const d = dist(p, c);
    const min = r + cr;
    if (d < min) {
      const n = d > 1e-6 ? unit(p.x - c.x, p.z - c.z) : { x: 1, z: 0 };
      p.x = c.x + n.x * min;
      p.z = c.z + n.z * min;
    }
  }
  p.x = Math.max(-RULES.halfW + r, Math.min(RULES.halfW - r, p.x));
  p.z = Math.max(-RULES.halfD + r, Math.min(RULES.halfD - r, p.z));
}

/** Direction from `from` towards `to` that goes round whatever is in the way. */
export function steer(from: Vec, to: Vec, r: number): Vec {
  const dir = unit(to.x - from.x, to.z - from.z);
  const total = dist(from, to);
  let best: { along: number; dir: Vec } | null = null;
  const obstacles = [{ c: { x: 0, z: 0 }, r: RULES.reactorR }, ...PILLARS.map((c) => ({ c, r: PILLAR_R }))];
  for (const o of obstacles) {
    // Something we are heading for is not in the way.
    if (dist(to, o.c) < o.r + r + 0.7) continue;
    const ox = o.c.x - from.x;
    const oz = o.c.z - from.z;
    const along = ox * dir.x + oz * dir.z;
    const side = ox * -dir.z + oz * dir.x;
    const clear = o.r + r + 0.15;
    if (along <= 0 || along >= total || Math.abs(side) >= clear) continue;
    if (best && along >= best.along) continue;
    const s = side > 0 ? -clear : clear;
    const way = { x: o.c.x - dir.z * s, z: o.c.z + dir.x * s };
    best = { along, dir: unit(way.x - from.x, way.z - from.z) };
  }
  return best ? best.dir : dir;
}

function spawnCore(s: State) {
  const free = SPAWNS.filter(
    (p) => dist(p, s.player) > 4 && s.cores.every((c) => dist(p, c) > 2),
  );
  const list = free.length ? free : SPAWNS;
  const p = list[Math.floor(random(s) * list.length)];
  s.cores.push({ id: s.nextId++, x: p.x, z: p.z, vx: 0, vz: 0 });
}

export function newRound(seed: number): State {
  const s: State = {
    t: 0,
    timeLeft: RULES.time,
    result: 'playing',
    delivered: 0,
    hits: 0,
    player: { x: 0, z: 3.2, face: { x: 0, z: -1 }, carrying: false, dash: 0, cooldown: 0, buffer: 0, safe: 0 },
    hunter: { x: 0, z: -3.6, mode: 'wake', timer: RULES.hunterWake, dir: { x: 0, z: 1 }, gap: 0, closest: 99, missed: false },
    cores: [],
    nextId: 1,
    seed: (Math.abs(Math.floor(seed)) % 2147483646) + 1,
  };
  for (let i = 0; i < 3; i++) random(s);
  for (let i = 0; i < RULES.coresOnFloor; i++) spawnCore(s);
  return s;
}

function deliver(s: State, events: Event[]) {
  s.delivered++;
  events.push({ type: 'deliver', delivered: s.delivered });
  if (s.delivered >= RULES.goal) {
    s.result = 'win';
    events.push({ type: 'win' });
  }
}

function stepPlayer(s: State, input: Input, dt: number, events: Event[]) {
  const p = s.player;
  const move = unit(input.x, input.z);
  if (move.x || move.z) p.face = { ...move };
  p.cooldown = Math.max(0, p.cooldown - dt);
  p.safe = Math.max(0, p.safe - dt);
  p.buffer = input.dash ? RULES.dashBuffer : Math.max(0, p.buffer - dt);
  if (p.buffer > 0 && p.cooldown === 0) {
    p.buffer = 0;
    p.dash = RULES.dashTime;
    p.cooldown = RULES.dashCooldown;
    events.push({ type: 'dash' });
  }
  const dashing = p.dash > 0;
  const v = dashing ? p.face : move;
  const speed = dashing ? RULES.dashSpeed : p.carrying ? RULES.carrySpeed : RULES.speed;
  p.dash = Math.max(0, p.dash - dt);
  p.x += v.x * speed * dt;
  p.z += v.z * speed * dt;
  collide(p, RULES.playerR);

  if (input.use) {
    if (p.carrying) {
      p.carrying = false;
      let aim = p.face;
      // A little help when throwing roughly at the reactor.
      const home = unit(-p.x, -p.z);
      if (aim.x * home.x + aim.z * home.z > 0.85) aim = home;
      s.cores.push({
        id: s.nextId++,
        x: p.x + aim.x * 0.6,
        z: p.z + aim.z * 0.6,
        vx: aim.x * RULES.throwSpeed,
        vz: aim.z * RULES.throwSpeed,
      });
      events.push({ type: 'throw' });
    } else {
      const i = s.cores.findIndex((c) => dist(c, p) <= RULES.grabRange);
      if (i >= 0) {
        s.cores.splice(i, 1);
        p.carrying = true;
        events.push({ type: 'grab' });
      }
    }
  }
  if (p.carrying && Math.hypot(p.x, p.z) <= RULES.intakeR) {
    p.carrying = false;
    deliver(s, events);
  }
}

function stepCores(s: State, dt: number, events: Event[]) {
  for (const c of [...s.cores]) {
    const speed = Math.hypot(c.vx, c.vz);
    if (speed) {
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      const next = Math.max(0, speed - RULES.throwDrag * dt);
      c.vx *= next / speed;
      c.vz *= next / speed;
    }
    if (speed && Math.hypot(c.x, c.z) <= RULES.intakeR) {
      s.cores.splice(s.cores.indexOf(c), 1);
      deliver(s, events);
      if (s.result !== 'playing') return;
    } else {
      collide(c, 0.3);
    }
  }
  while (s.cores.length + (s.player.carrying ? 1 : 0) < RULES.coresOnFloor) spawnCore(s);
}

function hit(s: State, events: Event[]) {
  const p = s.player;
  s.hits++;
  if (s.hits >= 2) {
    s.result = 'caught';
    events.push({ type: 'hit', lostCore: false }, { type: 'lose', reason: 'caught' });
    return;
  }
  // The hit costs a core: the one in your arms, otherwise one back out of the reactor.
  let lostCore = false;
  if (p.carrying) {
    p.carrying = false;
    lostCore = true;
  } else if (s.delivered > 0) {
    s.delivered--;
    lostCore = true;
  }
  p.safe = RULES.mercy;
  s.hunter.mode = 'stun';
  s.hunter.timer = RULES.stun;
  events.push({ type: 'hit', lostCore });
}

function stepHunter(s: State, dt: number, events: Event[]) {
  const h = s.hunter;
  const p = s.player;
  const rage = s.t / RULES.time;
  h.timer -= dt;
  h.gap = Math.max(0, h.gap - dt);
  const gapNow = dist(h, p);
  switch (h.mode) {
    case 'wake':
    case 'stun':
    case 'recover':
      if (h.timer <= 0) h.mode = 'chase';
      break;
    case 'chase': {
      const d = steer(h, p, RULES.hunterR);
      const speed = RULES.hunterSpeed + (RULES.hunterSpeedEnd - RULES.hunterSpeed) * rage;
      h.dir = d;
      // While it can't strike yet it shadows you at arm's length, so every hit has a warning.
      if (h.gap === 0 || gapNow > RULES.standOff) {
        h.x += d.x * speed * dt;
        h.z += d.z * speed * dt;
      }
      if (gapNow < RULES.lungeRange && h.gap === 0 && p.safe === 0) {
        h.mode = 'windup';
        h.timer = RULES.windup;
        events.push({ type: 'windup' });
      }
      break;
    }
    case 'windup':
      // It aims for most of the windup, then commits. That is the moment to dodge.
      if (h.timer > 0.15) h.dir = unit(p.x - h.x, p.z - h.z);
      if (h.timer <= 0) {
        h.mode = 'lunge';
        h.timer = RULES.lungeTime;
        h.closest = 99;
        h.missed = false;
        events.push({ type: 'lunge' });
      }
      break;
    case 'lunge':
      h.x += h.dir.x * RULES.lungeSpeed * dt;
      h.z += h.dir.z * RULES.lungeSpeed * dt;
      break;
  }
  collide(h, RULES.hunterR);

  const d = dist(h, p);
  // Only a lunge hurts, so every hit has a warning first. Otherwise its body is just in the way.
  if (h.mode === 'lunge' && d < RULES.hunterR + RULES.playerR && p.safe === 0 && p.dash === 0) {
    hit(s, events);
    return;
  }
  if (h.mode !== 'lunge' && d < RULES.hunterR + RULES.playerR && p.dash === 0) {
    const n = unit(p.x - h.x, p.z - h.z);
    p.x = h.x + n.x * (RULES.hunterR + RULES.playerR);
    p.z = h.z + n.z * (RULES.hunterR + RULES.playerR);
    collide(p, RULES.playerR);
  }
  if (h.mode === 'lunge') {
    h.closest = Math.min(h.closest, d);
    const passed = d > h.closest + 0.05 || h.timer <= 0;
    if (!h.missed && passed && h.closest < RULES.nearMiss && p.safe === 0) {
      h.missed = true;
      p.cooldown = 0;
      events.push({ type: 'nearMiss' });
    }
    if (h.timer <= 0) {
      h.mode = 'recover';
      h.timer = RULES.recover;
      h.gap = RULES.lungeGap;
    }
  }
}

export function step(s: State, input: Input, dt: number): Event[] {
  const events: Event[] = [];
  if (s.result !== 'playing') return events;
  s.t += dt;
  s.timeLeft = Math.max(0, RULES.time - s.t);
  stepPlayer(s, input, dt, events);
  if (s.result === 'playing') stepCores(s, dt, events);
  if (s.result === 'playing') stepHunter(s, dt, events);
  if (s.result === 'playing' && s.timeLeft === 0) {
    s.result = 'meltdown';
    events.push({ type: 'lose', reason: 'meltdown' });
  }
  return events;
}
