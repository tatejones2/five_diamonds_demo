// Where uploaded files are kept. Everything else goes through this interface, so moving to cloud storage
// means adding one more driver here.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config';
import { ApiError } from '../lib/errors';

export interface StorageAdapter {
  put(key: string, data: Buffer): Promise<void>;
  /** Null when there is no such file. */
  get(key: string): Promise<Buffer | null>;
  /** Deletes everything whose key starts with `prefix/`. */
  removeAll(prefix: string): Promise<void>;
}

const root = path.resolve(config.STORAGE_LOCAL_DIR);
const local: StorageAdapter = {
  async put(key, data) {
    const file = path.join(root, key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
  },
  async get(key) {
    try {
      return await readFile(path.join(root, key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  },
  removeAll: (prefix) => rm(path.join(root, prefix), { recursive: true, force: true }),
};

const unavailable = async (): Promise<never> => {
  throw new ApiError('INTERNAL', 'Photo storage is not set up on this server yet.');
};
// shortcut: STORAGE_DRIVER=s3 refuses uploads; write the driver once a cloud storage provider is chosen.
const s3: StorageAdapter = { put: unavailable, get: async () => null, removeAll: unavailable };

export const storage = config.STORAGE_DRIVER === 'local' ? local : s3;
