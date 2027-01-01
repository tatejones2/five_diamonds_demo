// Saves the public API answers as JSON files for the GitHub Pages preview, which has no server (see DEPLOYMENT.md).
//   npm run static-data -w @fd/api -- <output folder>
// Team pages are left out on purpose: public rosters are waiting on the owner (Q42).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { HomepagePhoto, PublicTournamentSummary } from '@fd/shared';
import { buildApp } from '../app';
import { PAGE_KEYS } from '../services/content';
import { photoFile } from '../services/photos';
import { pool } from './client';

const out = process.argv[2];
if (!out) throw new Error('Give the output folder.');
const app = await buildApp();

async function save<T>(url: string, file = url): Promise<T> {
  const res = await app.inject({ url: `/api${url}` });
  if (res.statusCode !== 200) throw new Error(`${url} answered ${res.statusCode}`);
  const target = path.join(out!, `${file}.json`);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, res.body);
  return res.json<T>();
}

try {
  const { items, total } = await save<{ items: PublicTournamentSummary[]; total: number }>('/tournaments?when=all&pageSize=100', '/tournaments');
  if (items.length < total) throw new Error('More than 100 tournaments: save every page.');
  for (const { slug } of items) {
    await save(`/tournaments/${slug}`);
    for (const part of ['games', 'teams', 'standings', 'brackets', 'announcements']) await save(`/tournaments/${slug}/${part}`);
  }
  for (const { slug } of await save<{ slug: string }[]>('/facilities')) await save(`/facilities/${slug}`);
  for (const { slug } of await save<{ slug: string }[]>('/content/news')) await save(`/content/news?key=${slug}`, `/content/news/${slug}`);
  for (const key of Object.keys(PAGE_KEYS)) await save(`/content/pages?key=${key}`, `/content/pages/${key}`);
  for (const url of ['/content/staff', '/content/sponsors', '/content/faqs', '/alerts', '/game-day']) await save(url);
  // Staff contact details stay out of Git: the workflow passes this page's data in from a GitHub secret (see DEPLOYMENT.md).
  if (process.env.STAFF_JSON) await writeFile(path.join(out, 'content/staff.json'), JSON.stringify(JSON.parse(process.env.STAFF_JSON)));
  else console.warn('No STAFF_JSON: the Staff page will say "coming soon".');
  const photos = await save<HomepagePhoto[]>('/homepage-photos');
  for (const { url } of photos.flatMap((p) => p.sizes)) {
    const [key, file] = url.split('/').slice(-2) as [string, string];
    await mkdir(path.join(out, 'photos', key), { recursive: true });
    await writeFile(path.join(out, 'photos', key, file), await photoFile(key, file));
  }
  console.log(`Saved public data for ${items.length} tournaments and ${photos.length} photos.`);
} finally {
  await app.close();
  await pool.end();
}
