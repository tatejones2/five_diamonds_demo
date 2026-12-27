import type { HomepagePhoto } from '@fd/shared';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useEffect, useReducer, useRef, useState, type PointerEvent } from 'react';
import { FullLogo } from './brand';
import { cx } from './ui';

const INTERVAL_MS = 6000;
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Full-width frame: 4:3 on phones, 21:9 above, shorter on low screens so the next section still shows. */
const frame = 'relative w-full overflow-hidden aspect-[4/3] md:aspect-[21/9] max-h-[max(15rem,calc(100svh-12rem))]';
const control = 'flex size-11 items-center justify-center rounded-full text-ink hover:bg-brand-sky-soft';

const useReducedMotion = () => {
  const [query] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)'));
  const [reduced, setReduced] = useState(query.matches);
  useEffect(() => {
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [query]);
  return reduced;
};

const usePageHidden = () => {
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return hidden;
};

/** `photos` is undefined while loading. Photos that fail to load are skipped. */
export function PhotoSlideshow({ photos }: { photos: HomepagePhoto[] | undefined }) {
  const [failed, addFailed] = useReducer((list: string[], id: string) => [...list, id], []);
  if (!photos) return <div className={cx(frame, 'bg-surface-alt')} />;
  const usable = photos.filter((p) => !failed.includes(p.id));
  if (!usable.length) {
    return (
      <div className={cx(frame, 'flex items-center justify-center bg-brand-sky')}>
        <span className="rounded-lg bg-surface p-4"><FullLogo className="h-40 sm:h-64" /></span>
      </div>
    );
  }
  return <Slides photos={usable} onFail={addFailed} />;
}

function Slides({ photos, onFail }: { photos: HomepagePhoto[]; onFail: (id: string) => void }) {
  const n = photos.length;
  // `pos` counts on without limit, so going from the last photo to the first keeps sliding the same way.
  // `from` is where the last move started: the photos in between have to be there to slide past.
  const [{ pos, from, animate }, setMove] = useState({ pos: 0, from: 0, animate: true });
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [firstLoaded, setFirstLoaded] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const reduced = useReducedMotion();
  const hidden = usePageHidden();
  const index = mod(pos, n);
  const running = n > 1 && !reduced && !paused && !hovered && !focused && !hidden && drag === null;

  const go = (by: number) => setMove((m) => ({ pos: m.pos + by, from: m.pos, animate: true }));
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => go(1), INTERVAL_MS);
    return () => clearTimeout(t);
  }, [running, pos]);

  const fail = (id: string) => {
    // Stay on the same photo once the broken one is gone from the list.
    setMove((m) => {
      const at = mod(m.pos, n);
      const broken = photos.findIndex((p) => p.id === id);
      const next = broken < at ? at - 1 : at === n - 1 && broken === at ? 0 : at;
      return { pos: next, from: next, animate: false };
    });
    onFail(id);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (n > 1 && e.pointerType !== 'mouse' && e.isPrimary) touch.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!touch.current || !e.isPrimary) return;
    const dx = e.clientX - touch.current.x;
    if (drag === null && (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - touch.current.y))) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(dx);
  };
  const endTouch = (e: PointerEvent<HTMLDivElement>) => {
    if (drag !== null && e.type === 'pointerup' && Math.abs(drag) > Math.min(80, e.currentTarget.clientWidth * 0.15)) go(drag < 0 ? 1 : -1);
    touch.current = null;
    setDrag(null);
  };

  // Neighbors load after the first photo, so it isn't slowed down.
  const [lo, hi] = n > 1 && firstLoaded ? [Math.min(from, pos) - 1, Math.max(from, pos) + 1] : [pos, pos];
  const slides = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

  return (
    <section
      aria-label="Tournament photos"
      aria-roledescription="carousel"
      className={cx(frame, 'bg-surface-alt')}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setHovered(true)}
      onPointerLeave={(e) => e.pointerType === 'mouse' && setHovered(false)}
      onFocus={(e) => setFocused(e.target.matches(':focus-visible'))}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
    >
      {/* pan-y: the browser keeps vertical scrolling and pinch zoom; sideways swipes come here. */}
      <div className="absolute inset-0 touch-pan-y touch-pinch-zoom" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endTouch} onPointerCancel={endTouch}>
        <div
          aria-live={running ? 'off' : 'polite'}
          className={cx('absolute inset-0', animate && drag === null && 'transition-transform duration-500 ease-out motion-reduce:transition-none')}
          style={{ transform: `translateX(calc(${-pos * 100}% + ${drag ?? 0}px))` }}
        >
          {slides.map((k) => {
            const p = photos[mod(k, n)]!;
            const shown = k === pos;
            return (
              <img
                key={`${k}-${p.id}`}
                src={p.sizes.at(-1)!.url}
                srcSet={p.sizes.map((s) => `${s.url} ${s.width}w`).join(', ')}
                // A 4:3 phone frame can show a wide photo at more than the screen's width.
                sizes="(min-width: 768px) 100vw, 135vw"
                alt={shown ? p.altText : ''}
                aria-hidden={!shown || undefined}
                draggable={false}
                fetchPriority={k === 0 ? 'high' : 'low'}
                decoding="async"
                onLoad={() => setFirstLoaded(true)}
                onError={() => fail(p.id)}
                className="absolute inset-y-0 size-full object-cover"
                style={{ left: `${k * 100}%`, objectPosition: `${p.focusX}% ${p.focusY}%` }}
              />
            );
          })}
        </div>
      </div>
      {n > 1 && (
        <>
          <p aria-live={running ? 'off' : 'polite'} className="sr-only">Photo {index + 1} of {n}</p>
          <div className="absolute inset-x-0 bottom-2 flex justify-center md:bottom-4">
            <div className="flex items-center rounded-full border-2 border-ink bg-surface px-1">
              <button type="button" aria-label="Previous photo" onClick={() => go(-1)} className={control}>
                <ChevronLeft className="size-6" aria-hidden />
              </button>
              {!reduced && (
                <button type="button" aria-label={paused ? 'Play slideshow' : 'Pause slideshow'} onClick={() => setPaused(!paused)} className={control}>
                  {paused ? <Play className="size-5" aria-hidden /> : <Pause className="size-5" aria-hidden />}
                </button>
              )}
              <button type="button" aria-label="Next photo" onClick={() => go(1)} className={control}>
                <ChevronRight className="size-6" aria-hidden />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
