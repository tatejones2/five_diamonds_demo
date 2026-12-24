import type { AdminRegistrationDto, AdminTournament, BracketGenerateInput, GenerateResult, TournamentFormat } from '@fd/shared';
import { easternWallTimeToUtc, FORMAT_LABELS, formatCalendarDate, TOURNAMENT_FORMATS } from '@fd/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Alert, Button, Checkbox, Dialog, FormError, SelectField, SkeletonList, TextField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { formatEasternTime } from '../../lib/format';
import { useAdminTournament } from './AdminCore';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Options → live preview (dry run) → create drafts. */
export function GenerateDialog({ t, onClose, onDone }: { t: AdminTournament; onClose: () => void; onDone: (r: GenerateResult) => void }) {
  const qc = useQueryClient();
  const regs = useQuery({ queryKey: ['admin-regs', t.id, 'confirmed'], queryFn: () => api<AdminRegistrationDto[]>(`/admin/tournaments/${t.id}/registrations?status=confirmed`) });
  const [f, setF] = useState({ format: 'pool_to_single' as TournamentFormat, poolGames: 2, advance: '', firstStart: '08:00', lastStart: '20:00', divisionIds: t.divisions.map((d) => d.id) });
  const [replace, setReplace] = useState(false);
  const input: Omit<BracketGenerateInput, 'dryRun' | 'replace'> = { ...f, advance: f.advance ? Number(f.advance) : null };
  const url = `/admin/tournaments/${t.id}/brackets/generate`;
  const plan = useQuery({
    queryKey: ['generate-preview', t.id, input],
    queryFn: () => api<GenerateResult>(url, { body: { ...input, dryRun: true } }),
    enabled: f.divisionIds.length > 0 && !!f.firstStart && !!f.lastStart,
    placeholderData: (prev) => prev,
    gcTime: 0,
    retry: false,
  });
  const create = useMutation({
    mutationFn: () => api<GenerateResult>(url, { body: { ...input, replace } }),
    onSuccess: async (r) => {
      await Promise.all(['admin-brackets', 'admin-games', 'schedule-preview'].map((k) => qc.invalidateQueries({ queryKey: [k, t.id] })));
      onDone(r);
    },
  });

  const day = (d: string) => formatCalendarDate(d, { weekday: 'long' });
  const oneDay = t.startsOn === t.endsOn;
  const beforeLast = new Date(Date.parse(t.endsOn) - 86_400_000).toISOString().slice(0, 10);
  const poolDays = beforeLast === t.startsOn ? day(t.startsOn) : `${day(t.startsOn)} to ${day(beforeLast)}`;
  const consolation = 'Seeded by record, then fewest runs allowed, then most runs scored. A team that loses its first bracket game plays one consolation game.';
  const about: Record<TournamentFormat, string> = {
    pool_to_single: oneDay ? `Pool play, then the bracket, all on ${day(t.startsOn)}. ${consolation}` : `Pool play on ${poolDays}, bracket on ${day(t.endsOn)}. ${consolation}`,
    single_elimination: 'One loss and you are out. Teams are seeded in the order they registered, and you can change that.',
    double_elimination: 'A team is out after two losses. The championship has a second game if the undefeated team loses the first.',
    round_robin: 'Every team plays every other team in its division. No bracket.',
  };
  const included = plan.data?.divisions.filter((d) => !d.skipped) ?? [];
  const existing = included.reduce((n, d) => ({ games: n.games + d.existing.games, brackets: n.brackets + d.existing.brackets }), { games: 0, brackets: 0 });
  const mustReplace = existing.games + existing.brackets > 0;
  const ready = !!plan.data && !plan.isError && !plan.isFetching && included.length > 0 && f.divisionIds.length > 0 && (!mustReplace || replace);

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title="Generate bracket"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => create.mutate()} disabled={!ready} loading={create.isPending}>Create draft</Button>
        </>
      }
    >
      <div className="space-y-5">
        <FormError error={create.error} />
        <SelectField label="Format" hint={about[f.format]} value={f.format} onChange={(e) => setF({ ...f, format: e.target.value as TournamentFormat })}>
          {TOURNAMENT_FORMATS.map((x) => <option key={x} value={x}>{FORMAT_LABELS[x]}</option>)}
        </SelectField>
        <div className="grid gap-4 sm:grid-cols-2">
          {f.format === 'pool_to_single' && (
            <>
              <SelectField label="Pool games per team" value={f.poolGames} onChange={(e) => setF({ ...f, poolGames: Number(e.target.value) })}>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </SelectField>
              <SelectField label="Teams in each bracket" value={f.advance} onChange={(e) => setF({ ...f, advance: e.target.value })}>
                <option value="">All teams</option>
                {[8, 4, 2].map((n) => <option key={n} value={n}>Top {n}</option>)}
              </SelectField>
            </>
          )}
          <TextField label="First game (Eastern)" type="time" value={f.firstStart} onChange={(e) => setF({ ...f, firstStart: e.target.value })} />
          <TextField label="No game starts after" type="time" value={f.lastStart} onChange={(e) => setF({ ...f, lastStart: e.target.value })} />
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Divisions</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {t.divisions.map((d) => (
              <Checkbox
                key={d.id}
                label={`${d.name}${regs.data ? ` (${plural(regs.data.filter((r) => r.division.id === d.id).length, 'team')})` : ''}`}
                checked={f.divisionIds.includes(d.id)}
                onChange={(e) => setF({ ...f, divisionIds: e.target.checked ? [...f.divisionIds, d.id] : f.divisionIds.filter((x) => x !== d.id) })}
              />
            ))}
          </div>
        </fieldset>

        <section aria-label="Preview" aria-live="polite" aria-busy={plan.isFetching} className="space-y-3 border-t border-line pt-4">
          <h3 className="font-bold">Preview</h3>
          {f.divisionIds.length === 0 ? (
            <p className="text-sm text-ink-muted">Choose at least one division.</p>
          ) : plan.isError ? (
            <Alert tone="danger" title={errorMessage(plan.error)} />
          ) : !plan.data ? (
            <SkeletonList rows={1} />
          ) : (
            <>
              <ul className="space-y-1 text-sm">
                {plan.data.divisions.map((d) => (
                  <li key={d.divisionId}>
                    <strong>{d.divisionName}:</strong> {d.skipped ? <span className="text-danger">Skipped. {d.skipped}</span> : describe(d)}
                  </li>
                ))}
              </ul>
              <ul className="space-y-1 text-sm text-ink-muted">
                {plan.data.days.map((x) => (
                  <li key={x.date}>
                    {formatCalendarDate(x.date, { weekday: 'long', month: 'long', day: 'numeric' })}: {plural(x.games, 'game')}, first at {clock(x.date, x.firstStart)}, last starts {clock(x.date, x.lastStart)}
                  </li>
                ))}
              </ul>
              {plan.data.unplaced > 0 && (
                <Alert tone="warn" title={`${plural(plan.data.unplaced, 'game')} won't fit in these hours`}>
                  They will be created without a time or field, and the schedule can't be published until you place them. To make room, widen the hours, add fields, or use fewer games or a smaller bracket.
                </Alert>
              )}
              {mustReplace && (
                <Checkbox
                  checked={replace}
                  onChange={(e) => setReplace(e.target.checked)}
                  label={`Replace what's there now (${plural(existing.games, 'draft game')}, ${plural(existing.brackets, 'draft bracket')})`}
                  hint="The current drafts for these divisions, including times and seeds you changed, will be deleted."
                />
              )}
              <p className="text-sm text-ink-muted">This creates a draft. Families see nothing until you publish the schedule and brackets. If a team joins later, generate again.</p>
            </>
          )}
        </section>
      </div>
    </Dialog>
  );
}

