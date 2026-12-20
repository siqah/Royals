import 'dotenv/config';
import { boot } from './boot';
import { getConfig } from './config';
import { pool } from './db';

async function main() {
  const app = await boot();
  const config = getConfig();
  const server = app.listen(config.port, () => {
    console.log(`Grenel Boutique API listening on port ${config.port}`);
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
