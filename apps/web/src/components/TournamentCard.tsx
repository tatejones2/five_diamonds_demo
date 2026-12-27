import { ageRangeLabel, type PublicTournamentSummary } from '@fd/shared';
import { ChevronRight, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { formatCalendarDate, formatDateRange, formatEasternStamp } from '../lib/format';
import { TournamentBadges } from './status';
import { cx, DemoTag } from './ui';

/** The event's dates, with its days of the week in a second box below. Screen readers get the plain date line in the card instead. */
function DateTiles({ from, to }: { from: string; to: string }) {
  const range = (opts: Intl.DateTimeFormatOptions, sep = '–') => [...new Set([formatCalendarDate(from, opts), formatCalendarDate(to, opts)])].join(sep);
  const oneMonth = from.slice(0, 7) === to.slice(0, 7);
  const startsFriday = formatCalendarDate(from, { weekday: 'short' }) === 'Fri';
  return (
    <div className="w-20 shrink-0 space-y-1.5 self-start text-center text-ink" aria-hidden>
      <div className="flex flex-col items-center gap-1 rounded bg-brand-sky py-2.5">
        {oneMonth && <span className="text-xs font-semibold">{range({ month: 'short' })}</span>}
        <span className={oneMonth ? 'text-xl font-bold leading-none' : 'text-base font-bold leading-tight'}>{oneMonth ? range({ day: 'numeric' }) : range({ month: 'short', day: 'numeric' }, ' – ')}</span>
      </div>
      <div className={cx('rounded border py-1 text-xs font-semibold', startsFriday ? 'border-friday bg-friday-soft' : 'border-brand-flame bg-brand-flame-soft')}>{range({ weekday: 'short' })}</div>
    </div>
  );
}

export function TournamentCard({ t }: { t: PublicTournamentSummary }) {
  return (
    <article className="card relative flex gap-4 p-4 transition hover:border-brand-sky sm:p-5">
      <DateTiles from={t.startsOn} to={t.endsOn} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <TournamentBadges {...t} />
          {t.isDemo && <DemoTag />}
        </div>
        <h3 className="mt-2 text-lg font-bold leading-snug">
          <Link to={`/tournaments/${t.slug}`} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
            {t.title}
          </Link>
        </h3>
        <dl className="mt-2 grid gap-1 text-sm text-ink-muted">
          <div className="sr-only">
            <dt>Dates</dt>
            <dd>{formatDateRange(t.startsOn, t.endsOn)}</dd>
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <dt className="sr-only">Location</dt>
            <MapPin className="size-4 shrink-0 text-ink-subtle" aria-hidden />
            <dd className="truncate">{t.venues.length ? t.venues.map((v) => v.name).join(', ') : (t.region ?? 'Location TBA')}</dd>
          </div>
          {t.ageLabels.length > 0 && (
            <div className="flex items-center gap-1.5">
              <dt className="sr-only">Divisions</dt>
              <dd>{ageRangeLabel(t.ageLabels)}</dd>
            </div>
          )}
          {t.registrationState === 'open' && t.registrationClosesAt && (
            <div className="flex items-center gap-1.5">
              <dt className="font-medium text-ink">Register by</dt>
              <dd>{formatEasternStamp(t.registrationClosesAt)}</dd>
            </div>
          )}
          {(t.feeRange ?? t.feeInfo) && (
            <div className="flex items-center gap-1.5">
              <dt className="font-medium text-ink">Entry fee</dt>
              <dd>{t.feeRange ?? t.feeInfo}</dd>
            </div>
          )}
        </dl>
      </div>
      <ChevronRight className="hidden size-5 self-center text-ink-subtle sm:block" aria-hidden />
    </article>
  );
}
