import type { IncomingMessage, ServerResponse } from 'http';
import { boot } from '../backend/src/boot';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await boot();
  app(req as never, res as never);
}
