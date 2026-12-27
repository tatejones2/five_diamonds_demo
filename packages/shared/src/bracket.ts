// Bracket structure and graph rules (spec §10): single and double elimination.

export const SUPPORTED_BRACKET_FORMATS = ['single_elimination', 'double_elimination'] as const;
export type BracketFormat = (typeof SUPPORTED_BRACKET_FORMATS)[number];

export const UNSUPPORTED_BRACKET_FORMATS = [
  'consolation',
  'multi_game_guarantee',
] as const;

export type SlotPosition = 'top' | 'bottom';

export interface BracketSlotPlan {
  position: SlotPosition;
  /** Seed number feeding this slot in round 1; null for later rounds. */
  seed: number | null;
  isBye: boolean;
}

export interface BracketMatchupPlan {
  /** "R1M1"; double elimination adds "L1M1" (losers side), "C1" (consolation), "GF" and "GF2" (championship). */
  key: string;
  round: number; // 1-based
  position: number; // 1-based within round, top to bottom
  slots: [BracketSlotPlan, BracketSlotPlan];
}

export type BracketOutcome = 'winner' | 'loser';

export interface BracketEdgePlan {
  from: string;
  /** Which team of `from` moves along this edge; winner when omitted. */
  outcome?: BracketOutcome;
  to: string;
  toSlot: SlotPosition;
}

export interface BracketPlan {
  size: number;
  entrants: number;
  rounds: { round: number; name: string }[];
  matchups: BracketMatchupPlan[];
  edges: BracketEdgePlan[];
}

export const isPowerOfTwo = (n: number) => Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
export const nextPowerOfTwo = (n: number) => {
  let p = 2;
  while (p < n) p *= 2;
  return p;
};

/** Standard bracket seed order so 1 and 2 can only meet in the final: 8 → [1,8,4,5,2,7,3,6]. */
export function seedOrder(size: number): number[] {
  if (!isPowerOfTwo(size)) throw new Error('Bracket size must be a power of two.');
  let order = [1, 2];
  while (order.length < size) {
    const n = order.length * 2 + 1;
    order = order.flatMap((s) => [s, n - s]);
  }
  return order;
}

export function roundName(round: number, totalRounds: number): string {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return 'Championship';
  if (fromEnd === 1) return 'Semifinals';
  if (fromEnd === 2) return 'Quarterfinals';
  return `Round of ${2 ** (fromEnd + 1)}`;
}

export const MAX_BRACKET_SIZE = 64;

/**
 * Build a single-elimination plan. `entrants` teams occupy seeds 1..entrants; remaining seeds
 * are byes, which land against the top seeds. Requires entrants > size/2 so no matchup has two byes.
 */
export function buildSingleElimination({ size, entrants }: { size: number; entrants: number }): BracketPlan {
  if (!isPowerOfTwo(size) || size > MAX_BRACKET_SIZE) {
    throw new Error(`Bracket size must be a power of two between 2 and ${MAX_BRACKET_SIZE}.`);
  }
  if (!Number.isInteger(entrants) || entrants < 2 || entrants > size) {
    throw new Error('Number of teams must be between 2 and the bracket size.');
  }
  if (entrants <= size / 2) {
    throw new Error(`${entrants} teams fit a bracket of ${size / 2}; choose the smaller size to avoid double byes.`);
  }
  const totalRounds = Math.log2(size);
  const order = seedOrder(size);
  const matchups: BracketMatchupPlan[] = [];
  const edges: BracketEdgePlan[] = [];

  for (let r = 1; r <= totalRounds; r++) {
    const count = size / 2 ** r;
    for (let p = 1; p <= count; p++) {
      const key = `R${r}M${p}`;
      let slots: [BracketSlotPlan, BracketSlotPlan];
      if (r === 1) {
        const top = order[(p - 1) * 2]!;
        const bottom = order[(p - 1) * 2 + 1]!;
        slots = [
          { position: 'top', seed: top, isBye: top > entrants },
          { position: 'bottom', seed: bottom, isBye: bottom > entrants },
        ];
      } else {
        slots = [
          { position: 'top', seed: null, isBye: false },
          { position: 'bottom', seed: null, isBye: false },
        ];
      }
      matchups.push({ key, round: r, position: p, slots });
      if (r < totalRounds) {
        edges.push({ from: key, to: `R${r + 1}M${Math.ceil(p / 2)}`, toSlot: p % 2 === 1 ? 'top' : 'bottom' });
      }
    }
  }

  return {
    size,
    entrants,
    rounds: Array.from({ length: totalRounds }, (_, i) => ({ round: i + 1, name: roundName(i + 1, totalRounds) })),
    matchups,
    edges,
  };
}

/**
 * Add consolation games so nobody goes home after one bracket game: teams that lose their first game
 * play one more, against each other. In a full draw those are exactly the round 1 losers. With byes,
 * the round 2 losers of games involving a rested team join in, because that may be their first game.
 * With an odd number, the last team meets the winner of the first consolation game.
 */
