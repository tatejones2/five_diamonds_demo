// Pure planning for the tournament generator: pools, pool pairings and time slots.

export const TOURNAMENT_FORMATS = ['pool_to_single_no_consolation', 'pool_to_single', 'single_elimination', 'double_elimination', 'round_robin'] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];
export const FORMAT_LABELS: Record<TournamentFormat, string> = {
  pool_to_single: 'Pool play, then single elimination with consolation',
  pool_to_single_no_consolation: 'Pool play, then single elimination, no consolation',
  single_elimination: 'Single elimination',
  double_elimination: 'Double elimination',
  round_robin: 'Round robin (everyone plays everyone)',
};

/** Pool play first, then a bracket seeded from the standings. */
export const isPoolToBracket = (f: TournamentFormat) => f === 'pool_to_single' || f === 'pool_to_single_no_consolation';

/** Deal teams into pools whose sizes differ by at most one: about 4 per pool, big enough for `gamesPerTeam`. */
export function makePools<T>(teams: T[], gamesPerTeam: number): T[][] {
  const count = Math.max(1, gamesPerTeam >= 3 ? Math.floor(teams.length / 4) : teams.length < 6 ? 1 : Math.ceil(teams.length / 4));
  const pools = Array.from({ length: count }, (): T[] => []);
  teams.forEach((t, i) => pools[i % count]!.push(t));
  return pools;
}

/**
 * Pairings for one pool, in playing order. Every team gets `gamesPerTeam` games with no repeats, or a
 * full round robin if the pool is too small. With an odd number of teams and an odd number of games
 * one team has to play one extra.
 */
export function poolPairings<T>(teams: T[], gamesPerTeam: number): { home: T; away: T; round: number }[] {
  const n = teams.length;
  const out: { home: T; away: T; round: number }[] = [];
  const add = (a: number, b: number, round: number) => out.push(round % 2 ? { home: teams[a]!, away: teams[b]!, round } : { home: teams[b]!, away: teams[a]!, round });
  const full = gamesPerTeam >= n - 1;
  if (full || n % 2 === 0) {
    // Circle method: seat 0 stays put, the rest rotate. An odd pool gets an empty seat (a bye).
    const seats = n % 2 ? n + 1 : n;
    for (let r = 0; r < (full ? seats - 1 : gamesPerTeam); r++) {
      const ring = [0, ...Array.from({ length: seats - 1 }, (_, i) => ((i + r) % (seats - 1)) + 1)];
      for (let i = 0; i < seats / 2; i++) {
        const [a, b] = [ring[i]!, ring[seats - 1 - i]!];
        if (a < n && b < n) add(a, b, r + 1);
      }
    }
    return out;
  }
  // Odd pool, partial schedule: each step d pairs team i with team i + d, giving everyone two games.
  for (let d = 1; d <= Math.floor(gamesPerTeam / 2); d++) for (let i = 0; i < n; i++) add(i, (i + d) % n, d * 2 - 1 + (i % 2));
  if (gamesPerTeam % 2) {
    // One more game each: pair up along a step not used above; the last team left meets one that already played.
    const half = (n - 1) / 2;
    for (let i = 0; i < half; i++) add(i, i + half, gamesPerTeam);
    add(n - 1, half - 1, gamesPerTeam);
  }
  return out;
}

export interface SlotRequest {
  key: string;
  durationMinutes: number;
  teamIds: string[];
  /** Games that must be finished (plus rest) first. */
  after: string[];
  /** Allowed start times, one window per day. */
  windows: { firstStart: Date; lastStart: Date }[];
}
export interface Slot {
  fieldId: string;
  startsAt: Date;
}

/**
 * Give each game, in order, the earliest free field and start time. A game with no room is left out
 * of the result, and so is any game that has to wait for it.
 * shortcut: first fit, not optimal; swap in a real solver if directors need tighter days.
 */
export function assignSlots(
  requests: SlotRequest[],
  o: { fieldIds: string[]; fieldBufferMinutes: number; minTeamRestMinutes: number; busy: { fieldId: string | null; teamIds?: string[]; startsAt: Date; durationMinutes: number }[] },
): Map<string, Slot> {
  const buffer = o.fieldBufferMinutes * 60_000;
  const rest = o.minTeamRestMinutes * 60_000;
  const placed = new Map<string, Slot>();
  const ends = new Map<string, number>();
  type Span = { start: number; end: number };
  const byField = new Map<string, Span[]>(o.fieldIds.map((f) => [f, []]));
  const byTeam = new Map<string, Span[]>();
  const addTeams = (ids: string[], s: Span) => ids.forEach((t) => byTeam.set(t, [...(byTeam.get(t) ?? []), s]));
  for (const b of o.busy) {
    const span = { start: b.startsAt.getTime(), end: b.startsAt.getTime() + b.durationMinutes * 60_000 };
    if (b.fieldId) byField.get(b.fieldId)?.push(span);
    addTeams(b.teamIds ?? [], span);
  }
  const free = (list: Span[] | undefined, s: Span, gap: number) => !list?.some((x) => s.start < x.end + gap && x.start < s.end + gap);

  for (const g of requests) {
    if (g.after.some((k) => !ends.has(k))) continue;
    const ready = Math.max(0, ...g.after.map((k) => ends.get(k)! + rest));
    // The earliest free start is always when the day opens, the feeders are done, or a field or team frees up.
    const openings = [ready, ...[...byField.values()].flat().map((x) => x.end + buffer), ...g.teamIds.flatMap((t) => byTeam.get(t) ?? []).map((x) => x.end + rest)].sort((a, b) => a - b);
    search: for (const w of g.windows) {
      for (const start of [w.firstStart.getTime(), ...openings]) {
        if (start < ready || start < w.firstStart.getTime() || start > w.lastStart.getTime()) continue;
        const span = { start, end: start + g.durationMinutes * 60_000 };
        if (!g.teamIds.every((t) => free(byTeam.get(t), span, rest))) continue;
        const fieldId = o.fieldIds.find((f) => free(byField.get(f), span, buffer));
        if (!fieldId) continue;
        byField.get(fieldId)!.push(span);
        addTeams(g.teamIds, span);
        placed.set(g.key, { fieldId, startsAt: new Date(start) });
        ends.set(g.key, span.end);
        break search;
      }
    }
  }
  return placed;
}
