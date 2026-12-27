// Adds the photos in the project's demo-photos folder to the homepage slideshow, marked "Demo photo".
// Each file name is imported once ever, so running it again never duplicates a photo or restores a deleted one.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { addPhoto } from '../services/photos';
import { db, pool } from './client';
import { homepagePhotos } from './schema';

export async function importDemoPhotos(dir: string) {
  const files = (await readdir(dir).catch(() => [])).filter((f) => /^demo-\d+\./i.test(f)).sort();
  const result = { added: [] as string[], skipped: [] as string[], failed: [] as string[] };
  for (const f of files) {
    const importKey = path.parse(f).name.toLowerCase();
    const [seen] = await db.select({ id: homepagePhotos.id }).from(homepagePhotos).where(eq(homepagePhotos.importKey, importKey));
    if (seen) {
      result.skipped.push(f);
      continue;
    }
    try {
      await addPhoto(null, { data: await readFile(path.join(dir, f)), altText: `Demo photo ${Number(importKey.slice(5))}`, isDemo: true, importKey });
      result.added.push(f);
    } catch (e) {
      result.failed.push(`${f}: ${(e as Error).message}`);
    }
  }
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = fileURLToPath(new URL('../../../../demo-photos', import.meta.url));
  importDemoPhotos(dir)
    .then((r) => {
      if (!r.added.length && !r.skipped.length && !r.failed.length) console.log(`No photos found. Put demo-01 to demo-06 (JPG, PNG or WebP) in ${dir}`);
      if (r.added.length) console.log(`Added: ${r.added.join(', ')}`);
      if (r.skipped.length) console.log(`Skipped (imported before): ${r.skipped.join(', ')}`);
      if (r.failed.length) {
        console.error(`Not added:\n  ${r.failed.join('\n  ')}`);
        process.exitCode = 1;
      }
    })
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
