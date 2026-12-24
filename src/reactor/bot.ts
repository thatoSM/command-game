/**
 * A pretend player for tuning. It sees the hunter late, dodges only some of the time and does not
 * steer perfectly. It is a stand-in for a person, not a measurement of one.
 */
import { RULES, dist, newRound, random, steer, step, unit, type Input, type State, type Vec } from './sim';

export interface Skill {
  /** Seconds between something happening and the bot acting on it. */
  reaction: number;
  /** Chance of even trying to dodge a given lunge. */
  dodge: number;
  /** Seconds between rethinking where to go. */
  think: number;
  /** How badly it mistimes a dodge, in seconds. */
  slop: number;
}

export const AVERAGE: Skill = { reaction: 0.27, dodge: 0.65, think: 0.15, slop: 0.14 };

const DT = 1 / 120;

export function playRound(seed: number, skill: Skill) {
  const s = newRound(seed);
  const rng = { seed: seed * 7919 + 13 };
  const seen: State['hunter'][] = [];
  const lag = Math.round(skill.reaction / DT);
  let move: Vec = { x: 0, z: 0 };
  let nextThink = 0;
  let useWait = 0;
  let dodging: boolean | null = null;
  let firstDanger = 0;
  let dodgeAt = 0;

  while (s.result === 'playing') {
    seen.push({ ...s.hunter, dir: { ...s.hunter.dir } });
    const h = seen.length > lag ? seen.shift()! : seen[0];
    const p = s.player;
    const input: Input = { x: 0, z: 0, dash: false, use: false };

    if (s.t >= nextThink) {
      nextThink = s.t + skill.think * (0.5 + random(rng));
      let target: Vec = { x: 0, z: 0 };
      if (!p.carrying) {
        let best = Infinity;
        for (const c of s.cores) {
          const cost = dist(p, c) + Math.max(0, 7 - dist(h, c));
          if (cost < best) [best, target] = [cost, c];
        }
      }
      move = steer(p, target, RULES.playerR);
      const near = dist(p, h);
      if (near < 3.5 && h.mode === 'chase') {
        // Lean away from the hunter, more the closer it is.
        const away = unit(p.x - h.x, p.z - h.z);
        const k = (3.5 - near) / 1.75;
        move = unit(move.x + away.x * k, move.z + away.z * k);
      }
      const wobble = (random(rng) - 0.5) * 0.5;
      move = unit(move.x - move.z * wobble, move.z + move.x * wobble);
    }
    input.x = move.x;
    input.z = move.z;

    const threat = (h.mode === 'windup' || h.mode === 'lunge') && dist(p, h) < 4.5;
    if (!threat) dodging = null;
    else {
      if (dodging === null) {
        dodging = random(rng) < skill.dodge;
        // The best moment is just after the hunter stops aiming.
        dodgeAt = 0.12 + (random(rng) - 0.5) * 2 * skill.slop;
      }
      // A person reads the windup's rhythm, so it estimates how long is really left.
      const left = h.mode === 'lunge' ? 0 : h.timer - skill.reaction;
      if (dodging && left <= dodgeAt) {
        dodging = false;
        const side = (p.x - h.x) * -h.dir.z + (p.z - h.z) * h.dir.x >= 0 ? 1 : -1;
        let d = { x: -h.dir.z * side, z: h.dir.x * side };
        // Don't dodge into a wall.
        if (Math.abs(p.x + d.x * 2.5) > RULES.halfW || Math.abs(p.z + d.z * 2.5) > RULES.halfD) d = { x: -d.x, z: -d.z };
        move = d;
        nextThink = s.t + 0.3;
        input.x = d.x;
        input.z = d.z;
        input.dash = true;
      }
    }

    const reachable = !p.carrying && s.cores.some((c) => dist(c, p) <= RULES.grabRange);
    useWait = reachable ? useWait + DT : 0;
    if (useWait > 0.1) input.use = true;
    // Sometimes throw from range when the hunter is close.
    const home = Math.hypot(p.x, p.z);
    if (p.carrying && home < 6 && dist(p, h) < 4 && (p.face.x * -p.x + p.face.z * -p.z) / home > 0.9) input.use = true;

    for (const e of step(s, input, DT)) {
      if (!firstDanger && (e.type === 'windup' || e.type === 'hit')) firstDanger = s.t;
    }
  }
  return { result: s.result, delivered: s.delivered, time: s.t, firstDanger };
}

export function tournament(rounds: number, skill: Skill) {
  const out = { rounds, win: 0, caught: 0, meltdown: 0, seconds: 0, delivered: 0, latestDanger: 0 };
  for (let i = 0; i < rounds; i++) {
    const r = playRound(1000 + i * 37, skill);
    out[r.result as 'win' | 'caught' | 'meltdown']++;
    out.seconds += r.time / rounds;
    out.delivered += r.delivered / rounds;
    out.latestDanger = Math.max(out.latestDanger, r.firstDanger);
  }
  return out;
}
