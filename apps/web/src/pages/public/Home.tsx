import type { Paginated, PublicTournamentSummary } from '@fd/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Markdown } from '../../components/Markdown';
import { TournamentCard } from '../../components/TournamentCard';
import { EmptyState, ErrorState, LinkButton, SectionTitle, SkeletonList } from '../../components/ui';
import { api } from '../../lib/api';
import { formatCalendarDate, formatDateRange } from '../../lib/format';
import { useSeo } from '../../lib/seo';
import { siteImages } from '../../lib/site-images';

interface PageContent {
  published: boolean;
  title: string | null;
  body: string | null;
}

export default function Home() {
  useSeo({ description: 'Find and enter youth baseball tournaments in the North Carolina Triad. Schedules, scores, brackets and game-day updates.' });
  const upcoming = useQuery({ queryKey: ['tournaments', 'home'], queryFn: () => api<Paginated<PublicTournamentSummary>>('/tournaments?when=upcoming&pageSize=4') });
  const intro = useQuery({ queryKey: ['content', 'home_intro'], queryFn: () => api<PageContent>('/content/pages?key=home_intro') });
  const news = useQuery({ queryKey: ['news'], queryFn: () => api<{ slug: string; title: string; excerpt: string | null; publishedAt: string | null; isDemo: boolean }[]>('/content/news') });
  const parks = useQuery({ queryKey: ['facilities'], queryFn: () => api<{ slug: string; name: string; city: string | null; state: string | null; isDemo: boolean }[]>('/facilities') });
  const sponsors = useQuery({ queryKey: ['sponsors'], queryFn: () => api<{ id: string; name: string; websiteUrl: string | null }[]>('/content/sponsors') });

  // The list also holds events being played now and cancellations; the hero names the next one still ahead.
  const next = upcoming.data?.items.find((t) => t.status === 'published_open' || t.status === 'registration_closed');

  return (
    <>
      {/* Hero */}
      <section className="on-navy relative overflow-hidden bg-brand-navy text-white">
        {siteImages.hero && (
          <>
            <img src={siteImages.hero} alt="" className="absolute inset-0 size-full object-cover" fetchPriority="high" />
            <div className="absolute inset-0 bg-brand-navy-deep/75" aria-hidden />
          </>
        )}
        <div className="container-page relative grid items-center gap-12 py-10 sm:py-14 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div>
            <h1 className="max-w-3xl text-4xl font-bold uppercase leading-none sm:text-6xl">
              {intro.data?.published ? intro.data.title : 'Tournament baseball, run right.'}
            </h1>
            <div className="mt-4 max-w-xl text-base text-white/90 sm:text-lg">
              {intro.data?.published ? <Markdown className="!text-white/90 [&_p]:my-0">{intro.data.body}</Markdown> : <p>Weekend tournaments across the Triad. Clear schedules, live scores and brackets, and updates the moment plans change.</p>}
            </div>
            <div className="mt-6 flex flex-wrap gap-3">
              <LinkButton to="/tournaments" size="lg">
                Find a Tournament
              </LinkButton>
              <LinkButton to="/game-day" size="lg" className="!bg-transparent !text-white ring-1 ring-white/70 hover:!bg-white/10">
                This Weekend
              </LinkButton>
            </div>
          </div>
          {next && (
            <section aria-labelledby="next-heading" className="hidden border-l border-white/30 pl-8 lg:block">
              <p className="text-sm text-white/85">Next tournament</p>
              <h2 id="next-heading" className="mt-1 text-2xl font-bold">{next.title}</h2>
              <p className="mt-2 text-white/90">{formatDateRange(next.startsOn, next.endsOn)}</p>
              <p className="text-white/90">{next.venues.map((v) => v.name).join(', ') || next.region}</p>
              <Link to={`/tournaments/${next.slug}`} className="mt-4 inline-block font-semibold underline underline-offset-4">View tournament</Link>
            </section>
          )}
        </div>
      </section>

      {/* Upcoming */}
      <section className="container-page py-12" aria-labelledby="upcoming-heading">
        <SectionTitle
          id="upcoming-heading"
          action={
            <Link to="/tournaments" className="shrink-0 text-sm font-semibold text-brand-navy hover:underline">
              All tournaments
            </Link>
          }
        >
          Upcoming Tournaments
        </SectionTitle>
        {upcoming.isPending ? (
          <SkeletonList rows={3} />
        ) : upcoming.isError ? (
          <ErrorState error={upcoming.error} retry={() => upcoming.refetch()} />
        ) : upcoming.data.items.length === 0 ? (
          <EmptyState title="New events coming soon" action={<LinkButton to="/contact" variant="secondary">Contact us</LinkButton>}>
            The next season's schedule hasn't been announced yet. Check back soon or contact us to get on the list.
          </EmptyState>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {upcoming.data.items.map((t) => (
              <TournamentCard key={t.id} t={t} />
            ))}
          </div>
        )}
      </section>

      {/* Facilities + News */}
      <section className="container-page">
        <div className="grid gap-10 border-t border-line pt-12 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <SectionTitle action={<Link to="/facilities" className="shrink-0 text-sm font-semibold text-brand-navy hover:underline">View all facilities</Link>}>Ballparks</SectionTitle>
            {siteImages.ballparks && <img src={siteImages.ballparks} alt="" className="mb-4 h-40 w-full object-cover" loading="lazy" />}
            {parks.isPending ? (
              <SkeletonList rows={1} />
            ) : parks.isError ? (
              <ErrorState error={parks.error} retry={() => parks.refetch()} />
            ) : (
              <ul className="divide-y divide-line">
                {parks.data.filter((v) => !v.isDemo).map((v) => (
                  <li key={v.slug} className="py-4 first:pt-0">
                    <Link to={`/facilities/${v.slug}`} className="block font-bold text-ink hover:text-brand-navy hover:underline">
                      {v.name}
                    </Link>
                    <p className="mt-0.5 text-sm text-ink-muted">{[v.city, v.state].filter(Boolean).join(', ')}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="lg:col-span-3">
            <SectionTitle action={<Link to="/news" className="shrink-0 text-sm font-semibold text-brand-navy hover:underline">All news</Link>}>News & Announcements</SectionTitle>
            {news.isPending ? (
              <SkeletonList rows={2} />
            ) : news.isError ? (
              <ErrorState error={news.error} retry={() => news.refetch()} />
            ) : news.data.length === 0 ? (
              <EmptyState title="No news yet">Announcements will appear here.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {news.data.slice(0, 4).map((n) => (
                  <li key={n.slug} className="py-4 first:pt-0">
                    <Link to={`/news/${n.slug}`} className="block font-bold text-ink hover:text-brand-navy hover:underline">
                      {n.title}
                    </Link>
                    {n.publishedAt && <p className="mt-0.5 text-sm text-ink-subtle">{formatCalendarDate(n.publishedAt.slice(0, 10))}</p>}
                    {n.excerpt && <p className="mt-1 line-clamp-2 text-sm text-ink-muted">{n.excerpt}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Sponsors: only owner-approved, published partners appear */}
      {sponsors.data && sponsors.data.length > 0 && (
        <section className="container-page pt-12" aria-labelledby="sponsor-heading">
          <div className="border-t border-line pt-12">
            <SectionTitle id="sponsor-heading">Our Partners</SectionTitle>
            <ul className="flex flex-wrap items-center gap-x-10 gap-y-4">
              {sponsors.data.map((s) => (
                <li key={s.id} className="text-lg font-bold text-ink-muted">
                  {s.websiteUrl ? (
                    <a href={s.websiteUrl} target="_blank" rel="noopener noreferrer" className="hover:text-brand-navy">
                      {s.name}
                    </a>
                  ) : (
                    s.name
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </>
  );
}
