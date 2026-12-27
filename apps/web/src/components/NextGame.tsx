import { divisionsWithGames, nextGames, type NextGamesKind, type PublicGame, type PublicSchedule, type PublicTournamentDetail } from '@fd/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatEasternRelativeDay, formatEasternTime } from '../lib/format';
import { Button, SelectField, Skeleton } from './ui';

const SHOWN = 3;
const HEADINGS: Record<NextGamesKind, string> = {
  canceled: 'Tournament canceled',
  completed: 'Tournament complete',
  not_posted: 'Schedule not posted yet',
  live: 'Playing now',
  suspended: 'Play suspended',
  upcoming: 'Next game',
  none: 'No more games scheduled',
};

/** The chosen division, kept for this tournament until the browser tab closes. */
function useDivision(slug: string) {
  const key = `next-game-division:${slug}`;
  const [value, setValue] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? '';
    } catch {
      return ''; // storage blocked by the browser
    }
  });
  return [
    value,
    (v: string) => {
      setValue(v);
      try {
        sessionStorage.setItem(key, v);
      } catch {
        // storage blocked: the choice lasts until they leave the tab
      }
    },
  ] as const;
}

/** Overview box: what's being played now, or what's next. */
export function NextGame({ t, schedule: s }: { t: PublicTournamentDetail; schedule: UseQueryResult<PublicSchedule> }) {
  const [saved, setDivision] = useDivision(t.slug);
  const over = t.status === 'canceled' || t.status === 'completed';
  const listed = divisionsWithGames(s.data ?? { games: [], unpostedDivisionIds: [] });
  const options = t.divisions.filter((d) => listed.has(d.id));
  const division = options.some((d) => d.id === saved) ? saved : '';

  // Until the first answer, "not posted" is already known from the tournament itself.
  const failed = !s.data && s.errorUpdateCount > 0; // stays true while a retry runs
  const waiting = !over && !s.data && (failed || !!t.schedulePublishedAt);
  // The time of the last check, so "Today" and "Next" move on with each automatic refresh.
  const now = new Date(s.dataUpdatedAt || Date.now());
  const { kind, games } = nextGames(t.status, s.data?.games ?? [], division, now);
  const query = division && `?division=${division}`;
  const to = (g: PublicGame) => `schedule${query}#game-${g.id}`;
  const more = games[SHOWN];

  return (
    <section aria-labelledby="next-game-h" className="border-t border-line pt-6">
      <h2 id="next-game-h" className="text-lg font-bold">
        {waiting ? (failed ? "Couldn't load games" : 'Next game') : HEADINGS[kind]}
      </h2>
      {waiting ? (
        failed ? (
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => s.refetch()} loading={s.isFetching}>
            Try again
          </Button>
        ) : (
          <Skeleton className="mt-3 h-24" />
        )
      ) : (
        <>
          {!over && !!s.data?.games.length && (
            <SelectField label="Division" className="mt-3" value={division} onChange={(e) => setDivision(e.target.value)}>
              <option value="">All divisions</option>
              {options.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </SelectField>
          )}
          {kind === 'canceled' && <p className="mt-2 text-sm text-ink-muted">This tournament has been canceled.</p>}
          {kind === 'not_posted' && <p className="mt-2 text-sm text-ink-muted">Game times will show here once they're posted.</p>}
          {(kind === 'completed' || kind === 'none') && (
            <Link to={`scores${query}`} className="mt-2 inline-block text-sm font-semibold text-brand-sky-ink hover:underline">
              See scores
            </Link>
          )}
          {games.length > 0 && (
            <ul className="mt-2 divide-y divide-line">
              {games.slice(0, SHOWN).map((g) => (
                <li key={g.id}>
                  <Row g={g} to={to(g)} now={now} showVenue={t.venues.length > 1} />
                </li>
              ))}
            </ul>
          )}
          {more && (
            <Link to={to(more)} className="mt-1 inline-block text-sm font-semibold text-brand-sky-ink hover:underline">
              + {games.length - SHOWN} more<span className="sr-only"> on the schedule</span>
            </Link>
          )}
        </>
      )}
    </section>
  );
}

function Row({ g, to, now, showVenue }: { g: PublicGame; to: string; now: Date; showVenue: boolean }) {
  const playing = g.status === 'in_progress' || g.status === 'suspended';
  const time = g.startsAt && formatEasternTime(g.startsAt);
  const when = !g.startsAt ? 'Time TBD' : new Date(g.startsAt) <= now ? `Scheduled for ${time}` : `${formatEasternRelativeDay(g.startsAt, now)}, ${time}`;
  return (
    <Link to={to} className="group block py-3 text-sm">
      {[
        [g.away?.name ?? g.awayPlaceholder, g.awayScore],
        [g.home?.name ?? g.homePlaceholder, g.homeScore],
      ].map(([name, score], i) => (
        <span key={i} className="flex justify-between gap-3 font-semibold text-ink">
          <span className="min-w-0 break-words group-hover:underline">{name ?? 'TBD'}</span>
          {playing && <span className="tabular font-bold">{score ?? '–'}</span>}
        </span>
      ))}
      {!playing && (
        <span className="mt-1 block text-ink">
          {when}
          {g.status === 'delayed' && <strong className="text-warn"> · Delayed</strong>}
        </span>
      )}
      <span className="mt-0.5 block text-ink-muted">
        {g.divisionName} · {g.field ? `${showVenue ? `${g.field.venueName} · ` : ''}${g.field.name}` : 'Field TBD'}
      </span>
    </Link>
  );
}
