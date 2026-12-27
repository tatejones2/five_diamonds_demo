import type { PublicStandingsDivision } from '@fd/shared';
import { pct, signed } from '../lib/format';
import { Badge } from './ui';

export function StandingsPool({ pool, divisionName }: { pool: PublicStandingsDivision['pools'][number]; divisionName: string }) {
  const caption = `${divisionName}${pool.poolLabel ? ` — Pool ${pool.poolLabel}` : ''} standings`;
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <h3 className="text-lg font-bold">{pool.poolLabel ? `Pool ${pool.poolLabel}` : divisionName}</h3>
        {pool.official ? <Badge tone="ok">Official</Badge> : <Badge tone="warn">Unofficial</Badge>}
      </div>
      <table className="w-full border-y border-line text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-surface-alt text-left text-ink-muted">
          <tr>
            <th scope="col" className="w-10 px-3 py-2 text-right">#</th>
            <th scope="col" className="px-3 py-2">Team</th>
            <th scope="col" className="px-2 py-2 text-center"><abbr title="Wins-Losses-Ties">W-L-T</abbr></th>
            <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell"><abbr title="Winning percentage">PCT</abbr></th>
            <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell"><abbr title="Runs scored">RS</abbr></th>
            <th scope="col" className="hidden px-2 py-2 text-right sm:table-cell"><abbr title="Runs allowed">RA</abbr></th>
            <th scope="col" className="px-3 py-2 text-right"><abbr title="Run differential">DIFF</abbr></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {pool.rows.map((r) => (
            <tr key={r.team.id}>
              <td className="tabular px-3 py-2.5 text-right font-semibold text-ink-muted">
                {r.gamesPlayed === 0 ? '—' : r.rank}
                {r.unresolvedTie && r.gamesPlayed > 0 && <span title="Tied" aria-label="tied">*</span>}
              </td>
              <th scope="row" className="px-3 py-2.5 text-left font-semibold text-ink [overflow-wrap:anywhere]">{r.team.name}</th>
              <td className="tabular px-2 py-2.5 text-center">{r.wins}-{r.losses}-{r.ties}</td>
              <td className="tabular hidden px-2 py-2.5 text-right sm:table-cell">{r.gamesPlayed === 0 ? '—' : pct(r.winPct)}</td>
              <td className="tabular hidden px-2 py-2.5 text-right sm:table-cell">{r.runsScored}</td>
              <td className="tabular hidden px-2 py-2.5 text-right sm:table-cell">{r.runsAllowed}</td>
              <td className="tabular px-3 py-2.5 text-right">{signed(r.runDifferential)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <details className="py-3 text-sm text-ink-muted">
        <summary className="cursor-pointer font-semibold text-ink">How standings are calculated</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {pool.explanation.map((e) => (
            <li key={e}>{e}</li>
          ))}
          {pool.rows.some((r) => r.unresolvedTie && r.gamesPlayed > 0) && <li>* Teams share a rank because the tie is not resolved by the configured tie-breakers.</li>}
        </ul>
      </details>
    </div>
  );
}
