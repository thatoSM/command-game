/** Turns a spoken or typed phrase into robot actions. Pure, so it is easy to test. */
export type Action =
  | { type: 'forward' | 'back' | 'wait'; n: number }
  | { type: 'left' | 'right' | 'around' | 'pickup' | 'drop' };

/** Something the robot does when a command is vague. It costs no moves. */
export type Gag = 'spin' | 'shrug' | 'nudge' | 'wiggle' | 'dance' | 'nod';

export interface Quip {
  gag: Gag;
  line: string;
}

export type Meta = 'restart' | 'next' | 'menu' | 'help';

export interface Parsed {
  heard: string;
  actions: Action[];
  quips: Quip[];
  meta?: Meta;
}

export const MAX_REPEAT = 9;

const NUMBERS: Record<string, number> = {
  zero: 0, one: 1, won: 1, a: 1, an: 1, once: 1, two: 2, to: 2, too: 2, twice: 2,
  three: 3, tree: 3, thrice: 3, four: 4, for: 4, fore: 4, five: 5, six: 6, seven: 7,
  eight: 8, ate: 8, nine: 9, ten: 10,
};

/** Common mishearings and synonyms, rewritten to canonical words before parsing. */
const REWRITES: [RegExp, string][] = [
  [/\b(pick|picked|peck|pig|pic)\s?(it |that |the (crate|box) )?up\b/g, 'pickup'],
  [/\b(grab|take|lift|collect)( (it|that|the (crate|box)))?\b/g, 'pickup'],
  [/\b(put|set|place|lay)( (it|that|the (crate|box)))? down\b/g, 'drop'],
  [/\b(drop|release)( (it|that|the (crate|box)))?\b/g, 'drop'],
  [/\b(drops|dropped|drop it)\b/g, 'drop'],
  [/\b(turn|u turn|you turn) (a ?round|back)\b/g, 'around'],
  [/\bu[- ]?turn\b/g, 'around'],
  [/\b(for ward|for word|forwards|foreward|foward|ford|four word|ahead|onward|onwards|advance)\b/g, 'forward'],
  [/\b(backwards|backward|back up|reverse|bak)\b/g, 'back'],
  [/\bwrite\b/g, 'right'],
  [/\brotate\b/g, 'turn'],
  [/\b(weight|wade|weigh|pause|hold on|stay)\b/g, 'wait'],
  [/\b(start again|start over|try again|reset|retry|restart level|restart)\b/g, 'restart'],
  [/\b(next level|next)\b/g, 'next'],
  [/\b(level select|levels|menu)\b/g, 'menu'],
  [/\b(what can (i|you) say|help me|help)\b/g, 'help'],
];

/** Words that carry no meaning here and can be skipped silently. */
const FILLER = new Set([
  'and', 'then', 'please', 'robot', 'now', 'the', 'um', 'uh', 'er', 'okay', 'ok', 'hey', 'step',
  'steps', 'space', 'spaces', 'square', 'squares', 'tile', 'tiles', 'time', 'times', 'move',
  'go', 'walk', 'roll', 'drive', 'turn', 'by', 'can', 'you', 'could', 'just', 'your', 'side', 'it',
]);

const q = (gag: Gag, line: string): Quip => ({ gag, line });

const VAGUE: Record<string, Quip> = {
  go: q('nudge', 'Going! I have gone one millimetre. You did not say how far.'),
  move: q('nudge', 'I moved. Internally. Say "forward 2" if you want witnesses.'),
  walk: q('nudge', 'Walking is a strong word for what I do. Which way, how far?'),
  turn: q('spin', 'Turned. All the way. You did not say which way, so: both.'),
  wiggle: q('wiggle', 'Wiggling as instructed. This is my finest work.'),
  dance: q('dance', 'Finally, a command I was born for.'),
  jump: q('shrug', 'Jump? With these wheels?'),
  stop: q('nod', 'Stopped. I was already stopped. I am very good at it.'),
  it: q('shrug', 'Doing "it". Search for "it": zero results.'),
  there: q('shrug', 'Where is "there"? I have only ever been here.'),
  thing: q('shrug', 'Which thing? There are so many things.'),
  faster: q('wiggle', 'This is faster. You are welcome.'),
  hello: q('nod', 'Hello, human. My arms are open. Literally, they do not close much.'),
  hi: q('nod', 'Hi! Beep. That was for your benefit.'),
  thanks: q('nod', 'You are welcome. I have saved this moment forever.'),
  left: q('spin', ''),
};

