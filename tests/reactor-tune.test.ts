import { expect, test } from 'vitest';
import { AVERAGE, tournament } from '../src/reactor/bot';

test('an average bot wins about one round in three', () => {
  const skills = {
    beginner: { reaction: 0.35, dodge: 0.4, think: 0.25, slop: 0.25 },
    average: AVERAGE,
    strong: { reaction: 0.2, dodge: 0.9, think: 0.08, slop: 0.05 },
  };
  for (const [name, skill] of Object.entries(skills)) {
    const r = tournament(600, skill);
    console.log(
      `${name}: wins ${((100 * r.win) / r.rounds).toFixed(1)}%, caught ${((100 * r.caught) / r.rounds).toFixed(1)}%, ` +
        `meltdown ${((100 * r.meltdown) / r.rounds).toFixed(1)}%, ${r.seconds.toFixed(0)} s a round, ` +
        `${r.delivered.toFixed(1)} cores, first danger by ${r.latestDanger.toFixed(1)} s`,
    );
    if (name === 'average') {
      expect(r.win / r.rounds).toBeGreaterThan(0.28);
      expect(r.win / r.rounds).toBeLessThan(0.39);
    }
    expect(r.latestDanger).toBeLessThan(5);
  }
}, 60_000);
