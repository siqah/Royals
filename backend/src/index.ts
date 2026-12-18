import 'dotenv/config';
import { createApp } from './app';
import { getConfig } from './config';
import { pool } from './db';
import { migrate } from './migrate';

async function main() {
  if (process.env.AUTO_MIGRATE !== 'false') {
    await migrate();
  }
  const config = getConfig();
  const app = createApp(config);
  const server = app.listen(config.port, () => {
    console.log(`Royals API listening on port ${config.port}`);
  });

  async function shutdown() {
    server.close();
    await pool.end();
  }

  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('SIGINT', () => {
    void shutdown();
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'API failed to start');
  process.exit(1);
});
