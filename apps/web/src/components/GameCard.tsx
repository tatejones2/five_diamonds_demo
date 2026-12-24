import type { PublicGame } from '@fd/shared';
import { MapPin } from 'lucide-react';
import { formatEasternTime } from '../lib/format';
import { GameStatusBadge } from './status';
import { cx } from './ui';

function Side({ name, placeholder, score, isWinner, showScore }: { name?: string | null; placeholder?: string | null; score: number | null; isWinner: boolean; showScore: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className={cx('min-w-0 truncate text-[15px]', name ? 'font-semibold text-ink' : 'italic text-ink-subtle', isWinner && 'text-brand-sky-ink')}>
        {name ?? placeholder ?? 'TBD'}
        {isWinner && <span className="sr-only"> (winner)</span>}
      </span>
      {showScore && <span className={cx('tabular text-lg font-bold', isWinner ? 'text-brand-sky-ink' : 'text-ink-muted')}>{score ?? '–'}</span>}
    </div>
  );
}

/** One game as a list row: time and field, teams and score, status. Stacks on phones without sideways scrolling. */
export function GameCard({ g, highlightTeamId, affected }: { g: PublicGame; highlightTeamId?: string; affected?: boolean }) {
  const showScore = g.status === 'final' || g.status === 'in_progress' || g.status === 'suspended' || g.homeScore !== null;
  const forfeit = g.status === 'final' && g.resultType === 'forfeit';
  const involves = highlightTeamId && (g.home?.id === highlightTeamId || g.away?.id === highlightTeamId);
  return (
    <article
      className={cx('grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 py-4 md:grid-cols-[minmax(0,17rem)_minmax(0,24rem)_1fr] md:items-center', affected ? 'border-l-4 border-warn pl-3' : involves && 'border-l-4 border-brand-sky pl-3')}
      aria-label={`${g.away?.name ?? g.awayPlaceholder ?? 'TBD'} at ${g.home?.name ?? g.homePlaceholder ?? 'TBD'}`}
    >
      <div className="min-w-0">
        <p className="tabular font-bold text-ink">{g.startsAt ? formatEasternTime(g.startsAt) : 'Time TBD'}</p>
        <p className="mt-0.5 flex items-center gap-1 text-sm text-ink-muted">
          <MapPin className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{g.field ? `${g.field.venueName} · ${g.field.name}` : 'Field TBD'}</span>
        </p>
        <p className="mt-0.5 text-sm text-ink-subtle">
          {g.divisionName}
          {g.bracketRoundName ? ` · ${g.bracketRoundName}` : g.poolLabel ? ` · Pool ${g.poolLabel}` : ''}
          {g.label && !g.bracketRoundName ? ` · ${g.label}` : ''}
          <span className="sr-only">. Home team listed second.</span>
        </p>
      </div>
      <div className="md:order-last md:justify-self-end">
        <GameStatusBadge status={g.status} forfeit={forfeit} />
      </div>
      <div className="col-span-2 space-y-1 md:col-span-1">
        <Side name={g.away?.name} placeholder={g.awayPlaceholder} score={g.awayScore} isWinner={g.winner === 'away'} showScore={showScore && !forfeit} />
        <Side name={g.home?.name} placeholder={g.homePlaceholder} score={g.homeScore} isWinner={g.winner === 'home'} showScore={showScore && !forfeit} />
      </div>
    </article>
  );
}
