import type { PublicAnnouncement, PublicBracket, PublicGame, PublicSchedule, PublicStandingsDivision, PublicTeamPage, PublicTeamRef, PublicTournamentDetail } from '@fd/shared';
import { ageRangeLabel, formatFee } from '@fd/shared';
import { queryOptions, usePrefetchQuery, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, MapPin, RefreshCw } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useMatch, useOutletContext, useParams, useSearchParams } from 'react-router';
import { AlertBanner } from '../../components/alerts';
import { BracketView } from '../../components/Bracket';
import { GameCard } from '../../components/GameCard';
import { NextGame } from '../../components/NextGame';
import { Markdown } from '../../components/Markdown';
import { StandingsPool } from '../../components/Standings';
import { TournamentBadges } from '../../components/status';
import { Alert, Badge, Button, cx, DemoTag, EmptyState, ErrorState, LinkButton, SectionTitle, SelectField, Skeleton, SkeletonList } from '../../components/ui';
import { api } from '../../lib/api';
import { easternDateKey, formatDateRange, formatEasternLongDay, formatEasternStamp, relativeTime } from '../../lib/format';
import { useMe } from '../../lib/auth';
import { useSeo } from '../../lib/seo';

const GenerateBrackets = lazy(() => import('../admin/GenerateBrackets'));

const POLL = 30_000;

export function useTournament(slug: string) {
  return useQuery({ queryKey: ['tournament', slug], queryFn: () => api<PublicTournamentDetail>(`/tournaments/${slug}`), refetchInterval: POLL });
}

const tabs = [
  { to: '', label: 'Overview', end: true },
  { to: 'schedule', label: 'Schedule' },
  { to: 'scores', label: 'Scores' },
  { to: 'brackets', label: 'Brackets' },
  { to: 'standings', label: 'Standings' },
  { to: 'teams', label: 'Teams' },
  { to: 'updates', label: 'Updates' },
];

