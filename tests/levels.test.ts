import { describe, expect, it } from 'vitest';
import { loadLevel, type Level, type LevelDef } from '../src/core/level';
import { LEVELS } from '../src/core/levels';
import { describe as name, parse, type Action } from '../src/core/parser';
import { apply, doorOpen, initialState, stars, type State } from '../src/core/sim';
import { solve } from '../src/core/solver';

const play = (level: Level, text: string, from: State = initialState(level)) =>
  parse(text).actions.reduce((s, a: Action) => apply(level, s, a).state, from);

const make = (map: string[], extra: Partial<LevelDef> = {}) =>
  loadLevel({ name: 'test', hint: '', solution: '', par: 0, map, ...extra });

describe('rules', () => {
  it('stops at walls and still counts the command', () => {
    const s = play(make(['####', '#E.#', '####']), 'forward 5');
    expect([s.x, s.commands]).toEqual([2, 1]);
  });

  it('carries a crate to the pad and wins', () => {
    expect(play(make(['E.C.P']), 'forward 1, pick up, forward 2, drop').status).toBe('won');
  });

  it('will not drop into a wall', () => {
    const s = play(make(['EC#']), 'pick up, turn around, drop');
    expect(s.carrying).toBe(true);
  });

  it('zaps a robot standing in an active beam', () => {
    const level = make(['#v#', 'E..', '###'], { lasers: [{ on: 1, period: 1 }] });
    expect(play(level, 'forward 1').status).toBe('zapped');
  });

  it('lets a waiting robot through a blinking beam', () => {
    const level = make(['#v##', 'E...', '####'], { lasers: [{ on: 2, period: 4 }] });
    expect(play(level, 'forward 1').status).toBe('zapped');
    expect(play(level, 'wait 1, forward 2').status).toBe('playing');
  });

  it('lets a crate block a beam', () => {
    const level = make(['#v.', '...', 'EC.', '...']);
    const s = initialState(level);
    expect(play(level, 'pick up', s).status).toBe('playing');
  });

  it('opens a door only while its plate is held', () => {
    const level = make(['EC.', 'd.D']);
    const closed = initialState(level);
    expect(doorOpen(level, closed, 'D')).toBe(false);
    const held = play(level, 'pick up, turn right, drop', closed);
    expect(doorOpen(level, held, 'D')).toBe(true);
  });

  it('awards one to three stars', () => {
    expect([stars(5, 5), stars(5, 8), stars(5, 9)]).toEqual([3, 2, 1]);
  });
});

describe('levels', () => {
  it('has ten', () => expect(LEVELS).toHaveLength(10));

  it.each(LEVELS.map((def) => [def.name, def] as const))('%s', (_, def) => {
    const level = loadLevel(def);
    const end = play(level, def.solution);
    expect(end.status).toBe('won');
    expect(end.commands).toBe(def.par);
    expect(solve(level)?.map(name)).toHaveLength(def.par);
  });
});
