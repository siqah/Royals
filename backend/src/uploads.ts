import crypto from 'crypto';
import path from 'path';
import type { AppConfig } from './config';
import { pool } from './db';
import { HttpError } from './errors';
import { mediaPath, putMediaObject } from './storage';

export function detectType(buf: Buffer): { mime: string; ext: string; kind: 'image' | 'video' } | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: 'png', kind: 'image' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg', kind: 'image' };
  }
  if (buf.length >= 6) {
    const head = buf.toString('ascii', 0, 6);
    if (head === 'GIF87a' || head === 'GIF89a') return { mime: 'image/gif', ext: 'gif', kind: 'image' };
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp', kind: 'image' };
  }
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    return { mime: 'video/mp4', ext: 'mp4', kind: 'video' };
  }
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { mime: 'video/webm', ext: 'webm', kind: 'video' };
  }
  return null;
}

export async function saveUpload(
  file: { originalname: string; size: number; buffer: Buffer },
  requested: 'image' | 'video' | 'ad',
  userId: number,
  config: AppConfig,
) {
  const detected = detectType(file.buffer);
  if (!detected) throw new HttpError(400, 'File type is not allowed');
  const wantsVideo = requested === 'video';
  if (wantsVideo && detected.kind !== 'video') throw new HttpError(400, 'Upload an MP4 or WebM video');
  if (!wantsVideo && detected.kind !== 'image') throw new HttpError(400, 'Upload a PNG, JPEG, WEBP, or GIF image');
  const max = wantsVideo ? config.videoMaxBytes : config.imageMaxBytes;
  if (file.size > max) throw new HttpError(400, 'File is too large');
  const stored = `${crypto.randomUUID()}.${detected.ext}`;
  if (!/^[a-zA-Z0-9._-]+$/.test(stored)) throw new HttpError(400, 'Invalid storage path');
  await putMediaObject(config, stored, file.buffer, detected.mime);
  const kind = requested === 'ad' ? 'ad' : detected.kind;
  const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80) || `upload.${detected.ext}`;
  // Store bytes in DB only for local storage as a portable fallback; S3 is the source of truth when configured.
  const bytes = config.storageDriver === 's3' ? null : file.buffer;
  const inserted = await pool.query(
    `INSERT INTO media (kind, original_name, stored_name, mime, size_bytes, uploaded_by, bytes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [kind, safeName, stored, detected.mime, file.size, userId, bytes],
  );
  return {
    id: Number(inserted.rows[0].id),
    path: mediaPath(stored),
    mime: detected.mime,
    kind,
    storedName: stored,
  };
}