/** Section tabs. On narrow screens the row scrolls sideways, and an edge fades while tabs are hidden past it. */
function TabBar() {
  const ref = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const [more, setMore] = useState({ left: false, right: false });
  const measure = () => {
    const el = ref.current;
    if (el) setMore({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  };
  useEffect(() => {
    const el = ref.current!;
    const center = () => {
      const current = el.querySelector<HTMLElement>('[aria-current="page"]');
      if (current) el.scrollLeft = current.offsetLeft - (el.clientWidth - current.offsetWidth) / 2;
      measure();
    };
    // Also runs once on load, and again when the late-loading font or a rotation changes the widths.
    const ro = new ResizeObserver(center);
    ro.observe(el);
    for (const tab of el.children) ro.observe(tab);
    return () => ro.disconnect();
  }, [pathname]);
  const mask = `linear-gradient(to right, ${more.left ? 'transparent, #000 2.5rem' : '#000'}, ${more.right ? '#000 calc(100% - 2.5rem), transparent' : '#000'})`;
  return (
    <nav ref={ref} onScroll={measure} aria-label="Tournament sections" style={more.left || more.right ? { maskImage: mask, WebkitMaskImage: mask } : undefined} className="container-page relative -mb-px flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => (
        <NavLink key={tab.label} to={tab.to} end={tab.end} className={({ isActive }) => cx('whitespace-nowrap border-b-2 px-3 py-3.5 text-sm font-semibold focus-visible:outline-offset-[-3px]', isActive ? 'border-brand-flame text-ink' : 'border-transparent text-ink-muted hover:text-ink')}>
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function TournamentLayout() {
  const { slug = '' } = useParams();
  const t = useTournament(slug);
  const onTeamPage = !!useMatch('/tournaments/:slug/teams/:teamId'); // players' names stay out of search engines
  usePrefetchQuery(scheduleQuery(slug)); // alongside the tournament, so the Overview doesn't wait for one then the other
  useSeo({ title: t.data?.title, description: t.data?.summary ?? undefined, noindex: onTeamPage });

  if (t.isPending)
    return (
      <div className="container-page py-10">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="mt-4 h-6 w-1/3" />
        <SkeletonList rows={3} />
      </div>
    );
  if (t.isError)
    return (
      <div className="container-page py-10">
        <ErrorState error={t.error} retry={() => t.refetch()} />
      </div>
    );
  const d = t.data;
  return (
    <>
      <section className="bg-brand-sky text-ink">
        <div className="container-page py-6 sm:py-12">
          <nav aria-label="Breadcrumb" className="text-sm">
            <Link to="/tournaments" className="hover:underline">
              Tournaments
            </Link>{' '}
            / <span aria-current="page">{d.title}</span>
          </nav>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <TournamentBadges {...d} waitlist={d.divisions.some((x) => x.waitlistAvailable)} />
            {d.isDemo && <DemoTag className="!border-ink !text-ink" />}
          </div>
          <h1 className="mt-2 text-3xl font-bold uppercase leading-tight sm:mt-3 sm:text-5xl">{d.title}</h1>
          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm sm:mt-3 sm:text-base">
            <span>{formatDateRange(d.startsOn, d.endsOn)}</span>
            {(d.venues.length > 0 || d.region) && (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4 shrink-0" aria-hidden /> {d.venues.map((v) => v.name).join(' · ') || d.region}
              </span>
            )}
            {d.ageLabels.length > 0 && (
              <span>{ageRangeLabel(d.ageLabels)}</span>
            )}
          </div>
          {d.registrationState === 'open' && (
            <div className="mt-6">
              <LinkButton to={`/tournaments/${d.slug}/register`} size="lg" className="border-2 border-ink">
                Register a Team
              </LinkButton>
            </div>
          )}
        </div>
      </section>
      <div className="sticky top-16 z-20 border-b border-line bg-surface">
        <TabBar />
      </div>
      <div className="container-page py-8">
        {d.status === 'canceled' && <Alert tone="danger" title="This tournament has been canceled" className="mb-6" />}
        {d.activeAlerts.length > 0 && (
          <div className="mb-6 space-y-2">
            {d.activeAlerts.map((a) => (
              <AlertBanner key={a.id} a={a} />
            ))}
          </div>
        )}
        <Outlet context={d} />
      </div>
    </>
  );
}

const useT = () => useOutletContext<PublicTournamentDetail>();

/** Empty tab. "Coming soon" wording only makes sense while the event is still ahead or being played. */
function NothingHere({ what, title, children }: { what: string; title: string; children?: ReactNode }) {
  const t = useT();
  if (t.status === 'canceled') return <EmptyState title={`No ${what}`}>This event will not be played.</EmptyState>;
  if (t.status === 'completed') return <EmptyState title={`No ${what}`}>None were posted for this event.</EmptyState>;
  return <EmptyState title={title}>{children}</EmptyState>;
}

export function TournamentOverview() {
  const t = useT();
  const s = useSchedule(t.slug);
  const formats = t.divisions.filter((d) => d.gameFormat);
  const sameFormat = formats.length === t.divisions.length && new Set(formats.map((d) => d.gameFormat)).size === 1;
  // Its height isn't known until the games arrive, so hold the page for the first try rather than let it jump.
  if (t.schedulePublishedAt && s.isPending && !s.failureCount && !s.errorUpdateCount) return <SkeletonList rows={4} />;
  return (
    <div className="grid gap-x-8 gap-y-8 lg:grid-cols-3 lg:grid-rows-[auto_1fr] lg:gap-y-0">
      <div className="lg:col-start-3 lg:row-start-2 lg:border-l lg:border-line lg:pl-8 lg:pt-8">
        <NextGame t={t} schedule={s} />
      </div>
      <div className="space-y-8 lg:col-span-2 lg:row-span-2 lg:row-start-1">
        {t.description && (
          <section>
            <SectionTitle>About this event</SectionTitle>
            <Markdown>{t.description}</Markdown>
          </section>
        )}
        <section aria-labelledby="divisions-h">
          <SectionTitle id="divisions-h">Divisions</SectionTitle>
          {t.divisions.length === 0 ? (
            <NothingHere what="divisions" title="Divisions coming soon" />
          ) : (
            <ul className="divide-y divide-line border-y border-line">
              {t.divisions.map((d) => (
                <li key={d.id} className="py-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold">{d.name}</h3>
                      <p className="text-sm text-ink-muted">
                        {[d.ageLabel !== d.name && d.ageLabel, d.classification, (d.teamsEntered > 0 || t.registrationState !== 'not_yet_open') && `${d.teamsEntered} ${d.teamsEntered === 1 ? 'team' : 'teams'} entered`].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      {d.entryFeeCents !== null && (
                        <p className="tabular text-lg font-bold">
                          {formatFee(d.entryFeeCents)} <span className="text-sm font-normal text-ink-muted">per team</span>
                        </p>
                      )}
                      {d.spotsRemaining !== null &&
                        (d.isFull ? (
                          <Badge tone={d.waitlistAvailable ? 'warn' : 'danger'}>{d.waitlistAvailable ? 'Waitlist' : 'Full'}</Badge>
                        ) : (
                          <Badge tone="ok">
                            {d.spotsRemaining} of {d.capacity} spots left
                          </Badge>
                        ))}
                    </div>
                  </div>
                  {d.rulesText && (
                    <details className="mt-3 text-sm">
                      <summary className="cursor-pointer font-semibold text-brand-sky-ink">Division rules</summary>
                      <Markdown className="mt-2 text-sm">{d.rulesText}</Markdown>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        {t.rulesText && (
          <section>
            <SectionTitle>Event rules</SectionTitle>
            <Markdown>{t.rulesText}</Markdown>
          </section>
        )}
      </div>
      <aside className="space-y-8 border-t border-line pt-8 lg:col-start-3 lg:row-start-1 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
        <section>
          <h2 className="text-lg font-bold">Key details</h2>
          <dl className="mt-3 space-y-3 text-sm">
            <Detail label="Dates">{formatDateRange(t.startsOn, t.endsOn)}</Detail>
            {t.feeRange && <Detail label="Entry fee">{t.feeRange} per team, by division</Detail>}
            {t.feeInfo && <Detail label={t.feeRange ? 'Fee details' : 'Entry fee'}>{t.feeInfo}</Detail>}
            {t.gameGuarantee && <Detail label="Game guarantee">{t.gameGuarantee}</Detail>}
            {formats.length > 0 && (
              <Detail label="Format">{sameFormat ? formats[0]!.gameFormat : formats.map((d) => <span key={d.id} className="block">{d.name}: {d.gameFormat}</span>)}</Detail>
            )}
            {t.ageCutoff && <Detail label="Age cutoff">{t.ageCutoff}</Detail>}
            {t.registrationOpensAt && <Detail label="Registration opens">{formatEasternStamp(t.registrationOpensAt)}</Detail>}
            {t.registrationClosesAt && <Detail label="Registration closes">{formatEasternStamp(t.registrationClosesAt)}</Detail>}
            {t.rosterLocksAt && <Detail label="Roster deadline">{formatEasternStamp(t.rosterLocksAt)}</Detail>}
            {t.refundPolicyUrl && (
              <Detail label="Refunds & withdrawals">
                <a href={t.refundPolicyUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-sky-ink underline">
                  Policy <ExternalLink className="size-3.5" aria-hidden />
                </a>
              </Detail>
            )}
            {t.operationalContacts && <Detail label="Event contact">{t.operationalContacts}</Detail>}
          </dl>
        </section>
        {t.venues.length > 0 && (
          <section>
            <h2 className="text-lg font-bold">Venues</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {t.venues.map((v) => (
                <li key={v.id}>
                  <Link to={`/facilities/${v.slug}`} className="font-semibold text-brand-sky-ink hover:underline">
                    {v.name}
                  </Link>
                  {v.city && (
                    <span className="text-ink-muted">
                      {' '}
                      · {v.city}
                      {v.state ? `, ${v.state}` : ''}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="grid grid-cols-2 gap-2">
          <LinkButton to="schedule" variant="secondary">
            Schedule
          </LinkButton>
          <LinkButton to="brackets" variant="secondary">
            Brackets
          </LinkButton>
        </div>
      </aside>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-ink-subtle">{label}</dt>
      <dd className="mt-0.5 font-medium text-ink">{children}</dd>
    </div>
  );
}

// ---- Schedule / scores -------------------------------------------------------------------------

const scheduleQuery = (slug: string) => queryOptions({ queryKey: ['schedule', slug], queryFn: () => api<PublicSchedule>(`/tournaments/${slug}/games`) });
const useSchedule = (slug: string) => useQuery({ ...scheduleQuery(slug), refetchInterval: POLL, refetchOnWindowFocus: true });

function UpdatedLine({ at, fetching, refetch, publishedAt }: { at: number; fetching: boolean; refetch: () => void; publishedAt: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-subtle">
      {publishedAt && <span>Schedule published {formatEasternStamp(publishedAt)}</span>}
      <span aria-live="polite">Checked {relativeTime(new Date(at).toISOString())}</span>
      <button type="button" onClick={refetch} className="inline-flex items-center gap-1 font-semibold text-brand-sky-ink hover:underline" disabled={fetching}>
        <RefreshCw className={cx('size-3.5', fetching && 'animate-spin')} aria-hidden /> Refresh
      </button>
    </div>
  );
}

export function TournamentSchedule({ scoresOnly }: { scoresOnly?: boolean }) {
  const t = useT();
  const s = useSchedule(t.slug);
  const [params, setParams] = useSearchParams();
  const division = params.get('division') ?? '';
  const team = params.get('team') ?? '';
  const field = params.get('field') ?? '';
  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v);
    else n.delete(k);
    setParams(n, { replace: true });
  };
  const affected = new Set(t.activeAlerts.flatMap((a) => a.affectedGameIds));

  const all = s.data?.games ?? [];
  const teams = useMemo(() => {
    const m = new Map<string, PublicTeamRef>();
    for (const g of all) for (const x of [g.home, g.away]) if (x) m.set(x.id, x);
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [all]);
  const fieldsList = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of all) if (g.field) m.set(g.field.id, `${g.field.venueName} · ${g.field.name}`);
    return [...m.entries()];
  }, [all]);
  let games = all.filter((g) => (!division || g.divisionId === division) && (!team || g.home?.id === team || g.away?.id === team) && (!field || g.field?.id === field));
  if (scoresOnly) games = games.filter((g) => g.status === 'final' || g.status === 'in_progress' || g.status === 'suspended').reverse();
  const days = [...new Set(games.map((g) => (g.startsAt ? easternDateKey(g.startsAt) : 'tbd')))];
  const [day, setDay] = useState<string | null>(null);
  const today = easternDateKey(new Date());
  const { hash } = useLocation();
  const linked = games.find((g) => `#game-${g.id}` === hash);
  useEffect(() => {
    if (linked) document.getElementById(`game-${linked.id}`)?.scrollIntoView();
  }, [linked?.id]);
  const activeDay = day ?? (linked && (linked.startsAt ? easternDateKey(linked.startsAt) : 'tbd')) ?? (days.includes(today) ? today : days[0]) ?? null;
  const visible = scoresOnly ? games : games.filter((g) => (g.startsAt ? easternDateKey(g.startsAt) : 'tbd') === activeDay);

  if (s.isPending) return <SkeletonList rows={4} />;
  if (s.isError) return <ErrorState error={s.error} retry={() => s.refetch()} />;
  if (!s.data.publishedAt && all.length === 0) {
    return (
      <NothingHere what={scoresOnly ? 'results' : 'game times'} title="Schedule not announced yet">
        The tournament director hasn't published game times. Check back closer to the event{t.registrationState === 'open' ? ', or register your team now' : ''}.
      </NothingHere>
    );
  }

  return (
    <div>
      <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <SectionTitle>{scoresOnly ? 'Scores & Results' : 'Schedule'}</SectionTitle>
        <UpdatedLine at={s.dataUpdatedAt} fetching={s.isFetching} refetch={() => s.refetch()} publishedAt={s.data.publishedAt} />
      </div>
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <SelectField label="Division" value={division} onChange={(e) => set('division', e.target.value)}>
          <option value="">All divisions</option>
          {t.divisions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Team" value={team} onChange={(e) => set('team', e.target.value)}>
          <option value="">All teams</option>
          {teams.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </SelectField>
        <SelectField label="Field" value={field} onChange={(e) => set('field', e.target.value)}>
          <option value="">All fields</option>
          {fieldsList.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </SelectField>
      </div>
      {!scoresOnly && days.length > 1 && (
        <div role="tablist" aria-label="Day" className="mb-5 flex gap-2 overflow-x-auto">
          {days.map((d) => (
            <button key={d} role="tab" type="button" aria-selected={d === activeDay} onClick={() => setDay(d)} className={cx('whitespace-nowrap rounded border px-4 py-2 text-sm font-semibold', d === activeDay ? 'border-brand-sky bg-brand-sky text-ink' : 'border-line text-ink-muted hover:border-brand-sky hover:text-ink')}>
              {d === 'tbd' ? 'Time TBD' : formatEasternLongDay(`${d}T16:00:00Z`).replace(/, \d{4}$/, '')}
            </button>
          ))}
        </div>
      )}
      {visible.length === 0 ? (
        scoresOnly ? <NothingHere what="results" title="No results yet">Scores appear here as staff finalize games.</NothingHere> : <EmptyState title="No games match these filters">Try clearing a filter.</EmptyState>
      ) : (
        <>
          {!scoresOnly && activeDay && activeDay !== 'tbd' && <h3 className="mb-3 text-lg font-bold">{formatEasternLongDay(`${activeDay}T16:00:00Z`)}</h3>}
          <ul className="divide-y divide-line border-y border-line">
            {visible.map((g: PublicGame) => (
              <li key={g.id} id={`game-${g.id}`} className={cx('scroll-mt-12', g === linked && 'bg-brand-sky-soft')}>
                <GameCard g={g} highlightTeamId={team || undefined} affected={affected.has(g.id)} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export const TournamentScores = () => <TournamentSchedule scoresOnly />;

export function TournamentBrackets() {
  const t = useT();
  const me = useMe();
  return (
    <>
      {me.data?.roles.some((r) => r.role === 'super_admin') && (
        <Suspense fallback={null}>
          <GenerateBrackets key={t.id} tournamentId={t.id} />
        </Suspense>
      )}
      <BracketList />
    </>
  );
}

function BracketList() {
  const t = useT();
  const q = useQuery({ queryKey: ['brackets', t.slug], queryFn: () => api<PublicBracket[]>(`/tournaments/${t.slug}/brackets`), refetchInterval: POLL });
  if (q.isPending) return <SkeletonList rows={2} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.data.length === 0)
    return (
      <NothingHere what="brackets" title="Brackets not published yet">
        Playoff brackets appear here once seeding is set by the tournament director.
      </NothingHere>
    );
  return (
    <div className="space-y-10">
      {q.data.map((b) => (
        <section key={b.id} aria-labelledby={`b-${b.id}`}>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id={`b-${b.id}`} className="font-display text-2xl font-semibold uppercase">
                {b.name}
              </h2>
            </div>
            <p className="text-sm text-ink-subtle">{b.divisionName} · Updated {formatEasternStamp(b.updatedAt)}</p>
          </div>
          <BracketView b={b} />
        </section>
      ))}
    </div>
  );
}

export function TournamentStandings() {
  const t = useT();
  const q = useQuery({ queryKey: ['standings', t.slug], queryFn: () => api<PublicStandingsDivision[]>(`/tournaments/${t.slug}/standings`), refetchInterval: POLL });
  if (q.isPending) return <SkeletonList rows={2} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.data.length === 0) return <NothingHere what="standings" title="No pool play results yet">Standings are calculated from final pool-play games.</NothingHere>;
  return (
    <div className="space-y-10">
      {q.data.map((d) => (
        <section key={d.divisionId}>
          <SectionTitle>{d.divisionName}</SectionTitle>
          <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
            {d.pools.map((p) => (
              <StandingsPool key={p.poolLabel ?? 'all'} pool={p} divisionName={d.divisionName} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function TournamentTeams() {
  const t = useT();
  const q = useQuery({ queryKey: ['teams', t.slug], queryFn: () => api<{ visible: boolean; divisions: { id: string; name: string; teams: PublicTeamRef[]; confirmedCount: number }[] }>(`/tournaments/${t.slug}/teams`) });
  if (q.isPending) return <SkeletonList rows={2} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data.visible) return <EmptyState title="Team list not public">The organizers have chosen not to publish registered team names for this event.</EmptyState>;
  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-2">
      {q.data.divisions.map((d) => (
        <section key={d.id}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold">{d.name}</h2>
            <Badge>{d.confirmedCount} confirmed</Badge>
          </div>
          {d.teams.length === 0 ? (
            <p className="mt-3 text-sm text-ink-muted">{t.status === 'canceled' || t.status === 'completed' ? 'No confirmed teams.' : 'No confirmed teams yet.'}</p>
          ) : (
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {d.teams.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 text-sm">
                  <Link to={x.id} className="min-w-0 flex-1 break-words py-3 font-semibold text-brand-sky-ink hover:underline">{x.name}</Link>
                  {x.city && (
                    <span className="text-ink-muted">
                      {x.city}
                      {x.state ? `, ${x.state}` : ''}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

/** One team's roster. Only linked from its tournament's Teams tab. */
export function TournamentTeam() {
  const t = useT();
  const { teamId = '' } = useParams();
  const q = useQuery({ queryKey: ['team', t.slug, teamId], queryFn: () => api<PublicTeamPage>(`/tournaments/${t.slug}/teams/${teamId}`) });
  return (
    <div className="max-w-2xl">
      <Link to={`/tournaments/${t.slug}/teams`} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-sky-ink hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> All teams
      </Link>
      {q.isPending ? (
        <SkeletonList rows={2} />
      ) : q.isError ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : (
        <>
          <h2 className="mt-2 break-words text-2xl font-bold">{q.data.name}</h2>
          <p className="mt-1 text-sm text-ink-muted">{[q.data.divisions.join(', '), [q.data.city, q.data.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p>
          {q.data.roster.length === 0 ? (
            <p className="mt-6 text-sm text-ink-muted">No roster yet.</p>
          ) : (
            <table className="mt-6 w-full text-left text-sm">
              <caption className="sr-only">{q.data.name} roster</caption>
              <thead className="border-b border-line text-xs text-ink-muted">
                <tr>
                  <th scope="col" className="w-20 py-2 font-semibold">Jersey</th>
                  <th scope="col" className="py-2 font-semibold">Player</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {q.data.roster.map((p, i) => (
                  <tr key={i}>
                    <td className="tabular py-2.5 align-top">{p.jerseyNumber}</td>
                    <td className="break-words py-2.5">{p.playerName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

export function TournamentUpdates() {
  const t = useT();
  const q = useQuery({ queryKey: ['announcements', t.slug], queryFn: () => api<{ active: PublicAnnouncement[]; history: PublicAnnouncement[] }>(`/tournaments/${t.slug}/announcements`), refetchInterval: POLL });
  if (q.isPending) return <SkeletonList rows={2} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (q.data.history.length === 0) return <NothingHere what="updates" title="No updates">Weather delays, field changes and other notices will be posted here.</NothingHere>;
  return (
    <div className="max-w-3xl">
      <SectionTitle>Updates & notices</SectionTitle>
      <ol className="space-y-4">
        {q.data.history.map((a) => (
          <li key={a.id}>
            <AlertBanner a={a} />
            {a.status === 'all_clear' && (
              <div className="mt-2 rounded-lg border border-ok/30 bg-ok-soft px-4 py-2 text-sm text-ink">
                <span className="font-semibold text-ok">All clear:</span> {a.allClearMessage}
              </div>
            )}
          </li>
        ))}
      </ol>
      <p className="mt-6 text-xs text-ink-subtle">Times are Eastern. This page refreshes automatically every 30 seconds.</p>
      <Button variant="ghost" size="sm" onClick={() => q.refetch()} className="mt-2">
        <RefreshCw className="size-4" aria-hidden /> Refresh now
      </Button>
    </div>
  );
}
