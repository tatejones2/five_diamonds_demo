import { describe, expect, it } from 'vitest';
import { assignSlots, makePools, poolPairings, type SlotRequest } from '../src/generate';
import { validateSchedule } from '../src/schedule';

const teams = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

describe('pools', () => {
  it('gives every team the promised number of games against different opponents, for 2 to 40 teams', () => {
    for (let n = 2; n <= 40; n++) {
      for (const games of [2, 3]) {
        const pools = makePools(teams(n), games);
        expect(pools.flat().sort()).toEqual(teams(n).sort());
        for (const pool of pools) {
          const pairs = poolPairings(pool, games);
          const label = `${n} teams, ${games} games, pool of ${pool.length}`;
          expect(new Set(pairs.map((p) => [p.home, p.away].sort().join())).size, label).toBe(pairs.length);
          const counts = pool.map((t) => pairs.filter((p) => p.home === t || p.away === t).length).sort();
          const target = Math.min(games, pool.length - 1);
          expect(counts[0], label).toBe(target);
          // Odd pool with an odd number of games: exactly one team plays one extra.
          const extra = (pool.length * target) % 2;
          expect(counts.filter((c) => c > target), label).toEqual(extra ? [target + 1] : []);
        }
      }
    }
  });

  it('plays a full round robin when asked for more games than there are opponents', () => {
    expect(poolPairings(teams(5), Infinity)).toHaveLength(10);
    expect(poolPairings(teams(6), Infinity)).toHaveLength(15);
  });
});

describe('assignSlots', () => {
  const day = (d: number) => ({ firstStart: new Date(Date.UTC(2027, 2, d, 12)), lastStart: new Date(Date.UTC(2027, 2, d, 23)) });
  const opts = { fieldIds: ['f1', 'f2'], fieldBufferMinutes: 15, minTeamRestMinutes: 60, busy: [{ fieldId: 'f1', startsAt: day(13).firstStart, durationMinutes: 90 }] };
  const asGames = (reqs: SlotRequest[], placed: ReturnType<typeof assignSlots>) =>
    reqs.filter((r) => placed.has(r.key)).map((r) => ({
      id: r.key, divisionId: 'd', stage: 'pool', status: 'scheduled' as const, durationMinutes: r.durationMinutes,
      homeTeamId: r.teamIds[0]!, awayTeamId: r.teamIds[1]!, fieldId: placed.get(r.key)!.fieldId, startsAt: placed.get(r.key)!.startsAt,
    }));

  it('never double-books a field or team, and respects turnaround, rest and games already there', () => {
    const reqs = makePools(teams(8), 2).flatMap((pool) =>
      poolPairings(pool, 2).map((p) => ({ key: `${p.home}-${p.away}`, durationMinutes: 90, teamIds: [p.home, p.away], after: [], windows: [day(13)] })));
    const placed = assignSlots(reqs, opts);
    expect(placed.size).toBe(8);
    const busy = { id: 'busy', divisionId: 'x', stage: 'pool', status: 'scheduled' as const, durationMinutes: 90, homeTeamId: 'a', awayTeamId: 'b', fieldId: 'f1', startsAt: day(13).firstStart };
    expect(validateSchedule([busy, ...asGames(reqs, placed)], opts)).toEqual([]);
  });

  it('waits for feeder games, spills to the next day, and leaves out what does not fit', () => {
    const game = (key: string, after: string[], windows = [day(13), day(14)]): SlotRequest => ({ key, durationMinutes: 90, teamIds: [], after, windows });
    const short = { firstStart: day(13).firstStart, lastStart: day(13).firstStart };
    const placed = assignSlots([game('semi', [], [short]), game('final', ['semi'], [short, day(14)]), game('late', [], [short]), game('after-late', ['late'])], opts);
    expect(placed.get('semi')).toEqual({ fieldId: 'f2', startsAt: day(13).firstStart });
    expect(placed.get('final')!.startsAt).toEqual(day(14).firstStart);
    expect(placed.has('late')).toBe(false);
    expect(placed.has('after-late')).toBe(false);
  });
});
