import { describe, expect, it } from 'vitest';
import { buildDoubleElimination, buildSingleElimination, downstreamOf, nextPowerOfTwo, seedOrder, validateBracketGraph, withConsolation } from '../src/bracket';

describe('seedOrder', () => {
  it('produces standard order', () => {
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});

describe('buildSingleElimination', () => {
  it('builds a 4-team bracket', () => {
    const p = buildSingleElimination({ size: 4, entrants: 4 });
    expect(p.rounds.map((r) => r.name)).toEqual(['Semifinals', 'Championship']);
    expect(p.matchups).toHaveLength(3);
    expect(p.edges).toEqual([
      { from: 'R1M1', to: 'R2M1', toSlot: 'top' },
      { from: 'R1M2', to: 'R2M1', toSlot: 'bottom' },
    ]);
    expect(p.matchups[0]!.slots.map((s) => s.seed)).toEqual([1, 4]);
  });
  it('gives byes to top seeds when entrants < size', () => {
    const p = buildSingleElimination({ size: 8, entrants: 6 });
    const byes = p.matchups.filter((m) => m.round === 1 && m.slots.some((s) => s.isBye));
    expect(byes).toHaveLength(2);
    const byeOpponents = byes.map((m) => m.slots.find((s) => !s.isBye)!.seed).sort();
    expect(byeOpponents).toEqual([1, 2]);
    expect(p.rounds.map((r) => r.name)).toEqual(['Quarterfinals', 'Semifinals', 'Championship']);
  });
  it('rejects double-bye configurations and bad sizes', () => {
    expect(() => buildSingleElimination({ size: 8, entrants: 4 })).toThrow(/smaller size/);
    expect(() => buildSingleElimination({ size: 6, entrants: 6 })).toThrow(/power of two/);
    expect(() => buildSingleElimination({ size: 4, entrants: 1 })).toThrow();
  });
  it('produces a valid acyclic graph for every supported size', () => {
    for (const size of [2, 4, 8, 16, 32, 64]) {
      const p = buildSingleElimination({ size, entrants: size });
      const problems = validateBracketGraph(
        p.matchups.map((m) => ({ id: m.key, round: m.round })),
        p.edges.map((e) => ({ fromMatchupId: e.from, toMatchupId: e.to, toSlot: e.toSlot })),
      );
      expect(problems).toEqual([]);
      expect(p.matchups).toHaveLength(size - 1);
    }
  });
});

describe('buildDoubleElimination', () => {
  const graph = (entrants: number) => {
    const p = buildDoubleElimination({ size: nextPowerOfTwo(entrants), entrants });
    const problems = validateBracketGraph(
      p.matchups.map((m) => ({ id: m.key, round: m.round })),
      p.edges.map((e) => ({ fromMatchupId: e.from, toMatchupId: e.to, toSlot: e.toSlot, outcome: e.outcome })),
    );
    return { p, problems };
  };

  it('is a sound graph where every team is out after exactly two losses, for 3 to 64 teams', () => {
    for (let n = 3; n <= 64; n++) {
      const { p, problems } = graph(n);
      expect(problems, `${n} teams`).toEqual([]);
      const byes = p.matchups.filter((m) => m.slots.some((s) => s.isBye));
      // 2n - 2 games, plus the second championship game if it is needed.
      expect(p.matchups.length - byes.length, `${n} teams`).toBe(2 * n - 1);

      // Play it out with mixed results and count losses.
      const slots = new Map<string, number | null>(p.matchups.flatMap((m) => m.slots.map((s) => [`${m.key}:${s.position}`, s.isBye ? null : s.seed] as const)));
      const losses = new Map<number, number>();
      for (const m of p.matchups.filter((x) => x.key !== 'GF2')) {
        const teams = [slots.get(`${m.key}:top`) ?? null, slots.get(`${m.key}:bottom`) ?? null];
        const bye = m.slots.some((s) => s.isBye);
        if (!bye) expect(teams, `${n} teams ${m.key}`).not.toContain(null);
        const w = bye ? (teams[0] === null ? 1 : 0) : (m.position * 7 + m.round + n) % 2;
        if (!bye && m.key !== 'GF') losses.set(teams[1 - w]!, (losses.get(teams[1 - w]!) ?? 0) + 1);
        for (const e of p.edges.filter((x) => x.from === m.key)) slots.set(`${e.to}:${e.toSlot}`, teams[e.outcome === 'loser' ? 1 - w : w]!);
      }
      const finalists = [slots.get('GF:top')!, slots.get('GF:bottom')!];
      expect(finalists.map((t) => losses.get(t) ?? 0)).toEqual([0, 1]);
      for (let t = 1; t <= n; t++) if (!finalists.includes(t)) expect(losses.get(t), `${n} teams, seed ${t}`).toBe(2);
    }
  });

  it('names rounds in playing order and drops losers to the far side of the draw', () => {
    const { p } = graph(8);
    expect(p.rounds.map((r) => r.name)).toEqual([
      'Winners Round 1', 'Winners Round 2', 'Losers Round 1', 'Losers Round 2', 'Losers Round 3', 'Winners Final', 'Losers Final', 'Championship', 'Championship Game 2 (if needed)',
    ]);
    expect(p.edges).toContainEqual({ from: 'R2M1', outcome: 'loser', to: 'L2M2', toSlot: 'bottom' });
    expect(() => buildDoubleElimination({ size: 2, entrants: 2 })).toThrow(/at least 3/);
  });
});

describe('withConsolation', () => {
  it('sends the four first-round losers of an 8-team bracket to two consolation games', () => {
    const p = withConsolation(buildSingleElimination({ size: 8, entrants: 8 }));
    expect(p.matchups.filter((m) => m.key.startsWith('C')).map((m) => m.key)).toEqual(['C1', 'C2']);
    expect(p.edges.filter((e) => e.outcome === 'loser').map((e) => [e.from, e.to])).toEqual([['R1M1', 'C1'], ['R1M2', 'C1'], ['R1M3', 'C2'], ['R1M4', 'C2']]);
  });

  it('gives every team at least two games, for 4 to 64 teams', () => {
    for (let n = 4; n <= 64; n++) {
      const p = withConsolation(buildSingleElimination({ size: nextPowerOfTwo(n), entrants: n }));
      expect(validateBracketGraph(
        p.matchups.map((m) => ({ id: m.key, round: m.round })),
        p.edges.map((e) => ({ fromMatchupId: e.from, toMatchupId: e.to, toSlot: e.toSlot, outcome: e.outcome })),
      ), `${n} teams`).toEqual([]);
      // Favorites always win, underdogs always win, and a mix.
      for (const pick of [() => 0, () => 1, (i: number) => (i * 7 + n) % 2]) {
        const slots = new Map<string, number | null>(p.matchups.flatMap((m) => m.slots.map((s) => [`${m.key}:${s.position}`, s.isBye ? null : s.seed] as const)));
        const played = new Map<number, number>();
        p.matchups.forEach((m, i) => {
          const teams = [slots.get(`${m.key}:top`) ?? null, slots.get(`${m.key}:bottom`) ?? null];
          const bye = m.slots.some((s) => s.isBye);
          if (!bye) {
            expect(teams, `${n} teams ${m.key}`).not.toContain(null);
            expect(teams[0], `${n} teams ${m.key}`).not.toBe(teams[1]);
            for (const t of teams) played.set(t!, (played.get(t!) ?? 0) + 1);
          }
          const w = bye ? (teams[0] === null ? 1 : 0) : pick(i);
          for (const e of p.edges.filter((x) => x.from === m.key)) slots.set(`${e.to}:${e.toSlot}`, teams[e.outcome === 'loser' ? 1 - w : w]!);
        });
        for (let t = 1; t <= n; t++) expect(played.get(t), `${n} teams, seed ${t}`).toBeGreaterThanOrEqual(2);
      }
    }
  });
});

describe('validateBracketGraph', () => {
  const m = [{ id: 'a', round: 1 }, { id: 'b', round: 1 }, { id: 'c', round: 2 }];
  it('detects duplicate destinations, backward edges and multiple outgoing', () => {
    const problems = validateBracketGraph(m, [
      { fromMatchupId: 'a', toMatchupId: 'c', toSlot: 'top' },
      { fromMatchupId: 'b', toMatchupId: 'c', toSlot: 'top' },
      { fromMatchupId: 'c', toMatchupId: 'a', toSlot: 'top' },
      { fromMatchupId: 'a', toMatchupId: 'c', toSlot: 'bottom' },
    ]).map((p) => p.code);
    expect(problems).toContain('DUPLICATE_DESTINATION');
    expect(problems).toContain('BACKWARD_EDGE');
    expect(problems).toContain('MULTIPLE_OUTGOING');
    expect(problems).toContain('CYCLE');
  });
});

describe('downstreamOf', () => {
  it('walks to the final', () => {
    const p = buildSingleElimination({ size: 8, entrants: 8 });
    const edges = p.edges.map((e) => ({ fromMatchupId: e.from, toMatchupId: e.to, toSlot: e.toSlot }));
    expect(downstreamOf('R1M3', edges)).toEqual([
      { matchupId: 'R2M2', viaSlot: 'top' },
      { matchupId: 'R3M1', viaSlot: 'bottom' },
    ]);
    expect(downstreamOf('R3M1', edges)).toEqual([]);
  });
});
