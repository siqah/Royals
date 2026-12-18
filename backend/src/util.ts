import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { HttpError } from './errors';

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

export function parseBody<T>(schema: ZodTypeAny, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new HttpError(400, 'Validation failed', (parsed.error as ZodError).flatten());
  }
  return parsed.data as T;
}

export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'item';
}

export function stockStatus(units: number): 'in_stock' | 'low_stock' | 'out_of_stock' {
  if (units <= 0) return 'out_of_stock';
  if (units <= 5) return 'low_stock';
  return 'in_stock';
}

export function money(value: string | number): number {
  return Math.round(Number(value) * 100) / 100;
}

export function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, '\\$&')}%`;
}

export function clientIp(req: Request): string {
  const forwarded = req.ip || req.socket.remoteAddress || '';
  return forwarded.slice(0, 64);
}