const UNKNOWN: Quip[] = [
  q('shrug', 'I heard "%s". I do not have a "%s" module.'),
  q('spin', '"%s"? I will interpret that as interpretive spinning.'),
  q('shrug', 'You said "%s". I said "beep". We are at an impasse.'),
  q('wiggle', 'Executing "%s"… this is probably not what you meant.'),
];

export function normalise(text: string): string {
  let s = ` ${text.toLowerCase()} `
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // Whisper noise tags like [BLANK_AUDIO]
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ');
  for (const [pattern, to] of REWRITES) s = s.replace(pattern, to);
  return s.trim();
}

function numberAt(word: string | undefined): number | undefined {
  if (word === undefined) return undefined;
  if (/^\d+$/.test(word)) return Number(word);
  return Object.prototype.hasOwnProperty.call(NUMBERS, word) ? NUMBERS[word] : undefined;
}

export function parse(text: string): Parsed {
  const heard = text.trim();
  const words = normalise(text).split(' ').filter(Boolean);
  const result: Parsed = { heard, actions: [], quips: [] };
  const unknown: string[] = [];
  let i = 0;
  /** True once the latest verb (move, turn...) has been satisfied by a direction. */
  let pending: string | null = null;

  /** Reads an optional count after the current word ("forward 3", "wait two turns"). */
  const count = (): number => {
    let j = i + 1;
    if (words[j] === 'by') j++;
    const n = numberAt(words[j]);
    if (n === undefined) return 1;
    i = j;
    return Math.min(Math.max(n, 1), MAX_REPEAT);
  };
  const flush = () => {
    if (pending) result.quips.push(VAGUE[pending]);
    pending = null;
  };

  for (; i < words.length; i++) {
    const w = words[i];
    if (w === 'forward' || w === 'back' || w === 'wait') {
      pending = null;
      result.actions.push({ type: w, n: count() });
    } else if (w === 'left' || w === 'right') {
      pending = null;
      const times = count() % 4;
      for (let k = 0; k < times; k++) result.actions.push({ type: w });
    } else if (w === 'around' || w === 'pickup' || w === 'drop') {
      pending = null;
      result.actions.push({ type: w });
    } else if (w === 'restart' || w === 'next' || w === 'menu' || w === 'help') {
      pending = null;
      result.meta = w;
    } else if (w === 'go' || w === 'move' || w === 'walk' || w === 'turn') {
      // "move 3" means forward 3; a bare "move" is vague.
      const n = numberAt(words[i + 1]);
      if (w !== 'turn' && n !== undefined && words[i + 1] !== 'to' && words[i + 1] !== 'a') {
        result.actions.push({ type: 'forward', n: count() });
        pending = null;
      } else {
        flush();
        pending = w;
      }
    } else if (FILLER.has(w) && !(w === 'it' && words.length === 2)) {
      continue;
    } else if (w in VAGUE) {
      result.quips.push(VAGUE[w]);
      pending = null;
    } else if (numberAt(w) === undefined) {
      unknown.push(w);
    } else if (result.actions.length === 0 && words.length === 1) {
      result.quips.push(q('shrug', `${numberAt(w)}. A lovely number. ${numberAt(w)} of what?`));
    }
  }
  flush();

  if (!result.actions.length && !result.quips.length && !result.meta) {
    if (unknown.length) {
      const word = unknown.slice(0, 3).join(' ');
      const pick = UNKNOWN[word.length % UNKNOWN.length];
      result.quips.push(q(pick.gag, pick.line.replaceAll('%s', word)));
    } else {
      result.quips.push(q('shrug', 'I heard the sound of no instructions. Very peaceful.'));
    }
  }
  return result;
}

export function describe(a: Action): string {
  switch (a.type) {
    case 'forward':
    case 'back':
    case 'wait':
      return `${a.type} ${a.n}`;
    case 'left':
    case 'right':
      return `turn ${a.type}`;
    case 'around':
      return 'turn around';
    case 'pickup':
      return 'pick up';
    case 'drop':
      return 'drop';
  }
}
