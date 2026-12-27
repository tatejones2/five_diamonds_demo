import { useLayoutEffect, useRef, useState } from 'react';

const PAGE = 'https://www.facebook.com/5diamondstournamentbaseball';

/** As tall as the three tournament cards beside it. */
const HEIGHT = 616;

/**
 * Facebook's own Page box, in a frame so none of its code runs on our page. Loads when scrolled near.
 * shortcut: its width is set once; it catches up on the next page load if the window is resized.
 */
export function FacebookFeed() {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  // Facebook draws the box 180 to 500 pixels wide and has to be told which.
  useLayoutEffect(() => setWidth(Math.min(500, Math.max(180, Math.floor(box.current!.clientWidth)))), []);
  const query = new URLSearchParams({ href: PAGE, tabs: 'timeline', width: String(width), height: String(HEIGHT), small_header: 'true', adapt_container_width: 'true', hide_cover: 'true', show_facepile: 'false' });
  return (
    <div ref={box} style={{ height: HEIGHT }}>
      {width > 0 && <iframe title="Recent Facebook posts from 5 Diamonds Tournament Baseball" src={`https://www.facebook.com/plugins/page.php?${query}`} width={width} height={HEIGHT} loading="lazy" className="mx-auto block max-w-full border-0" />}
    </div>
  );
}

export const FacebookLink = () => (
  <a href={PAGE} target="_blank" rel="noopener noreferrer" className="shrink-0 text-sm font-semibold text-brand-sky-ink hover:underline">
    See us on Facebook
  </a>
);
