import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PHOTO_MAX_BYTES } from '@fd/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/client';
import { importDemoPhotos } from '../src/db/demo-photos';
import { homepagePhotos } from '../src/db/schema';
import { anon, expectStatus, freshDb, getApp, json, makeUser, ORIGIN, type Client } from './helpers';

const FILES = '.uploads/test';
const URL_ = '/api/admin/homepage-photos';
let admin: Client;
beforeAll(async () => {
  await freshDb();
  admin = await makeUser({ roles: [{ role: 'super_admin' }] });
});
beforeEach(async () => {
  await db.delete(homepagePhotos);
  await rm(FILES, { recursive: true, force: true });
});
afterAll(() => rm(FILES, { recursive: true, force: true }));

const image = (width = 800, height = 600) => sharp({ create: { width, height, channels: 3, background: '#429dd4' } });

async function upload(file: Buffer, { who = admin as { cookie: string }, name = 'photo.jpg', altText = 'Teams shaking hands' } = {}) {
  const b = '----fdphotos';
  const field = (k: string, v: string) => `--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
  const payload = Buffer.concat([Buffer.from(`${field('altText', altText)}--${b}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/jpeg\r\n\r\n`), file, Buffer.from(`\r\n--${b}--\r\n`)]);
  return (await getApp()).inject({ method: 'POST', url: URL_, headers: { origin: ORIGIN, cookie: who.cookie, 'content-type': `multipart/form-data; boundary=${b}` }, payload });
}
const add = async (altText: string) => json<any[]>(expectStatus(await upload(await image().jpeg().toBuffer(), { altText }), 201)).at(-1);
const publicAlts = async () => json<any[]>(await anon.get('/api/homepage-photos')).map((p) => p.altText);

describe('uploads', () => {
  it('stores upright, resized WebP copies under random names, without location data', async () => {
    const jpg = await image(3000, 2000).withExif({ IFD0: { Make: 'SecretCam' }, IFD3: { GPSLatitude: '35/1 50/1 0/1' } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect((await sharp(jpg).metadata()).exif).toBeDefined();
    const [p] = json<any[]>(expectStatus(await upload(jpg, { name: '../../../evil.jpg' }), 201));
    expect(p.sizes.map((s: any) => s.width)).toEqual([640, 1280, 1920, 2000]);
    expect(p.sizes[0].url).toMatch(/^\/api\/photos\/[0-9a-f]{32}\/640\.webp$/);
    for (const s of p.sizes) {
      const r = expectStatus(await anon.get(s.url), 200);
      expect(r.headers['content-type']).toBe('image/webp');
      const m = await sharp(r.rawPayload).metadata();
      expect(m).toMatchObject({ format: 'webp', width: s.width, height: Math.round(s.width * 1.5) });
      expect([m.exif, m.xmp, m.iptc]).toEqual([undefined, undefined, undefined]);
    }
  });

  it('does not need a description', async () => {
    const [p] = json<any[]>(expectStatus(await upload(await image().jpeg().toBuffer(), { altText: '  ' }), 201));
    expect(p.altText).toBe('');
    expectStatus(await admin.patch(`${URL_}/${p.id}`, { version: 0, altText: 'Added later' }), 200);
    expectStatus(await admin.patch(`${URL_}/${p.id}`, { version: 1, altText: '' }), 200);
    expect(await publicAlts()).toEqual(['']);
  });

  it('accepts JPG, PNG and WebP by content, whatever the file is called', async () => {
    for (const file of [await image().jpeg().toBuffer(), await image().png().toBuffer(), await image().webp().toBuffer()]) expectStatus(await upload(file, { name: 'x.txt' }), 201);
  });

  it('refuses anything else with a clear message and keeps nothing', async () => {
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(40)]);
    const jpg = await image().jpeg().toBuffer();
    const cases: [Buffer, RegExp][] = [
      [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), /isn't a JPG/],
      [Buffer.from('just some text, not a photo'), /isn't a JPG/],
      [await image().gif().toBuffer(), /isn't a JPG/],
      [heic, /HEIC/],
      [jpg.subarray(0, jpg.length / 2), /couldn't read/],
      [Buffer.concat([jpg.subarray(0, 20), Buffer.alloc(500)]), /couldn't read/],
      [Buffer.concat([jpg, Buffer.alloc(PHOTO_MAX_BYTES)]), /too large. The limit is 15 MB/],
    ];
    for (const [file, message] of cases) {
      const r = await upload(file);
      expect(r.statusCode).toBe(422);
      expect(json(r).error.message).toMatch(message);
    }
    expect((await upload(jpg, { altText: 'x'.repeat(201) })).statusCode).toBe(400);
    expect(json(await admin.get(URL_))).toEqual([]);
    expect(existsSync(FILES)).toBe(false);
  });
});

it('only lets full admins see or change photos', async () => {
  const p = await add('One');
  const others: { cookie: string; get?: Client['get'] }[] = [{ cookie: '' }, await makeUser(), ...(await Promise.all((['tournament_director', 'content_editor', 'scorekeeper'] as const).map((role) => makeUser({ roles: [{ role }] }))))];
  const jpg = await image().jpeg().toBuffer();
  const app = await getApp();
  for (const who of others) {
    const send = (method: 'GET' | 'PUT' | 'PATCH' | 'DELETE', url: string, body?: object) => app.inject({ method, url, headers: { origin: ORIGIN, cookie: who.cookie }, payload: body });
    const codes = [await upload(jpg, { who }), await send('GET', URL_), await send('PUT', `${URL_}/order`, { ids: [p.id] }), await send('PATCH', `${URL_}/${p.id}`, { version: 0, isVisible: false }), await send('DELETE', `${URL_}/${p.id}`)].map((r) => r.statusCode);
    expect(codes).toEqual(Array(5).fill(who.cookie ? 403 : 401));
  }
  expect(await publicAlts()).toEqual(['One']);
});

it('reorders, edits, hides and deletes, and logs each change', async () => {
  const [a, b, c] = [await add('A'), await add('B'), await add('C')];
  expectStatus(await admin.put(`${URL_}/order`, { ids: [c.id, a.id, b.id] }), 200);
  expect(await publicAlts()).toEqual(['C', 'A', 'B']);
  for (const ids of [[a.id, b.id], [a.id, a.id, b.id]]) expect((await admin.put(`${URL_}/order`, { ids })).statusCode).toBe(409);

  expectStatus(await admin.patch(`${URL_}/${a.id}`, { version: 0, isVisible: false }), 200);
  expect(await publicAlts()).toEqual(['C', 'B']);
  expect((await admin.patch(`${URL_}/${a.id}`, { version: 0, isVisible: true })).statusCode).toBe(409); // stale
  expect((await admin.patch(`${URL_}/${b.id}`, { version: 0, focusX: 101 })).statusCode).toBe(400);
  expectStatus(await admin.patch(`${URL_}/${b.id}`, { version: 0, altText: 'B2', focusX: 20, focusY: 80, isDemo: true }), 200);
  const [, shown] = json<any[]>(await anon.get('/api/homepage-photos'));
  expect(shown).toMatchObject({ altText: 'B2', focusX: 20, focusY: 80 });
  expect(shown).not.toHaveProperty('isDemo');

  expectStatus(await admin.del(`${URL_}/${b.id}`), 200);
  expect(await publicAlts()).toEqual(['C']);
  expect((await anon.get(b.sizes[0].url)).statusCode).toBe(404);
  expect((await admin.del(`${URL_}/${b.id}`)).statusCode).toBe(404);
  const log = json(await admin.get('/api/admin/audit-events')).items.map((x: any) => x.action);
  for (const action of ['photo.upload', 'photo.reorder', 'photo.update', 'photo.delete']) expect(log).toContain(action);
});

it('imports demo photos once, even after one is deleted', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'fd-demo-'));
  try {
    for (const n of ['demo-01.jpg', 'demo-02.png', 'notes.jpg']) await writeFile(path.join(dir, n), await image().jpeg().toBuffer());
    await writeFile(path.join(dir, 'demo-03.jpg'), 'not a photo');
    const first = await importDemoPhotos(dir);
    expect(first).toMatchObject({ added: ['demo-01.jpg', 'demo-02.png'], skipped: [] });
    expect(first.failed).toHaveLength(1);
    const [p] = json<any[]>(await admin.get(URL_));
    expect(p).toMatchObject({ altText: 'Demo photo 1', isDemo: true, isVisible: true });
    expectStatus(await admin.del(`${URL_}/${p.id}`), 200);
    expect(await importDemoPhotos(dir)).toMatchObject({ added: [], skipped: ['demo-01.jpg', 'demo-02.png'] });
    expect(await publicAlts()).toEqual(['Demo photo 2']);
    expect(await readdir(`${FILES}/photos`)).toHaveLength(1);
  } finally {
    await rm(dir, { recursive: true });
  }
});
