import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import type { CookieOptions, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AppConfig } from './config';
import { pool } from './db';
import { HttpError } from './errors';
import type { PublicUser } from './types';
import { clientIp } from './util';

type UserRow = PublicUser & { passwordHash: string };

const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';

function cookieBase(config: AppConfig): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
  };
}

function toPublic(row: {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  address: string | null;
  role: 'customer' | 'admin' | 'cashier';
  created_at: Date | string;
}): PublicUser {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    phone: row.phone,
    address: row.address,
    role: row.role,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function logActivity(
  userId: number | null,
  role: string | null,
  action: string,
  description: string,
  metadata: Record<string, unknown>,
  ip: string,
) {
  await pool.query(
    `INSERT INTO activity_logs (user_id, role, action, description, metadata, ip)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [userId, role, action, description, JSON.stringify(metadata), ip],
  );
}

async function findByEmail(email: string): Promise<UserRow | null> {
  const result = await pool.query(
    `SELECT id, name, email, phone, address, role, password_hash, created_at
     FROM users WHERE email = $1`,
    [email.toLowerCase()],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { ...toPublic(row), passwordHash: row.password_hash };
}

export async function findById(id: number): Promise<PublicUser | null> {
  const result = await pool.query(
    `SELECT id, name, email, phone, address, role, created_at FROM users WHERE id = $1`,
    [id],
  );
  const row = result.rows[0];
  return row ? toPublic(row) : null;
}

function signToken(config: AppConfig, userId: number, typ: 'access' | 'refresh'): string {
  const secret = typ === 'access' ? config.jwtAccessSecret : config.jwtRefreshSecret;
  const expiresIn = typ === 'access' ? config.accessTtlSec : config.refreshTtlSec;
  return jwt.sign({ sub: String(userId), typ, jti: crypto.randomUUID() }, secret, { algorithm: 'HS256', expiresIn });
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function storeRefresh(userId: number, token: string, config: AppConfig) {
  const expires = new Date(Date.now() + config.refreshTtlSec * 1000);
  await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)`,
    [userId, hashToken(token), expires],
  );
}

export function setAuthCookies(res: Response, config: AppConfig, access: string, refresh: string) {
  res.cookie(ACCESS_COOKIE, access, { ...cookieBase(config), maxAge: config.accessTtlSec * 1000 });
  res.cookie(REFRESH_COOKIE, refresh, {
    ...cookieBase(config),
    maxAge: config.refreshTtlSec * 1000,
    path: '/api/auth',
  });
}

export function clearAuthCookies(res: Response, config: AppConfig) {
  res.clearCookie(ACCESS_COOKIE, cookieBase(config));
  res.clearCookie(REFRESH_COOKIE, { ...cookieBase(config), path: '/api/auth' });
}

export async function issueSession(res: Response, config: AppConfig, userId: number) {
  const access = signToken(config, userId, 'access');
  const refresh = signToken(config, userId, 'refresh');
  await storeRefresh(userId, refresh, config);
  setAuthCookies(res, config, access, refresh);
}

export async function registerUser(
  input: { name: string; email: string; password: string; phone?: string },
  config: AppConfig,
  req: Request,
  res: Response,
) {
  const email = input.email.toLowerCase();
  const existing = await findByEmail(email);
  if (existing) throw new HttpError(409, 'Email is already registered');
  const passwordHash = await bcrypt.hash(input.password, config.bcryptRounds);
  const inserted = await pool.query(
    `INSERT INTO users (name, email, password_hash, phone, role)
     VALUES ($1, $2, $3, $4, 'customer')
     RETURNING id, name, email, phone, address, role, created_at`,
    [input.name.trim(), email, passwordHash, input.phone?.trim() || null],
  );
  const user = toPublic(inserted.rows[0]);
  await issueSession(res, config, user.id);
  await logActivity(user.id, user.role, 'register', 'Customer registered', {}, clientIp(req));
  return user;
}

export async function loginUser(email: string, password: string, config: AppConfig, req: Request, res: Response) {
  const user = await findByEmail(email);
  const hash = user?.passwordHash || (await bcrypt.hash('not-a-real-account', config.bcryptRounds));
  const matches = await bcrypt.compare(password, hash);
  if (!user || !matches) {
    throw new HttpError(401, 'Invalid email or password');
  }
  await issueSession(res, config, user.id);
  await logActivity(user.id, user.role, 'login', 'Signed in', {}, clientIp(req));
  const { passwordHash: _passwordHash, ...publicUser } = user;
  return publicUser;
}

export async function refreshSession(req: Request, res: Response, config: AppConfig) {
  const token = req.cookies?.refresh_token as string | undefined;
  if (!token) throw new HttpError(401, 'Authentication required');
  let userId: number;
  try {
    const payload = jwt.verify(token, config.jwtRefreshSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (payload.typ !== 'refresh' || !payload.sub) throw new Error('bad token');
    userId = Number(payload.sub);
    if (!Number.isInteger(userId)) throw new Error('bad subject');
  } catch {
    throw new HttpError(401, 'Authentication required');
  }
  const hashed = hashToken(token);
  const stored = await pool.query(
    `DELETE FROM refresh_tokens WHERE token_hash = $1 AND expires_at > now() RETURNING user_id`,
    [hashed],
  );
  if (!stored.rowCount || Number(stored.rows[0].user_id) !== userId) {
    throw new HttpError(401, 'Authentication required');
  }
  const user = await findById(userId);
  if (!user) throw new HttpError(401, 'Authentication required');
  await issueSession(res, config, user.id);
  return user;
}

export async function logoutUser(req: Request, res: Response, config: AppConfig) {
  const token = req.cookies?.refresh_token as string | undefined;
  if (token) {
    await pool.query('DELETE FROM refresh_tokens WHERE token_hash = $1', [hashToken(token)]);
  }
  clearAuthCookies(res, config);
}

export async function requireUser(req: Request, config: AppConfig): Promise<PublicUser> {
  const header = req.get('authorization');
  const bearer = header?.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  const token = bearer || (req.cookies?.access_token as string | undefined);
  if (!token) throw new HttpError(401, 'Authentication required');
  try {
    const payload = jwt.verify(token, config.jwtAccessSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (payload.typ !== 'access' || !payload.sub) throw new Error('bad token');
    const userId = Number(payload.sub);
    if (!Number.isInteger(userId)) throw new Error('bad subject');
    const user = await findById(userId);
    if (!user) throw new HttpError(401, 'Authentication required');
    return user;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(401, 'Authentication required');
  }
}

export function assertAdmin(user: PublicUser) {
  if (user.role !== 'admin') throw new HttpError(403, 'Admin access required');
}

export function assertStaff(user: PublicUser) {
  if (user.role !== 'admin' && user.role !== 'cashier') throw new HttpError(403, 'Till access required');
}
