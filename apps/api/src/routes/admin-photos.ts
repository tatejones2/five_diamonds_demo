import { homepagePhotoOrder, homepagePhotoUpdate, PHOTO_MAX_BYTES, photoAltText } from '@fd/shared';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isTest } from '../config';
import { requireStaff } from '../lib/context';
import { ApiError } from '../lib/errors';
import { tooLarge } from '../lib/photos';
import { assert, isSuperAdmin } from '../lib/policy';
import { parse } from '../lib/validate';
import { addPhoto, adminPhotos, deletePhoto, reorderPhotos, updatePhoto } from '../services/photos';

const idParam = z.object({ id: z.uuid() });

export const adminPhotoRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onSend', async (_req, reply) => {
    reply.header('cache-control', 'no-store');
  });
  const admin = async (req: FastifyRequest) => {
    const ctx = await requireStaff(req);
    assert(isSuperAdmin(ctx), 'Only admins can manage homepage photos.');
    return ctx;
  };

  app.get('/homepage-photos', async (req) => {
    await admin(req);
    return adminPhotos();
  });

  /** Multipart: optional `altText` and `isDemo`, then `file`. The file must come last. */
  app.post('/homepage-photos', { config: { rateLimit: { max: isTest ? 100_000 : 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const ctx = await admin(req);
    const file = await req.file({ limits: { fileSize: PHOTO_MAX_BYTES } });
    if (!file) throw new ApiError('FILE_REJECTED', 'Choose a photo to upload.');
    const data = await file.toBuffer().catch((e) => {
      throw e.code === 'FST_REQ_FILE_TOO_LARGE' ? tooLarge() : e;
    });
    const text = (name: string) => {
      const f = file.fields[name];
      return f && 'value' in f ? f.value : undefined;
    };
    const { altText } = parse(z.object({ altText: photoAltText }), { altText: text('altText') ?? '' });
    await addPhoto(ctx, { data, altText, isDemo: text('isDemo') === 'true' });
    return reply.status(201).send(await adminPhotos());
  });

  app.put('/homepage-photos/order', async (req) => {
    const ctx = await admin(req);
    await reorderPhotos(ctx, parse(homepagePhotoOrder, req.body).ids);
    return adminPhotos();
  });

  app.patch('/homepage-photos/:id', async (req) => {
    const ctx = await admin(req);
    await updatePhoto(ctx, parse(idParam, req.params).id, parse(homepagePhotoUpdate, req.body));
    return adminPhotos();
  });

  app.delete('/homepage-photos/:id', async (req) => {
    const ctx = await admin(req);
    await deletePhoto(ctx, parse(idParam, req.params).id);
    return adminPhotos();
  });
};