export function withConsolation(plan: BracketPlan): BracketPlan {
  const byes = new Set(plan.matchups.filter((m) => m.slots.some((s) => s.isBye)).map((m) => m.key));
  const rested = new Set(plan.edges.filter((e) => byes.has(e.from)).map((e) => e.to));
  const first = plan.matchups.filter((m) => m.round === 1 && !byes.has(m.key));
  // The final's loser is never sent to a consolation game.
  const second = plan.matchups.filter((m) => m.round === 2 && m.round < plan.rounds.length && rested.has(m.key));
  // Avoid pairing a round 1 loser with the loser of the very next game on their own line.
  if (first.length % 2 && plan.edges.some((e) => e.from === first.at(-1)!.key && e.to === second[0]?.key)) second.reverse();
  const losers = plan.rounds.length > 1 ? [...first, ...second].map((m) => m.key) : [];
  if (losers.length < 2) return plan;

  const round = plan.rounds.length + 1;
  const rounds = [...plan.rounds, { round, name: 'Consolation' }];
  const matchups = [...plan.matchups];
  const edges = [...plan.edges];
  const add = (key: string, inRound: number, position: number, sources: [Omit<BracketEdgePlan, 'to' | 'toSlot'>, Omit<BracketEdgePlan, 'to' | 'toSlot'>]) => {
    matchups.push({ key, round: inRound, position, slots: [{ position: 'top', seed: null, isBye: false }, { position: 'bottom', seed: null, isBye: false }] });
    edges.push({ ...sources[0], to: key, toSlot: 'top' }, { ...sources[1], to: key, toSlot: 'bottom' });
  };
  const pairs = Math.floor(losers.length / 2);
  for (let i = 0; i < pairs; i++) {
    add(`C${i + 1}`, round, i + 1, [{ from: losers[i * 2]!, outcome: 'loser' }, { from: losers[i * 2 + 1]!, outcome: 'loser' }]);
  }
  if (losers.length % 2) {
    rounds.push({ round: round + 1, name: 'Consolation Extra Game' });
    add(`C${pairs + 1}`, round + 1, 1, [{ from: 'C1', outcome: 'winner' }, { from: losers.at(-1)!, outcome: 'loser' }]);
  }
  return { ...plan, rounds, matchups, edges };
}

/**
 * Build a double-elimination plan: the single-elimination draw becomes the winners side, each loser
 * drops to the losers side, and the two survivors meet in the championship. If the losers-side team
 * wins that, both teams have one loss and "GF2" decides it.
 */
export function buildDoubleElimination({ size, entrants }: { size: number; entrants: number }): BracketPlan {
  if (entrants < 3) throw new Error('Double elimination needs at least 3 teams.');
  const winners = buildSingleElimination({ size, entrants });
  const wCount = winners.rounds.length;
  const byes = new Set(winners.matchups.filter((m) => m.slots.some((s) => s.isBye)).map((m) => m.key));

  type Source = { from: string; outcome: BracketOutcome } | null; // null = bye
  type Pair = { key: string; sources: [Source, Source] };
  const edges: BracketEdgePlan[] = [...winners.edges];
  const losersRounds = new Map<number, Pair[][]>(); // keyed by the winners round they follow
  let losersRound = 0;

  const play = (afterWinnersRound: number, pairs: [Source, Source][]): Source[] => {
    const real = pairs.filter(([a, b]) => a && b).length;
    if (real) losersRound++;
    let position = 0;
    const games: Pair[] = [];
    const survivors = pairs.map(([a, b]): Source => {
      if (!a || !b) return a ?? b; // a bye on the losers side: no game, the team moves on
      const key = `L${losersRound}M${++position}`;
      games.push({ key, sources: [a, b] });
      return { from: key, outcome: 'winner' };
    });
    if (real) losersRounds.set(afterWinnersRound, [...(losersRounds.get(afterWinnersRound) ?? []), games]);
    return survivors;
  };
  const neighbours = (list: Source[]) => Array.from({ length: list.length / 2 }, (_, i): [Source, Source] => [list[i * 2]!, list[i * 2 + 1]!]);
  const losersOf = (round: number) =>
    winners.matchups.filter((m) => m.round === round).map((m): Source => (byes.has(m.key) ? null : { from: m.key, outcome: 'loser' }));

  let alive = play(2, neighbours(losersOf(1)));
  for (let r = 2; r <= wCount; r++) {
    // Reversing every other drop keeps teams that just met apart for as long as possible.
    const drops = r % 2 === 0 ? losersOf(r).reverse() : losersOf(r);
    alive = play(r, alive.map((s, i) => [s, drops[i]!]));
    if (alive.length > 1) alive = play(r, neighbours(alive));
  }

  const rounds: BracketPlan['rounds'] = [];
  const matchups: BracketMatchupPlan[] = [];
  const open = (): [BracketSlotPlan, BracketSlotPlan] => [
    { position: 'top', seed: null, isBye: false },
    { position: 'bottom', seed: null, isBye: false },
  ];
  const addRound = (name: string, list: { key: string; slots: [BracketSlotPlan, BracketSlotPlan] }[]) => {
    const round = rounds.length + 1;
    rounds.push({ round, name });
    list.forEach((m, i) => matchups.push({ key: m.key, round, position: i + 1, slots: m.slots }));
  };
  // Rounds are numbered in playing order, so every team only ever moves to a later round.
  let losersSeen = 0;
  for (let r = 1; r <= wCount; r++) {
    addRound(r === wCount ? 'Winners Final' : `Winners Round ${r}`, winners.matchups.filter((m) => m.round === r));
    for (const games of losersRounds.get(r) ?? []) {
      losersSeen++;
      addRound(losersSeen === losersRound ? 'Losers Final' : `Losers Round ${losersSeen}`, games.map((g) => ({ key: g.key, slots: open() })));
      for (const g of games) {
        edges.push({ ...g.sources[0]!, to: g.key, toSlot: 'top' }, { ...g.sources[1]!, to: g.key, toSlot: 'bottom' });
      }
    }
  }
  addRound('Championship', [{ key: 'GF', slots: open() }]);
  addRound('Championship Game 2 (if needed)', [{ key: 'GF2', slots: open() }]);
  edges.push(
    { from: `R${wCount}M1`, outcome: 'winner', to: 'GF', toSlot: 'top' },
    { ...alive[0]!, to: 'GF', toSlot: 'bottom' },
    { from: 'GF', outcome: 'loser', to: 'GF2', toSlot: 'top' },
    { from: 'GF', outcome: 'winner', to: 'GF2', toSlot: 'bottom' },
  );
  return { size, entrants, rounds, matchups, edges };
}

