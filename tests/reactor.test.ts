import { describe, expect, test } from 'vitest';
import { RULES, newRound, step, type Input, type State } from '../src/reactor/sim';

const DT = 1 / 120;
const none: Input = { x: 0, z: 0, dash: false, use: false };

function run(s: State, seconds: number, input: Partial<Input> = {}) {
  const events = [];
  for (let t = 0; t < seconds - 1e-9; t += DT) events.push(...step(s, { ...none, ...input }, DT));
  return events;
}

/** A round with the hunter parked out of the way. */
function calm() {
  const s = newRound(1);
  s.hunter.mode = 'stun';
  s.hunter.timer = 999;
  s.hunter.x = -10;
  s.hunter.z = -6;
  return s;
}

/** A hunter mid-lunge, about to reach the player. */
function lunging(offset = 0) {
  const s = calm();
  Object.assign(s.hunter, { mode: 'lunge', timer: RULES.lungeTime, x: s.player.x - 2, z: s.player.z + offset, dir: { x: 1, z: 0 }, closest: 99, missed: false });
  return s;
}

describe('reactor rules', () => {
  test('the player moves on the very first step', () => {
    const s = calm();
    const x = s.player.x;
    step(s, { ...none, x: 1 }, DT);
    expect(s.player.x).toBeGreaterThan(x);
  });

  test('dash covers ground and has a cooldown', () => {
    const s = calm();
    s.player.x = -3;
    const events = run(s, RULES.dashTime, { x: 1, dash: true });
    expect(s.player.x).toBeGreaterThan(0);
    expect(events.filter((e) => e.type === 'dash')).toHaveLength(1);
  });

  test('grab a core, carry it home, it counts', () => {
    const s = calm();
    s.cores[0] = { id: 99, x: 0, z: 3.5, vx: 0, vz: 0 };
    run(s, DT, { use: true });
    expect(s.player.carrying).toBe(true);
    run(s, 1, { z: -1 });
    expect(s.delivered).toBe(1);
    expect(s.player.carrying).toBe(false);
  });

  test('a thrown core flies into the reactor', () => {
    const s = calm();
    s.player.carrying = true;
    s.player.z = 5;
    run(s, DT, { use: true });
    run(s, 1);
    expect(s.delivered).toBe(1);
  });

  test('there are always three cores in play', () => {
    const s = calm();
    s.cores = [];
    run(s, DT);
    expect(s.cores).toHaveLength(RULES.coresOnFloor);
  });

  test('the first hit costs a core and the second ends the round', () => {
    const s = lunging();
    s.delivered = 3;
    const first = run(s, RULES.lungeTime);
    expect(first).toContainEqual({ type: 'hit', lostCore: true });
    expect(s.delivered).toBe(2);
    expect(s.result).toBe('playing');
    s.player.safe = 0;
    Object.assign(s.hunter, { mode: 'lunge', timer: RULES.lungeTime, x: s.player.x - 1.5, z: s.player.z, dir: { x: 1, z: 0 } });
    run(s, RULES.lungeTime);
    expect(s.result).toBe('caught');
  });

  test('a near miss gives the dash back', () => {
    const s = lunging(1.4);
    s.player.cooldown = 1;
    const events = run(s, RULES.lungeTime);
    expect(events.filter((e) => e.type === 'nearMiss')).toHaveLength(1);
    expect(s.player.cooldown).toBe(0);
    expect(s.hits).toBe(0);
  });

  test('standing still gets you hit within five seconds', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const events = run(newRound(seed), 5);
      expect(events.some((e) => e.type === 'hit')).toBe(true);
    }
  });

  test('the reactor blows at zero, and the last core wins', () => {
    const late = calm();
    run(late, RULES.time + 0.1);
    expect(late.result).toBe('meltdown');
    const s = calm();
    s.delivered = RULES.goal - 1;
    s.player.carrying = true;
    run(s, 1, { z: -1 });
    expect(s.result).toBe('win');
  });
});