const clock = (date: string, time: string) => formatEasternTime(easternWallTimeToUtc(date, time).toISOString());

function describe(d: GenerateResult['divisions'][number]) {
  const parts: string[] = [];
  if (d.poolGamesPerTeam) {
    const [min, max] = d.poolGamesPerTeam;
    const pools = d.pools.length === 1 ? `1 pool of ${d.pools[0]}` : `${d.pools.length} pools of ${[...new Set(d.pools)].sort().join(' or ')}`;
    parts.push(`${pools}, ${plural(d.poolGames, 'pool game')} (${min === max ? min : `${min} to ${max}`} per team)`);
  }
  if (d.bracketTeams) parts.push(`${d.bracketTeams}-team bracket, ${plural(d.bracketGames, 'game')}${d.consolationGames ? ` including ${d.consolationGames} consolation` : ''}`);
  return `${parts.join('; ')}.`;
}

export function GeneratedNotice({ tournamentId, result }: { tournamentId: string; result: GenerateResult }) {
  return (
    <Alert tone={result.unplaced ? 'warn' : 'ok'} title="Draft created" className="mb-4">
      {result.days.reduce((n, d) => n + d.games, 0)} games have a time and field.{result.unplaced > 0 && ` ${result.unplaced} did not fit and still need one.`} Review and publish them in the{' '}
      <Link to={`/admin/tournaments/${tournamentId}/schedule`} className="font-semibold underline">schedule editor</Link>. Set seeds and publish the bracket in the{' '}
      <Link to={`/admin/tournaments/${tournamentId}/brackets`} className="font-semibold underline">bracket editor</Link>.
    </Alert>
  );
}

/** The generate button for the public Brackets tab. The caller shows it to admins only; the API checks again. */
export default function GenerateOnPublicPage({ tournamentId }: { tournamentId: string }) {
  const t = useAdminTournament(tournamentId);
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<GenerateResult | null>(null);
  return (
    <div className="mb-6">
      {created && <GeneratedNotice tournamentId={tournamentId} result={created} />}
      <Button onClick={() => setOpen(true)} disabled={!t.data}>Generate bracket</Button>
      {t.isError && <p role="alert" className="mt-2 text-sm text-danger">{errorMessage(t.error)}</p>}
      {open && t.data && <GenerateDialog t={t.data} onClose={() => setOpen(false)} onDone={(r) => (setCreated(r), setOpen(false))} />}
    </div>
  );
}
