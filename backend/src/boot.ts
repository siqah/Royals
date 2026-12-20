import type { Express } from 'express';
import { createApp } from './app';
import { getConfig } from './config';
import { migrate } from './migrate';
import { ensureRuntimeSecrets } from './secrets';
import { seedCatalog } from './seed';

let ready: Promise<Express> | null = null;

export function boot(): Promise<Express> {
  ready ??= start();
  return ready;
}

async function start(): Promise<Express> {
  if (process.env.AUTO_MIGRATE !== 'false') {
    await migrate();
  }
  await ensureRuntimeSecrets();
  if (process.env.AUTO_SEED === 'true' || process.env.CURSOR_APP_ID) {
    await seedCatalog();
  }
  return createApp(getConfig());
}
