/** Breadth-first search for the fewest commands. Used by tests to prove levels are solvable. */
import type { Level } from './level';
import type { Action } from './parser';
import { apply, initialState, type State } from './sim';

const ACTIONS: Action[] = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].flatMap((n): Action[] => [
    { type: 'forward', n },
    { type: 'back', n },
  ]),
  ...[1, 2, 3].map((n): Action => ({ type: 'wait', n })),
  { type: 'left' },
  { type: 'right' },
  { type: 'around' },
  { type: 'pickup' },
  { type: 'drop' },
];

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export function solve(level: Level, limit = 60): Action[] | null {
  const cycle = level.lasers.reduce((m, l) => (m * l.period) / gcd(m, l.period), 1);
  const key = (s: State) =>
    `${s.x},${s.y},${((s.dir % 4) + 4) % 4},${s.tick % cycle},` +
    s.crates.map((c) => `${c.x}.${c.y}`).sort().join(';');
  let frontier: { state: State; path: Action[] }[] = [{ state: initialState(level), path: [] }];
  const seen = new Set([key(frontier[0].state)]);
  for (let depth = 0; depth < limit && frontier.length; depth++) {
    const next: typeof frontier = [];
    for (const node of frontier) {
      for (const action of ACTIONS) {
        const { state } = apply(level, node.state, action);
        if (state.status === 'zapped') continue;
        const path = [...node.path, action];
        if (state.status === 'won') return path;
        const k = key(state);
        if (seen.has(k)) continue;
        seen.add(k);
        next.push({ state, path });
      }
    }
    frontier = next;
  }
  return null;
}
