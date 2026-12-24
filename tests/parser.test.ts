import { describe, expect, it } from 'vitest';
import { describe as name, parse } from '../src/core/parser';

const run = (text: string) => parse(text).actions.map(name).join(', ');

describe('parser', () => {
  it.each([
    ['forward 3', 'forward 3'],
    ['Forward, three.', 'forward 3'],
    ['move forward two steps', 'forward 2'],
    ['go forward to', 'forward 2'],
    ['for ward for', 'forward 4'],
    ['forward', 'forward 1'],
    ['move 3', 'forward 3'],
    ['go back 2', 'back 2'],
    ['backwards', 'back 1'],
    ['turn left', 'turn left'],
    ['Turn write.', 'turn right'],
    ['turn around', 'turn around'],
    ['pick up', 'pick up'],
    ['Pick it up.', 'pick up'],
    ['pickup the crate', 'pick up'],
    ['drop', 'drop'],
    ['put it down', 'drop'],
    ['drop the box', 'drop'],
    ['wait', 'wait 1'],
    ['wait two turns', 'wait 2'],
    ['forward3 turnleft', 'forward 3'],
    ['turn left twice', 'turn left, turn left'],
    ['forward 2, turn left and then pick up', 'forward 2, turn left, pick up'],
    ['forward 99', 'forward 9'],
  ])('%s', (input, expected) => expect(run(input)).toBe(expected));

  it('keeps what it heard', () => expect(parse('  Forward 3. ').heard).toBe('Forward 3.'));

  it.each(['go', 'move', 'turn', 'do the thing', 'banana', '[BLANK_AUDIO]', '5', 'go there'])(
    'answers the vague command "%s" with a joke and no action',
    (input) => {
      const p = parse(input);
      expect(p.actions).toEqual([]);
      expect(p.quips.length).toBeGreaterThan(0);
      expect(p.quips[0].line).not.toBe('');
    },
  );

  it.each([
    ['restart', 'restart'],
    ['try again', 'restart'],
    ['next level', 'next'],
    ['help', 'help'],
  ])('recognises the game command %s', (input, meta) => expect(parse(input).meta).toBe(meta));
});
