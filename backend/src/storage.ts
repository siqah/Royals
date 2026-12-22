import fs from 'fs/promises';
import path from 'path';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { AppConfig } from './config';

export type StoredObject = {
  storedName: string;
  path: string;
};

function s3Client(config: AppConfig) {
  return new S3Client({
    region: config.s3Region,
    endpoint: config.s3Endpoint || undefined,
    forcePathStyle: config.s3ForcePathStyle,
    credentials: {
      accessKeyId: config.s3AccessKeyId,
      secretAccessKey: config.s3SecretAccessKey,
    },
  });
}

function keyFor(name: string) {
  return name.replace(/^\/+/, '');
}

export function mediaPath(storedName: string) {
  return `/api/media/${storedName}`;
}

export function publicMediaUrl(config: AppConfig, storedName: string): string | null {
  if (config.storageDriver !== 's3') return null;
  const key = encodeURIComponent(keyFor(storedName));
  if (config.s3PublicBaseUrl) return `${config.s3PublicBaseUrl}/${key}`;
  if (config.s3Endpoint) {
    // Path-style fallback works for most S3-compatible endpoints (R2/MinIO/Spaces).
    return `${config.s3Endpoint}/${config.s3Bucket}/${key}`;
  }
  return `https://${config.s3Bucket}.s3.${config.s3Region}.amazonaws.com/${key}`;
}

export async function putMediaObject(config: AppConfig, storedName: string, body: Buffer, contentType: string): Promise<void> {
  if (config.storageDriver === 's3') {
    const client = s3Client(config);
    await client.send(new PutObjectCommand({
      Bucket: config.s3Bucket,
      Key: keyFor(storedName),
      Body: body,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }));
    return;
  }
  const dir = path.resolve(config.uploadDir);
  await fs.mkdir(dir, { recursive: true });
  const full = path.resolve(dir, storedName);
  if (!full.startsWith(`${dir}${path.sep}`)) throw new Error('Invalid storage path');
  await fs.writeFile(full, body, { mode: 0o644 });
}

export async function deleteMediaObject(config: AppConfig, storedName: string): Promise<void> {
  if (config.storageDriver === 's3') {
    const client = s3Client(config);
    await client.send(new DeleteObjectCommand({
      Bucket: config.s3Bucket,
      Key: keyFor(storedName),
    }));
    return;
  }
  const dir = path.resolve(config.uploadDir);
  const full = path.resolve(dir, storedName);
  if (!full.startsWith(`${dir}${path.sep}`)) return;
  await fs.unlink(full).catch(() => undefined);
}
