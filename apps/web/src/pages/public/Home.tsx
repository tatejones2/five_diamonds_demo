import type { HomepagePhoto, Paginated, PublicTournamentSummary } from '@fd/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { FacebookFeed, FacebookLink } from '../../components/FacebookFeed';
import { PhotoSlideshow } from '../../components/PhotoSlideshow';
import { TournamentCard } from '../../components/TournamentCard';
import { EmptyState, ErrorState, LinkButton, SectionTitle, SkeletonList } from '../../components/ui';
import { api } from '../../lib/api';
import { formatCalendarDate } from '../../lib/format';
import { useSeo } from '../../lib/seo';
import { siteImages } from '../../lib/site-images';

export default function Home() {
  useSeo({ description: 'Find and enter youth baseball tournaments in the North Carolina Triad. Schedules, scores, brackets and game-day updates.' });
  const upcoming = useQuery({ queryKey: ['tournaments', 'home'], queryFn: () => api<Paginated<PublicTournamentSummary>>('/tournaments?when=upcoming&pageSize=3') });
  const photos = useQuery({ queryKey: ['homepage-photos'], queryFn: () => api<HomepagePhoto[]>('/homepage-photos') });
  const news = useQuery({ queryKey: ['news'], queryFn: () => api<{ slug: string; title: string; excerpt: string | null; publishedAt: string | null; isDemo: boolean }[]>('/content/news') });
  const parks = useQuery({ queryKey: ['facilities'], queryFn: () => api<{ slug: string; name: string; city: string | null; state: string | null; isDemo: boolean }[]>('/facilities') });
  const sponsors = useQuery({ queryKey: ['sponsors'], queryFn: () => api<{ id: string; name: string; websiteUrl: string | null }[]>('/content/sponsors') });

  return (
    <>
      <h1 className="sr-only">5 Diamonds Tournament Baseball - youth baseball tournaments in the North Carolina Triad</h1>
      <PhotoSlideshow photos={photos.isError ? [] : photos.data} />

      {/* Upcoming + Facebook */}
      <div className="container-page grid gap-10 py-12 lg:grid-cols-3">
        <section className="min-w-0 lg:col-span-2" aria-labelledby="upcoming-heading">
          <SectionTitle
            id="upcoming-heading"
            action={
              <Link to="/tournaments" className="shrink-0 text-sm font-semibold text-brand-sky-ink hover:underline">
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
            <div className="grid gap-4">
              {upcoming.data.items.map((t) => (
                <TournamentCard key={t.id} t={t} />
              ))}
            </div>
          )}
        </section>
        <section className="min-w-0" aria-labelledby="facebook-heading">
          <SectionTitle id="facebook-heading" action={<FacebookLink />}>Latest Posts</SectionTitle>
          <FacebookFeed />
        </section>
      </div>

      {/* Facilities + News */}
      <section className="container-page">
        <div className="grid gap-10 border-t border-line pt-12 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <SectionTitle action={<Link to="/facilities" className="shrink-0 text-sm font-semibold text-brand-sky-ink hover:underline">View all facilities</Link>}>Ballparks</SectionTitle>
            {siteImages.ballparks && <img src={siteImages.ballparks} alt="" className="mb-4 h-40 w-full object-cover" loading="lazy" />}
            {parks.isPending ? (
              <SkeletonList rows={1} />
            ) : parks.isError ? (
              <ErrorState error={parks.error} retry={() => parks.refetch()} />
            ) : (
              <ul className="divide-y divide-line">
                {parks.data.filter((v) => !v.isDemo).map((v) => (
                  <li key={v.slug} className="py-4 first:pt-0">
                    <Link to={`/facilities/${v.slug}`} className="block font-bold text-ink hover:text-brand-sky-ink hover:underline">
                      {v.name}
                    </Link>
                    <p className="mt-0.5 text-sm text-ink-muted">{[v.city, v.state].filter(Boolean).join(', ')}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="lg:col-span-3">
            <SectionTitle action={<Link to="/news" className="shrink-0 text-sm font-semibold text-brand-sky-ink hover:underline">All news</Link>}>News & Announcements</SectionTitle>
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
                    <Link to={`/news/${n.slug}`} className="block font-bold text-ink hover:text-brand-sky-ink hover:underline">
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
                    <a href={s.websiteUrl} target="_blank" rel="noopener noreferrer" className="hover:text-brand-sky-ink">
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
