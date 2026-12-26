import { ageRangeLabel, type PublicTournamentSummary } from '@fd/shared';
import { ChevronRight, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { formatDateRange, formatEasternStamp } from '../lib/format';
import { TournamentBadges } from './status';
import { DemoTag } from './ui';

export function TournamentCard({ t }: { t: PublicTournamentSummary }) {
  const [, month, day] = t.startsOn.split('-');
  const monthLabel = new Date(Date.UTC(2000, Number(month) - 1, 1)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  return (
    <article className="card relative flex gap-4 p-4 transition hover:border-brand-sky sm:p-5">
      <div className="flex w-16 shrink-0 flex-col items-center justify-center self-start rounded bg-brand-sky py-3 text-ink" aria-hidden>
        <span className="text-xs font-semibold">{monthLabel}</span>
        <span className="tabular mt-1 text-2xl font-bold leading-none">{Number(day)}</span>
      </div>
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
          <div className="flex items-center gap-1.5">
            <dt className="sr-only">Dates</dt>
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