export const buildBracket = (format: BracketFormat, opts: { size: number; entrants: number }) =>
  format === 'double_elimination' ? buildDoubleElimination(opts) : buildSingleElimination(opts);

export type BracketSide = 'winners' | 'losers' | 'consolation' | 'final';
export const bracketSide = (matchupKey: string): BracketSide => (matchupKey.startsWith('L') ? 'losers' : matchupKey.startsWith('C') ? 'consolation' : matchupKey.startsWith('GF') ? 'final' : 'winners');

export interface GraphMatchup {
  id: string;
  round: number;
}
export interface GraphEdge {
  fromMatchupId: string;
  outcome?: BracketOutcome;
  toMatchupId: string;
  toSlot: SlotPosition;
}

export interface GraphProblem {
  code: 'DUPLICATE_DESTINATION' | 'MULTIPLE_OUTGOING' | 'BACKWARD_EDGE' | 'UNKNOWN_MATCHUP' | 'CYCLE';
  message: string;
}

/** Structural integrity checks backing the DB constraints (spec §14 bracket rules). */
export function validateBracketGraph(matchups: GraphMatchup[], edges: GraphEdge[]): GraphProblem[] {
  const problems: GraphProblem[] = [];
  const byId = new Map(matchups.map((m) => [m.id, m]));
  const dest = new Set<string>();
  const outgoing = new Set<string>();
  for (const e of edges) {
    const from = byId.get(e.fromMatchupId);
    const to = byId.get(e.toMatchupId);
    if (!from || !to) {
      problems.push({ code: 'UNKNOWN_MATCHUP', message: 'Edge references a matchup outside this bracket.' });
      continue;
    }
    const d = `${e.toMatchupId}:${e.toSlot}`;
    if (dest.has(d)) problems.push({ code: 'DUPLICATE_DESTINATION', message: 'Two matchups advance into the same slot.' });
    dest.add(d);
    const o = `${e.fromMatchupId}:${e.outcome ?? 'winner'}`;
    if (outgoing.has(o)) problems.push({ code: 'MULTIPLE_OUTGOING', message: 'A team advances from one matchup to more than one slot.' });
    outgoing.add(o);
    if (to.round <= from.round) problems.push({ code: 'BACKWARD_EDGE', message: 'Advancement must move to a later round.' });
  }
  // Rounds strictly increase along edges, so a cycle implies a backward edge; still verify explicitly.
  for (const m of matchups) {
    if (downstreamOf(m.id, edges).some((d) => d.matchupId === m.id)) problems.push({ code: 'CYCLE', message: 'Bracket advancement contains a cycle.' });
  }
  return problems;
}

/** Every slot fed, directly or indirectly, by `fromMatchupId`, nearest first (its own edges lead the list). */
export function downstreamOf(fromMatchupId: string, edges: GraphEdge[]): { matchupId: string; viaSlot: SlotPosition }[] {
  const out: { matchupId: string; viaSlot: SlotPosition }[] = [];
  const seen = new Set<string>([fromMatchupId]);
  for (const id of seen) {
    for (const e of edges) {
      if (e.fromMatchupId !== id) continue;
      out.push({ matchupId: e.toMatchupId, viaSlot: e.toSlot });
      seen.add(e.toMatchupId); // Set iteration also visits ids added here
    }
  }
  return out;
}
