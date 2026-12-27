// What the "Next game" box on a tournament's Overview shows. Only ever sees published games.
import type { PublicGame, PublicSchedule } from './api-types';
import type { TournamentStatus } from './enums';
import { easternDateKey } from './time';

export type NextGamesKind = 'canceled' | 'completed' | 'not_posted' | 'live' | 'suspended' | 'upcoming' | 'none';

const end = (g: PublicGame) => Date.parse(g.startsAt!) + g.durationMinutes * 60_000;

/** `status` is the result of `currentTournamentStatus`. An empty `divisionId` means all divisions. */
export function nextGames(status: TournamentStatus, all: PublicGame[], divisionId: string, now: Date): { kind: NextGamesKind; games: PublicGame[] } {
  if (status === 'canceled' || status === 'completed') return { kind: status, games: [] };
  const games = all.filter((g) => !divisionId || g.divisionId === divisionId).sort((a, b) => (a.startsAt ?? '9').localeCompare(b.startsAt ?? '9'));
  if (!games.length) return { kind: 'not_posted', games };

  const live = games.filter((g) => g.status === 'in_progress');
  if (live.length) return { kind: 'live', games: live };

  const waiting = games.filter((g) => g.status === 'scheduled' || g.status === 'delayed');
  const timed = waiting.filter((g) => g.startsAt);
  // A game nobody has marked live keeps its place until its time slot is over, so one forgotten result
  // doesn't hide the games after it. With nothing after it, the latest one from today stays up.
  const first =
    timed.find((g) => end(g) > now.getTime()) ??
    waiting.find((g) => !g.startsAt) ??
    timed.findLast((g) => easternDateKey(g.startsAt!) === easternDateKey(now));
  if (first) return { kind: 'upcoming', games: waiting.filter((g) => g.startsAt === first.startsAt) };

  // Stopped partway and nothing else to show: "no more games" would be wrong.
  const suspended = games.filter((g) => g.status === 'suspended');
  return { kind: suspended.length ? 'suspended' : 'none', games: suspended };
}

/** Divisions for the box's dropdown, as ids: those with public games, and those whose games aren't posted yet. */
export const divisionsWithGames = (s: Pick<PublicSchedule, 'games' | 'unpostedDivisionIds'>) => new Set([...s.games.map((g) => g.divisionId), ...s.unpostedDivisionIds]);
