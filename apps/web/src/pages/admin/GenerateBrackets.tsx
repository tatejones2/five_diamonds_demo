import type { BracketGeneratorDto, GenerateResult, GeneratorSettings, TournamentFormat } from '@fd/shared';
import { easternDateKey, FORMAT_LABELS, formatCalendarDate, isPoolToBracket, TOURNAMENT_FORMATS } from '@fd/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Alert, Badge, Button, Checkbox, Dialog, ErrorState, FormError, SelectField, SkeletonList, TextField } from '../../components/ui';
import { api } from '../../lib/api';
import { formatEasternTime } from '../../lib/format';

type Division = BracketGeneratorDto['divisions'][number];

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const longDay = (d: string) => formatCalendarDate(d, { weekday: 'long', month: 'long', day: 'numeric' });

/** One row per age division: status and a generate button. Admins only; the API checks again. */
export default function GenerateBrackets({ tournamentId }: { tournamentId: string }) {
  const q = useQuery({ queryKey: ['bracket-generator', tournamentId], queryFn: () => api<BracketGeneratorDto>(`/admin/tournaments/${tournamentId}/brackets/generate`) });
  const [open, setOpen] = useState<Division | null>(null);
  const [created, setCreated] = useState<GenerateResult | null>(null);
  if (q.isPending) return <SkeletonList rows={1} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  return (
    <section aria-labelledby="generate-heading" className="mb-8">
      <h2 id="generate-heading" className="mb-2 text-lg font-bold">Generate by age division</h2>
      {created && (
        <Alert tone="ok" title={`${created.divisionName} draft saved`} className="mb-3">
          {plural(created.games.length, 'game')} scheduled.{' '}
          {created.existing.isPublic ? 'Families still see the old version. Publish the schedule before play starts to switch to this one: ' : 'Families see nothing yet. Review and publish it in the '}
          <Link to={`/admin/tournaments/${tournamentId}/schedule`} className="font-semibold underline">schedule editor</Link>. Set seeds and publish the bracket in the{' '}
          <Link to={`/admin/tournaments/${tournamentId}/brackets`} className="font-semibold underline">bracket editor</Link>.
        </Alert>
      )}
      <ul className="divide-y divide-line border-y border-line">
        {q.data.divisions.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <div className="min-w-0 flex-1 basis-40">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{d.name}</span>
                {d.status === 'none' ? <Badge>Not generated</Badge> : d.status === 'draft' ? <Badge tone="warn">Draft</Badge> : <Badge tone="ok">Published</Badge>}
              </div>
              <p className="text-sm text-ink-muted">
                {plural(d.teams, 'confirmed team')}
                {d.status !== 'published' && d.isPublic && '. An earlier version is still public.'}
              </p>
              {d.blocked && <p id={`blocked-${d.id}`} className="text-sm text-ink-muted">{d.blocked}</p>}
            </div>
            <Button variant="secondary" onClick={() => setOpen(d)} disabled={!!d.blocked} aria-describedby={d.blocked ? `blocked-${d.id}` : undefined}>
              Generate bracket<span className="sr-only"> for {d.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      {q.data.divisions.length === 0 && <p className="text-sm text-ink-muted">Add age divisions to this tournament first.</p>}
      {open && <GenerateDialog tournamentId={tournamentId} g={q.data} d={open} onClose={() => setOpen(null)} onDone={(r) => (setCreated(r), setOpen(null))} />}
    </section>
  );
}

/** Settings → preview → save as draft. The server keeps nothing until the last step. */
function GenerateDialog({ tournamentId, g, d, onClose, onDone }: { tournamentId: string; g: BracketGeneratorDto; d: Division; onClose: () => void; onDone: (r: GenerateResult) => void }) {
  const qc = useQueryClient();
  const s = d.settings;
  const [f, setF] = useState({
    format: s?.format ?? ('pool_to_single_no_consolation' as TournamentFormat),
    poolGames: s?.poolGames ?? 2,
    advance: s?.advance ? String(s.advance) : '',
    fieldIds: s?.fieldIds.filter((id) => g.fields.some((x) => x.id === id)) ?? [],
    startTimes: Object.fromEntries(g.days.map((day) => [day, s?.startTimes[day] ?? '08:00'])),
    minutesBetweenStarts: String(s?.minutesBetweenStarts ?? d.defaultGameMinutes),
    lastStart: s?.lastStart ?? '20:00',
  });
  const [step, setStep] = useState<'settings' | 'preview'>('settings');
  const [noFields, setNoFields] = useState(false);
  const [replace, setReplace] = useState(false);
  const input: GeneratorSettings & { divisionId: string } = { ...f, divisionId: d.id, advance: f.advance ? Number(f.advance) : null, minutesBetweenStarts: Number(f.minutesBetweenStarts) };
  const url = `/admin/tournaments/${tournamentId}/brackets/generate`;
  const preview = useMutation({ mutationFn: () => api<GenerateResult>(url, { body: { ...input, dryRun: true } }), onSuccess: () => (setReplace(false), setStep('preview')) });
  const p = preview.data;
  const save = useMutation({
    mutationFn: () => api<GenerateResult>(url, { body: { ...input, replace, previewToken: p?.previewToken } }),
    onSuccess: async (r) => {
      await Promise.all(['bracket-generator', 'admin-brackets', 'admin-games', 'schedule-preview', 'admin-tournament'].map((k) => qc.invalidateQueries({ queryKey: [k, tournamentId] })));
      onDone(r);
    },
    // Something may have changed since the preview, so show what would be saved now.
    onError: () => preview.mutate(),
  });

  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step === 'preview') top.current?.focus();
  }, [step]);

  const multiVenue = new Set(g.fields.map((x) => x.venueName)).size > 1;
  const minutes = Number(f.minutesBetweenStarts);
  const oneDay = g.days.length === 1;
  const day = (x: string) => formatCalendarDate(x, { weekday: 'long' });
  const poolDays = g.days.length > 2 ? `${day(g.days[0]!)} to ${day(g.days.at(-2)!)}` : day(g.days[0]!);
  const pools = `${oneDay ? `Pool play, then the bracket, all on ${poolDays}` : `Pool play on ${poolDays}, bracket on ${day(g.days.at(-1)!)}`}. Seeded by record, then fewest runs allowed, then most runs scored.`;
  const about: Record<TournamentFormat, string> = {
    pool_to_single: `${pools} A team that loses its first bracket game plays one consolation game.`,
    pool_to_single_no_consolation: `${pools} One bracket loss and you are out.`,
    single_elimination: 'One loss and you are out. Teams are seeded in the order they registered, and you can change that.',
    double_elimination: 'A team is out after two losses. The championship has a second game if the undefeated team loses the first.',
    round_robin: 'Every team plays every other team in the division. No bracket.',
  };
  const mustReplace = !!p && p.existing.games + p.existing.brackets > 0;

  if (!g.fields.length) {
    return (
      <Dialog open onClose={onClose} title={`Generate ${d.name} bracket`} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
        <Alert tone="warn" title="This tournament's facility has no fields yet">
          Add its fields in <Link to="/admin/venues" className="font-semibold underline">Venues &amp; fields</Link>, then come back.
        </Alert>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      wide
      onClose={onClose}
      title={`Generate ${d.name} bracket`}
      footer={
        step === 'settings' ? (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button type="submit" form="generate-settings" loading={preview.isPending}>Preview</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => (save.reset(), setStep('settings'))} disabled={save.isPending}>Back to settings</Button>
            <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!p || !!p.problem || preview.isPending || preview.isError || (mustReplace && !replace)}>Save as draft</Button>
          </>
        )
      }
    >
      {step === 'settings' ? (
        <form
          id="generate-settings"
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            setNoFields(!f.fieldIds.length);
            if (f.fieldIds.length) preview.mutate();
          }}
        >
          <FormError error={preview.error} />
          <fieldset aria-describedby={noFields ? 'fields-error' : undefined}>
            <legend className="mb-2 text-sm font-semibold">Fields for {d.name}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {g.fields.map((x) => (
                <label key={x.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-line-strong px-3 py-2 text-base font-medium has-checked:border-brand-sky-ink has-checked:bg-brand-sky-soft">
                  <input
                    type="checkbox"
                    className="size-6 shrink-0 accent-brand-sky-ink"
                    checked={f.fieldIds.includes(x.id)}
                    onChange={(e) => (setNoFields(false), setF({ ...f, fieldIds: e.target.checked ? [...f.fieldIds, x.id] : f.fieldIds.filter((id) => id !== x.id) }))}
                  />
                  {multiVenue ? `${x.venueName}: ${x.name}` : x.name}
                </label>
              ))}
            </div>
            {noFields && <p id="fields-error" role="alert" className="mt-2 text-sm font-medium text-danger">Choose at least one field.</p>}
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">Earliest start time (Eastern)</legend>
            <div className="grid gap-4 sm:grid-cols-2">
              {g.days.map((x) => (
                <TextField key={x} label={longDay(x)} type="time" required value={f.startTimes[x]} onChange={(e) => setF({ ...f, startTimes: { ...f.startTimes, [x]: e.target.value } })} />
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Minutes between starts"
              type="number"
              inputMode="numeric"
              min={15}
              max={360}
              required
              value={f.minutesBetweenStarts}
              onChange={(e) => setF({ ...f, minutesBetweenStarts: e.target.value })}
              hint={`Every ${d.name} field uses this.${minutes >= 15 && minutes <= 360 ? ` Starting at 8:00, the next games start at ${[1, 2].map((n) => hhmm(480 + n * minutes)).join(' and ')}.` : ''}`}
            />
            <TextField label="No game starts after (Eastern)" type="time" required value={f.lastStart} onChange={(e) => setF({ ...f, lastStart: e.target.value })} />
          </div>
          <SelectField label="Format" hint={about[f.format]} value={f.format} onChange={(e) => setF({ ...f, format: e.target.value as TournamentFormat })}>
            {TOURNAMENT_FORMATS.map((x) => <option key={x} value={x}>{FORMAT_LABELS[x]}</option>)}
          </SelectField>
          {isPoolToBracket(f.format) && (
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Pool games per team" value={f.poolGames} onChange={(e) => setF({ ...f, poolGames: Number(e.target.value) })}>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </SelectField>
              <SelectField label="Teams in the bracket" value={f.advance} onChange={(e) => setF({ ...f, advance: e.target.value })}>
                <option value="">All teams</option>
                {[8, 4, 2].map((n) => <option key={n} value={n}>Top {n}</option>)}
              </SelectField>
            </div>
          )}
        </form>
      ) : (
        <div ref={top} tabIndex={-1} aria-label="Preview" role="region" className="space-y-5 outline-none">
          <FormError error={save.error ?? preview.error} />
          {!p ? <SkeletonList rows={2} /> : p.problem ? <Alert tone="danger" title={p.problem} /> : (
            <>
              <div>
                <p>{describe(p)}</p>
                <ul className="mt-2 text-sm text-ink-muted">
                  {p.days.map((x) => <li key={x.date}>{longDay(x.date)}: {plural(x.games, 'game')}, last start {formatEasternTime(x.lastStart)}</li>)}
                </ul>
              </div>
              {mustReplace && (
                <Alert tone="warn" title={`This replaces the current ${d.name} ${p.existing.brackets ? 'bracket' : 'games'}`}>
                  <p>{p.existing.isPublic ? 'It is already public, so the public schedule will change. Families keep seeing the current version until you publish the schedule again.' : 'The current draft, including any times and seeds you changed, will be deleted.'}</p>
                  <Checkbox className="mt-3" checked={replace} onChange={(e) => setReplace(e.target.checked)} label={`Yes, replace ${plural(p.existing.games, 'game')}`} />
                </Alert>
              )}
              {p.days.map((x) => (
                <section key={x.date}>
                  <h3 className="mb-1 font-bold">{longDay(x.date)}</h3>
                  <ul className="divide-y divide-line border-y border-line text-sm">
                    {p.games.filter((y) => easternDateKey(y.startsAt) === x.date).map((y) => (
                      <li key={`${y.fieldId}${y.startsAt}`} className="grid grid-cols-[5rem_1fr] gap-x-3 py-2 sm:grid-cols-[5rem_5rem_1fr_auto]">
                        <span className="tabular font-semibold">{formatEasternTime(y.startsAt)}</span>
                        <span>{multiVenue ? `${g.fields.find((z) => z.id === y.fieldId)?.venueName}: ` : ''}{y.fieldName}</span>
                        <span className="col-start-2 min-w-0 break-words sm:col-start-auto">{y.away} at {y.home}</span>
                        <span className="col-start-2 text-ink-muted sm:col-start-auto">{y.label}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <p className="text-sm text-ink-muted">Saving keeps this as a draft. Publish it from the schedule editor when it's ready.</p>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}

const hhmm = (m: number) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')}`;

function describe(d: GenerateResult) {
  const parts: string[] = [];
  if (d.poolGamesPerTeam) {
    const [min, max] = d.poolGamesPerTeam;
    const pools = d.pools.length === 1 ? `1 pool of ${d.pools[0]}` : `${d.pools.length} pools of ${[...new Set(d.pools)].sort().join(' or ')}`;
    parts.push(`${pools}, ${plural(d.poolGames, 'pool game')} (${min === max ? min : `${min} to ${max}`} per team)`);
  }
  if (d.bracketTeams) parts.push(`${d.bracketTeams}-team bracket, ${plural(d.bracketGames, 'game')}${d.consolationGames ? ` including ${d.consolationGames} consolation` : ''}`);
  return `${plural(d.games.length, 'game')} for ${plural(d.teams, 'team')}: ${parts.join('; ')}.`;
}
