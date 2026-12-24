/** Level format and loading. See LEVELS in levels.ts for the legend in use. */
export interface LevelDef {
  name: string;
  hint: string;
  /**
   * '#' wall, '.' floor, ' ' void, 'N' 'E' 'S' 'W' robot (facing), 'C' crate, 'P' pad,
   * 'D' / 'F' doors, 'd' / 'f' their pressure plates, '>' '<' '^' 'v' laser emitters.
   */
  map: string[];
  /** Laser timing by emitter in reading order: on for `on` ticks out of every `period`. */
  lasers?: { on: number; period: number; phase?: number }[];
  /** Real-time limit in seconds, counted from the first command. */
  timeLimit?: number;
  /** A known winning command string. Tests replay it. */
  solution: string;
  /** Fewest commands possible. Tests check this against a solver. */
  par: number;
}

export const DIRS = [
  { x: 0, y: -1 }, // north
  { x: 1, y: 0 }, // east
  { x: 0, y: 1 }, // south
  { x: -1, y: 0 }, // west
] as const;

export interface Pos {
  x: number;
  y: number;
}

export interface Door extends Pos {
  id: 'D' | 'F';
}

export interface Laser extends Pos {
  dir: number;
  on: number;
  period: number;
  phase: number;
}

export interface Level {
  def: LevelDef;
  width: number;
  height: number;
  /** Row-major, true where the cell is a wall, an emitter or void. */
  solid: boolean[];
  voids: boolean[];
  pads: Pos[];
  crates: Pos[];
  doors: Door[];
  plates: Door[];
  lasers: Laser[];
  start: Pos;
  dir: number;
}

export function loadLevel(def: LevelDef): Level {
  const height = def.map.length;
  const width = Math.max(...def.map.map((r) => r.length));
  const level: Level = {
    def, width, height,
    solid: new Array(width * height).fill(false),
    voids: new Array(width * height).fill(false),
    pads: [], crates: [], doors: [], plates: [], lasers: [],
    start: { x: -1, y: -1 }, dir: 0,
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = def.map[y][x] ?? ' ';
      const i = y * width + x;
      const facing = 'NESW'.indexOf(c);
      const laser = '^>v<'.indexOf(c);
      if (c === '#') level.solid[i] = true;
      else if (c === ' ') level.solid[i] = level.voids[i] = true;
      else if (facing >= 0) {
        level.start = { x, y };
        level.dir = facing;
      } else if (laser >= 0) {
        const t = def.lasers?.[level.lasers.length] ?? { on: 1, period: 1 };
        level.solid[i] = true;
        level.lasers.push({ x, y, dir: laser, on: t.on, period: t.period, phase: t.phase ?? 0 });
      } else if (c === 'C') level.crates.push({ x, y });
      else if (c === 'P') level.pads.push({ x, y });
      else if (c === 'D' || c === 'F') level.doors.push({ x, y, id: c });
      else if (c === 'd' || c === 'f') level.plates.push({ x, y, id: c.toUpperCase() as 'D' | 'F' });
      else if (c !== '.') throw new Error(`Unknown map character "${c}" in ${def.name}`);
    }
  }
  if (level.start.x < 0) throw new Error(`No robot in ${def.name}`);
  return level;
}
