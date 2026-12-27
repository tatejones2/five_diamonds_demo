// Homepage slideshow photos: details in the database, files in storage.
import type { AdminHomepagePhoto, HomepagePhoto, HomepagePhotoUpdate } from '@fd/shared';
import { randomBytes } from 'node:crypto';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { storage } from '../adapters/storage';
import type { DbOrTx } from '../db/client';
import { db } from '../db/client';
import { homepagePhotos } from '../db/schema';
import { audit } from '../lib/audit';
import type { RequestContext } from '../lib/context';
import { ApiError, notFound, versionConflict } from '../lib/errors';
import { logger } from '../lib/logger';
import { processPhoto } from '../lib/photos';

type PhotoRow = typeof homepagePhotos.$inferSelect;
const folder = (key: string) => `photos/${key}`;

const toPublic = (p: PhotoRow): HomepagePhoto => ({
  id: p.id,
  altText: p.altText,
  focusX: p.focusX,
  focusY: p.focusY,
  sizes: p.widths.map((width) => ({ width, url: `/api/photos/${p.storageKey}/${width}.webp` })),
});

const current = (tx: DbOrTx) => tx.select().from(homepagePhotos).where(isNull(homepagePhotos.deletedAt)).orderBy(asc(homepagePhotos.sortOrder), asc(homepagePhotos.createdAt));

export const publicPhotos = async () => (await current(db)).filter((p) => p.isVisible).map(toPublic);
export const adminPhotos = async (): Promise<AdminHomepagePhoto[]> =>
  (await current(db)).map((p) => ({ ...toPublic(p), version: p.version, isVisible: p.isVisible, isDemo: p.isDemo }));

export async function photoFile(key: string, file: string) {
  const data = await storage.get(`${folder(key)}/${file}`);
  if (!data) throw notFound('Photo');
  return data;
}

export async function addPhoto(ctx: RequestContext | null, input: { data: Buffer; altText: string; isDemo?: boolean; importKey?: string }) {
  const sizes = await processPhoto(input.data);
  const storageKey = randomBytes(16).toString('hex');
  try {
    for (const s of sizes) await storage.put(`${folder(storageKey)}/${s.width}.webp`, s.data);
    await db.transaction(async (tx) => {
      const [p] = await tx
        .insert(homepagePhotos)
        .values({
          storageKey,
          widths: sizes.map((s) => s.width),
          altText: input.altText,
          isDemo: input.isDemo ?? false,
          importKey: input.importKey,
          uploadedBy: ctx?.user?.id,
          sortOrder: sql`(select coalesce(max(sort_order), 0) + 1 from homepage_photos)`,
        })
        .returning();
      await audit(tx, ctx, { action: 'photo.upload', entityType: 'homepage_photo', entityId: p!.id, summary: input.altText || null, data: { isDemo: p!.isDemo, importKey: p!.importKey } });
    });
  } catch (e) {
    await storage.removeAll(folder(storageKey)).catch(() => {}); // don't leave files nobody can see or delete
    throw e;
  }
}

async function lockPhoto(tx: DbOrTx, id: string) {
  const [p] = await tx.select().from(homepagePhotos).where(and(eq(homepagePhotos.id, id), isNull(homepagePhotos.deletedAt))).for('update');
  if (!p) throw notFound('Photo');
  return p;
}

export async function updatePhoto(ctx: RequestContext, id: string, { version, ...changes }: HomepagePhotoUpdate) {
  await db.transaction(async (tx) => {
    const p = await lockPhoto(tx, id);
    if (p.version !== version) throw versionConflict();
    await tx.update(homepagePhotos).set({ ...changes, version: version + 1, updatedAt: new Date() }).where(eq(homepagePhotos.id, id));
    await audit(tx, ctx, { action: 'photo.update', entityType: 'homepage_photo', entityId: id, summary: (changes.altText ?? p.altText) || null, data: changes });
  });
}

export async function reorderPhotos(ctx: RequestContext, ids: string[]) {
  await db.transaction(async (tx) => {
    const rows = await tx.select({ id: homepagePhotos.id }).from(homepagePhotos).where(isNull(homepagePhotos.deletedAt)).orderBy(asc(homepagePhotos.id)).for('update');
    if (rows.length !== ids.length || new Set(ids).size !== ids.length || rows.some((r) => !ids.includes(r.id))) {
      throw new ApiError('CONFLICT', 'The photos changed since you loaded this page. Reload it and try again.');
    }
    for (const [i, id] of ids.entries()) await tx.update(homepagePhotos).set({ sortOrder: i + 1 }).where(eq(homepagePhotos.id, id));
    await audit(tx, ctx, { action: 'photo.reorder', entityType: 'homepage_photo', data: { ids } });
  });
}

export async function deletePhoto(ctx: RequestContext, id: string) {
  const p = await db.transaction(async (tx) => {
    const row = await lockPhoto(tx, id);
    await tx.update(homepagePhotos).set({ deletedAt: new Date() }).where(eq(homepagePhotos.id, id));
    await audit(tx, ctx, { action: 'photo.delete', entityType: 'homepage_photo', entityId: id, summary: row.altText || null });
    return row;
  });
  // The photo is already off the site; a leftover file is only worth a log line.
  await storage.removeAll(folder(p.storageKey)).catch((err) => logger.error({ err, storageKey: p.storageKey }, 'could not delete photo files'));
}
