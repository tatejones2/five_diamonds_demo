// Untrusted photo handling: identify by content, then re-encode. Only our own WebP files are ever stored or served.
import { PHOTO_MAX_BYTES } from '@fd/shared';
import sharp from 'sharp';
import { ApiError } from './errors';

const WIDTHS = [640, 1280, 1920, 2560];
const ascii = (b: Buffer, from: number, to: number) => b.toString('latin1', from, to);

function sniff(b: Buffer): 'jpeg' | 'png' | 'webp' | 'heic' | null {
  if (b.length < 16) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'webp';
  if (ascii(b, 4, 8) === 'ftyp' && /^(hei|hev|mif1|msf1)/.test(ascii(b, 8, 12))) return 'heic';
  return null;
}

export const tooLarge = () => new ApiError('FILE_REJECTED', 'That photo is too large. The limit is 15 MB.');

/** Resized copies without metadata (GPS, camera). Turned upright first, because that is stored as metadata too. */
export async function processPhoto(input: Buffer): Promise<{ width: number; data: Buffer }[]> {
  if (input.length > PHOTO_MAX_BYTES) throw tooLarge();
  const type = sniff(input);
  if (type === 'heic') {
    throw new ApiError('FILE_REJECTED', "iPhone HEIC photos can't be used here. Save or export it as a JPG and upload that.");
  }
  if (!type) throw new ApiError('FILE_REJECTED', "That file isn't a JPG, PNG or WebP photo.");
  try {
    // The pixel limit stops small files that unpack into enormous images.
    const upright = await sharp(input, { limitInputPixels: 100_000_000, failOn: 'error' }).autoOrient().resize({ width: WIDTHS.at(-1), withoutEnlargement: true }).toColourspace('srgb').png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
    const full = upright.info.width;
    const widths = [...WIDTHS.filter((w) => w < full), full];
    return await Promise.all(widths.map(async (width) => ({ width, data: await sharp(upright.data).resize({ width }).webp({ quality: 80 }).toBuffer() })));
  } catch {
    throw new ApiError('FILE_REJECTED', "We couldn't read that photo. It may be damaged or have too many pixels. Try saving it again as a JPG.");
  }
}
