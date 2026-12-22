import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import path from 'path';
import { z } from 'zod';
import {
  assertAdmin,
  assertStaff,
  logActivity,
  loginUser,
  logoutUser,
  refreshSession,
  registerUser,
  requireUser,
} from './auth';
import { getProduct, listCategories, listProducts, relatedProducts, suggestProducts } from './catalog';
import {
  fulfillPaystack,
  initializePaystack,
  refundPaidOrder,
  orderByToken,
  placeCodOrder,
  quoteCart,
  restoreStock,
  safeEqual,
  type CustomerInput,
  type LineInput,
} from './checkout';
import { type AppConfig, getConfig } from './config';
import { pool, withTx } from './db';
import { HttpError } from './errors';
import { FREE_SHIPPING_THRESHOLD, SHIPPING_ZONES } from './shipping';
import './types';
import { sendMail } from './mail';
import { applyStkCallback, startStkPush, stkStatus } from './mpesa';
import {
  closeShift,
  completeSale,
  currentShift,
  findSaleByReceipt,
  lookupCustomer,
  openShift,
  returnSale,
  saleReceipt,
  shiftReport,
  voidSale,
} from './pos';
import { changeVariantStock, rebuildStock, setVariantStock, syncProductOptions, variantUnits, type VariantInput } from './stock';
import { deleteMediaObject, publicMediaUrl } from './storage';
import { saveUpload } from './uploads';
import { asyncHandler, clientIp, money, parseBody, slugify, stockStatus } from './util';

const passwordSchema = z.string().min(8).max(72).regex(/[A-Za-z]/).regex(/[0-9]/);
const lineSchema = z.object({
  productId: z.number().int().positive(),
  size: z.string().trim().max(20).default(''),
  color: z.string().trim().max(80).default(''),
  quantity: z.number().int().min(1).max(20),
});
const customerSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.string().trim().email().max(255),
  phone: z.string().trim().min(7).max(32),
  address: z.string().trim().min(5).max(500),
});
const checkoutSchema = z.object({
  items: z.array(lineSchema).min(1).max(30),
  shippingZoneId: z.string().trim().min(1).max(40),
  customer: customerSchema,
});
const productSchema = z.object({
  name: z.string().trim().min(2).max(255),
  description: z.string().trim().min(2).max(8000),
  priceKsh: z.number().positive().max(1_000_000),
  unitsAvailable: z.number().int().min(0).max(1_000_000),
  categorySlug: z.string().trim().min(1).max(80),
  genderCategory: z.enum(['all', 'men', 'women', 'children', 'unisex', 'casual', 'formal', 'sports']),
  sizes: z.array(z.string().trim().min(1).max(20)).max(40),
  colors: z.array(z.string().trim().min(1).max(80)).max(40),
  featured: z.boolean().optional(),
  rating: z.number().min(0).max(5).nullable().optional(),
  variants: z.array(z.object({
    size: z.string().trim().max(20),
    color: z.string().trim().max(80),
    units: z.number().int().min(0).max(1_000_000),
  })).max(200).optional(),
});
const genders = new Set(['all', 'men', 'women', 'children', 'unisex', 'casual', 'formal', 'sports']);

function auth(config: AppConfig, admin = false) {
  return asyncHandler(async (req, _res, next) => {
    const user = await requireUser(req, config);
    if (admin) assertAdmin(user);
    req.user = user;
    next();
  });
}

function staff(config: AppConfig) {
  return asyncHandler(async (req, _res, next) => {
    const user = await requireUser(req, config);
    assertStaff(user);
    req.user = user;
    next();
  });
}

async function actor(req: Request, config: AppConfig) {
  const header = req.get('authorization');
  const bearer = header?.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  const token = bearer || req.cookies?.access_token;
  if (!token) return null;
  return requireUser(req, config);
}

async function cartResponse(userId: number) {
  const rows = await pool.query(
    `SELECT ci.id, ci.quantity, ci.size, ci.color, p.id AS product_id, p.name, p.slug, p.price_ksh, p.units_available,
            (SELECT i.path FROM product_images i WHERE i.product_id = p.id ORDER BY i.is_primary DESC, i.sort_order LIMIT 1) AS image
     FROM cart_items ci
     JOIN products p ON p.id = ci.product_id
     WHERE ci.user_id = $1
     ORDER BY ci.id`,
    [userId],
  );
  return rows.rows.map((row) => ({
    id: Number(row.id),
    productId: Number(row.product_id),
    name: row.name,
    slug: row.slug,
    priceKsh: money(row.price_ksh),
    unitsAvailable: Number(row.units_available),
    quantity: Number(row.quantity),
    size: row.size,
    color: row.color,
    image: row.image,
  }));
}

async function writeOptions(productId: number, sizes: string[], colors: string[]) {
  await pool.query('DELETE FROM product_sizes WHERE product_id = $1', [productId]);
  await pool.query('DELETE FROM product_colors WHERE product_id = $1', [productId]);
  for (const size of [...new Set(sizes)]) {
    await pool.query('INSERT INTO product_sizes (product_id, size) VALUES ($1, $2) ON CONFLICT DO NOTHING', [productId, size]);
  }
  for (const color of [...new Set(colors)]) {
    await pool.query('INSERT INTO product_colors (product_id, color) VALUES ($1, $2) ON CONFLICT DO NOTHING', [productId, color]);
  }
}

async function setFeatured(productId: number, featured: boolean | undefined) {
  if (featured === undefined) return;
  if (featured) {
    await pool.query(
      `INSERT INTO featured_products (product_id, position)
       VALUES ($1, COALESCE((SELECT MAX(position) FROM featured_products), 0) + 1)
       ON CONFLICT (product_id) DO NOTHING`,
      [productId],
    );
  } else {
    await pool.query('DELETE FROM featured_products WHERE product_id = $1', [productId]);
  }
}

function orderMapper(row: Record<string, unknown>) {
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    id: Number(row.id),
    publicToken: row.public_token,
    userId: row.user_id ? Number(row.user_id) : null,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    shippingAddress: row.shipping_address,
    shippingZone: row.shipping_zone,
    shippingCost: money(row.shipping_cost as string),
    subtotal: money(row.subtotal as string),
    total: money(row.total as string),
    paymentMethod: row.payment_method,
    status: row.status,
    adminViewed: Boolean(row.admin_viewed),
    createdAt: new Date(row.created_at as string).toISOString(),
    items: items.map((item) => {
      const rowItem = item as Record<string, unknown>;
      return {
        productName: rowItem.productName,
        quantity: Number(rowItem.quantity),
        unitPrice: money(rowItem.unitPrice as string),
        size: rowItem.size,
        color: rowItem.color,
        image: rowItem.image ?? null,
      };
    }),
  };
}

function listParams(req: Request) {
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit ?? '50'), 10) || 50));
  return { page, limit, offset: (page - 1) * limit };
}

function searchText(value: unknown) {
  return typeof value === 'string' ? value.trim().replace(/[%_\\]/g, '').slice(0, 120) : '';
}

function mediaMapper(row: Record<string, unknown>) {
  const name = String(row.stored_name);
  return {
    id: Number(row.id),
    kind: row.kind,
    originalName: row.original_name,
    path: `/api/media/${name}`,
    isActive: Boolean(row.is_active),
    createdAt: new Date(row.created_at as string).toISOString(),
  };
}

async function shopSettings(config: AppConfig) {
  const row = await pool.query<{
    shop_name: string; shop_address: string; shop_phone: string; shop_kra_pin: string; vat_registered: boolean;
  }>('SELECT shop_name, shop_address, shop_phone, shop_kra_pin, vat_registered FROM shop_settings WHERE id = 1');
  const saved = row.rows[0];
  return {
    shopName: saved?.shop_name ?? config.shopName,
    shopAddress: saved?.shop_address ?? config.shopAddress,
    shopPhone: saved?.shop_phone ?? config.shopPhone,
    shopKraPin: saved?.shop_kra_pin ?? config.shopKraPin,
    vatRegistered: saved?.vat_registered ?? config.vatRegistered,
  };
}

export function createApp(overrides: Partial<AppConfig> = {}) {
  const config = { ...getConfig(), ...overrides };
  const app = express();
  if (config.trustProxy) app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) callback(null, origin || true);
      else callback(null, false);
    },
    credentials: true,
  }));
  app.use(cookieParser());
  app.use(express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as Request).rawBody = Buffer.from(buf);
    },
  }));
  app.use((req, _res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (req.path === '/api/payments/paystack/webhook' || req.path === '/api/pos/mpesa/callback') return next();
    const origin = req.get('origin');
    const fetchSite = req.get('sec-fetch-site');
    if (origin && !config.corsOrigins.includes(origin) && fetchSite !== 'same-origin' && fetchSite !== 'none') {
      return next(new HttpError(403, 'Origin not allowed'));
    }
    next();
  });
  app.use(rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
  }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: Math.max(config.imageMaxBytes, config.videoMaxBytes), files: 1 },
  });
  const authLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.authRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.get('/api/health', asyncHandler(async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'royals-api', database: 'up' });
  }));

  app.get('/api/config', (_req, res) => {
    res.json({
      currency: 'KES',
      paystackPublicKey: config.paystackPublicKey || null,
      mockPayments: config.paystackMock,
      freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
      shippingZones: SHIPPING_ZONES,
    });
  });

  app.get('/api/settings', asyncHandler(async (_req, res) => {
    res.json(await shopSettings(config));
  }));

  app.post('/api/auth/register', authLimiter, asyncHandler(async (req, res) => {
    const body = parseBody<{ name: string; email: string; password: string; phone?: string }>(
      z.object({
        name: z.string().trim().min(2).max(255),
        email: z.string().trim().email().max(255),
        password: passwordSchema,
        phone: z.string().trim().max(32).optional(),
      }),
      req.body,
    );
    try {
      const user = await registerUser(body, config, req, res);
      res.status(201).json({ user });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && (error as { code?: string }).code === '23505') {
        throw new HttpError(409, 'Email is already registered');
      }
      throw error;
    }
  }));

  app.post('/api/auth/forgot', authLimiter, asyncHandler(async (req, res) => {
    const body = parseBody<{ email: string }>(z.object({ email: z.string().trim().email().max(255) }), req.body);
    const user = await pool.query('SELECT id, email FROM users WHERE email = $1', [body.email.toLowerCase()]);
    let token = '';
    if (user.rowCount) {
      token = crypto.randomBytes(32).toString('hex');
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      await pool.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [user.rows[0].id]);
      await pool.query(
        `INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`,
        [user.rows[0].id, hash],
      );
      const link = `${config.appUrl}/reset?token=${token}`;
      await sendMail(config, user.rows[0].email, 'Reset your Grenel Boutique password', `Use this link within one hour to choose a new password:\n${link}`);
    }
    res.json(config.nodeEnv === 'test' && token ? { ok: true, resetToken: token } : { ok: true });
  }));

  app.post('/api/auth/reset', authLimiter, asyncHandler(async (req, res) => {
    const body = parseBody<{ token: string; password: string }>(
      z.object({ token: z.string().trim().min(20).max(200), password: passwordSchema }),
      req.body,
    );
    const hash = crypto.createHash('sha256').update(body.token).digest('hex');
    const reset = await pool.query(
      `SELECT id, user_id FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
      [hash],
    );
    if (!reset.rowCount) throw new HttpError(400, 'This reset link is invalid or has expired');
    const passwordHash = await bcrypt.hash(body.password, config.bcryptRounds);
    await pool.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [passwordHash, reset.rows[0].user_id]);
    await pool.query('UPDATE password_resets SET used_at = now() WHERE id = $1', [reset.rows[0].id]);
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [reset.rows[0].user_id]);
    res.json({ ok: true });
  }));

  app.post('/api/auth/login', authLimiter, asyncHandler(async (req, res) => {
    const body = parseBody<{ email: string; password: string }>(
      z.object({ email: z.string().trim().email().max(255), password: z.string().min(1).max(72) }),
      req.body,
    );
    const user = await loginUser(body.email, body.password, config, req, res);
    res.json({ user });
  }));

  app.post('/api/auth/refresh', asyncHandler(async (req, res) => {
    const user = await refreshSession(req, res, config);
    res.json({ user });
  }));

  app.post('/api/auth/logout', asyncHandler(async (req, res) => {
    await logoutUser(req, res, config);
    res.json({ ok: true });
  }));

  app.get('/api/auth/me', auth(config), (req, res) => {
    res.json({ user: req.user });
  });

  app.patch('/api/auth/me', auth(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ name?: string; phone?: string; address?: string }>(
      z.object({
        name: z.string().trim().min(2).max(255).optional(),
        phone: z.string().trim().max(32).nullable().optional(),
        address: z.string().trim().max(500).nullable().optional(),
      }),
      req.body,
    );
    const updated = await pool.query(
      `UPDATE users
       SET name = COALESCE($1, name),
           phone = COALESCE($2, phone),
           address = COALESCE($3, address),
           updated_at = now()
       WHERE id = $4
       RETURNING id, name, email, phone, address, role, created_at`,
      [body.name ?? null, body.phone ?? null, body.address ?? null, req.user!.id],
    );
    const row = updated.rows[0];
    res.json({
      user: {
        id: Number(row.id),
        name: row.name,
        email: row.email,
        phone: row.phone,
        address: row.address,
        role: row.role,
        createdAt: new Date(row.created_at).toISOString(),
      },
    });
  }));

  app.get('/api/categories', asyncHandler(async (_req, res) => {
    res.json({ categories: await listCategories() });
  }));

  app.get('/api/products/suggestions', asyncHandler(async (req, res) => {
    const query = String(req.query.q || '').trim().slice(0, 100);
    if (query.length < 1) return res.json({ suggestions: [] });
    res.json({ suggestions: await suggestProducts(query) });
  }));

  app.get('/api/products', asyncHandler(async (req, res) => {
    const parsed = z.object({
      search: z.string().trim().max(100).optional(),
      brand: z.string().trim().max(80).optional(),
      gender: z.string().trim().max(40).optional(),
      section: z.enum(['featured', 'new', 'recommended']).optional(),
      sort: z.enum(['newest', 'price_asc', 'price_desc', 'popular']).optional(),
      page: z.coerce.number().int().min(1).max(500).optional(),
      limit: z.coerce.number().int().min(1).max(48).optional(),
    }).safeParse(req.query);
    if (!parsed.success) throw new HttpError(400, 'Validation failed', parsed.error.flatten());
    if (parsed.data.gender && !genders.has(parsed.data.gender)) throw new HttpError(400, 'Unknown category');
    res.json(await listProducts({
      search: parsed.data.search || undefined,
      brand: parsed.data.brand || undefined,
      gender: parsed.data.gender || undefined,
      section: parsed.data.section,
      sort: parsed.data.sort,
      page: parsed.data.page || 1,
      limit: parsed.data.limit || 12,
    }));
  }));

  app.get('/api/products/:idOrSlug', asyncHandler(async (req, res) => {
    const product = await getProduct(req.params.idOrSlug);
    res.json({ product, related: await relatedProducts(product) });
  }));

  app.get('/api/home', asyncHandler(async (_req, res) => {
    const [featured, newest, recommended, categories] = await Promise.all([
      listProducts({ section: 'featured', page: 1, limit: 8 }),
      listProducts({ section: 'new', page: 1, limit: 8 }),
      listProducts({ section: 'recommended', page: 1, limit: 12 }),
      listCategories(),
    ]);
    const ads = await pool.query(
      `SELECT id, original_name, stored_name FROM media WHERE kind = 'ad' AND is_active ORDER BY created_at DESC LIMIT 6`,
    );
    res.json({
      featured: featured.products,
      newest: newest.products,
      recommended: recommended.products,
      categories,
      ads: ads.rows.map((ad) => ({
        id: Number(ad.id),
        name: ad.original_name,
        path: `/api/media/${ad.stored_name}`,
      })),
    });
  }));

  app.get('/api/ads', asyncHandler(async (_req, res) => {
    const ads = await pool.query(
      `SELECT id, original_name, stored_name FROM media WHERE kind = 'ad' AND is_active ORDER BY created_at DESC LIMIT 8`,
    );
    res.json({
      ads: ads.rows.map((ad) => ({ id: Number(ad.id), name: ad.original_name, path: `/api/media/${ad.stored_name}` })),
    });
  }));

  app.get('/api/cart', auth(config), asyncHandler(async (req, res) => {
    res.json({ items: await cartResponse(req.user!.id) });
  }));

  app.put('/api/cart', auth(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ items: LineInput[] }>(z.object({ items: z.array(lineSchema).max(30) }), req.body);
    await withTx(async (client) => {
      await client.query('DELETE FROM cart_items WHERE user_id = $1', [req.user!.id]);
      for (const item of body.items) {
        const product = await client.query('SELECT id, units_available FROM products WHERE id = $1', [item.productId]);
        if (!product.rowCount) throw new HttpError(400, 'A product in your cart is no longer available');
        if (Number(product.rows[0].units_available) < item.quantity) throw new HttpError(409, 'Not enough stock');
        const variant = await variantUnits(client, item.productId, item.size, item.color);
        if (variant !== null && variant < item.quantity) throw new HttpError(409, 'Not enough stock for that size and colour');
        await client.query(
          `INSERT INTO cart_items (user_id, product_id, color, size, quantity) VALUES ($1, $2, $3, $4, $5)`,
          [req.user!.id, item.productId, item.color, item.size, item.quantity],
        );
      }
    });
    res.json({ items: await cartResponse(req.user!.id) });
  }));

  app.post('/api/cart', auth(config), asyncHandler(async (req, res) => {
    const item = parseBody<LineInput>(lineSchema, req.body);
    const product = await pool.query('SELECT units_available FROM products WHERE id = $1', [item.productId]);
    if (!product.rowCount) throw new HttpError(404, 'Product not found');
    if (Number(product.rows[0].units_available) < item.quantity) throw new HttpError(409, 'Not enough stock');
    const variant = await variantUnits(pool, item.productId, item.size, item.color);
    if (variant !== null && variant < item.quantity) throw new HttpError(409, 'Not enough stock for that size and colour');
    await pool.query(
      `INSERT INTO cart_items (user_id, product_id, color, size, quantity)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, product_id, color, size)
       DO UPDATE SET quantity = LEAST(cart_items.quantity + EXCLUDED.quantity, 20)`,
      [req.user!.id, item.productId, item.color, item.size, item.quantity],
    );
    res.status(201).json({ items: await cartResponse(req.user!.id) });
  }));

  app.delete('/api/cart/:id', auth(config), asyncHandler(async (req, res) => {
    await pool.query('DELETE FROM cart_items WHERE id = $1 AND user_id = $2', [Number(req.params.id), req.user!.id]);
    res.json({ items: await cartResponse(req.user!.id) });
  }));

  app.get('/api/wishlist', auth(config), asyncHandler(async (req, res) => {
    const rows = await pool.query(
      `SELECT p.id FROM wishlist w JOIN products p ON p.id = w.product_id WHERE w.user_id = $1 ORDER BY w.created_at DESC`,
      [req.user!.id],
    );
    const products = [];
    for (const row of rows.rows) products.push(await getProduct(String(row.id)));
    res.json({ products });
  }));

  app.post('/api/wishlist', auth(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ productId: number }>(z.object({ productId: z.number().int().positive() }), req.body);
    const product = await pool.query('SELECT id FROM products WHERE id = $1', [body.productId]);
    if (!product.rowCount) throw new HttpError(404, 'Product not found');
    await pool.query(
      `INSERT INTO wishlist (user_id, product_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [req.user!.id, body.productId],
    );
    res.status(201).json({ ok: true });
  }));

  app.delete('/api/wishlist/:productId', auth(config), asyncHandler(async (req, res) => {
    await pool.query('DELETE FROM wishlist WHERE user_id = $1 AND product_id = $2', [req.user!.id, Number(req.params.productId)]);
    res.json({ ok: true });
  }));

  app.post('/api/checkout/quote', asyncHandler(async (req, res) => {
    const body = parseBody<{ items: LineInput[]; shippingZoneId: string }>(
      z.object({ items: z.array(lineSchema).min(1).max(30), shippingZoneId: z.string().min(1).max(40) }),
      req.body,
    );
    res.json(await quoteCart(body.items, body.shippingZoneId));
  }));

  app.post('/api/checkout/cod', asyncHandler(async (req, res) => {
    const body = parseBody<{ items: LineInput[]; shippingZoneId: string; customer: CustomerInput }>(checkoutSchema, req.body);
    const user = await actor(req, config);
    const order = await placeCodOrder(body.items, body.shippingZoneId, body.customer, user?.id ?? null);
    await sendMail(config, body.customer.email, `Grenel Boutique order ${order.id}`, `We received your pay-on-delivery order ${order.id}. Total KSh ${order.total.toFixed(2)}. We will deliver to ${body.customer.address}.`);
    await logActivity(user?.id ?? null, user?.role ?? null, 'order', `Pay on delivery order ${order.id}`, { orderId: order.id }, clientIp(req));
    res.status(201).json({ order });
  }));

  app.post('/api/payments/paystack/initialize', asyncHandler(async (req, res) => {
    const body = parseBody<{ items: LineInput[]; shippingZoneId: string; customer: CustomerInput }>(checkoutSchema, req.body);
    const user = await actor(req, config);
    const payment = await initializePaystack(body.items, body.shippingZoneId, body.customer, user?.id ?? null, config);
    res.status(201).json(payment);
  }));

  app.post('/api/payments/paystack/verify', asyncHandler(async (req, res) => {
    const body = parseBody<{ reference: string }>(z.object({ reference: z.string().trim().min(6).max(120) }), req.body);
    const order = await fulfillPaystack(body.reference, config, 'verify');
    if (!order.alreadyFulfilled) {
      const receipt = await pool.query('SELECT customer_email, total FROM orders WHERE id = $1', [order.id]);
      if (receipt.rowCount) {
        await sendMail(config, receipt.rows[0].customer_email, `Grenel Boutique order ${order.id} is paid`, `Payment for order ${order.id} was confirmed. Total KSh ${Number(receipt.rows[0].total).toFixed(2)}.`);
      }
    }
    await logActivity(null, null, 'payment', `Paystack payment ${body.reference}`, { orderId: order.id }, clientIp(req));
    res.json({ order });
  }));

  app.post('/api/payments/paystack/webhook', asyncHandler(async (req, res) => {
    if (!config.paystackSecretKey) throw new HttpError(503, 'Payment provider is not configured');
    const signature = req.get('x-paystack-signature') || '';
    const expected = crypto.createHmac('sha512', config.paystackSecretKey).update(req.rawBody || Buffer.alloc(0)).digest('hex');
    if (!(await safeEqual(signature, expected))) throw new HttpError(401, 'Invalid signature');
    const event = req.body as { event?: string; data?: { reference?: string; status?: string; amount?: number; currency?: string; channel?: string; gateway_response?: string } };
    if (event.event !== 'charge.success' || !event.data?.reference) {
      res.json({ received: true });
      return;
    }
    const order = await fulfillPaystack(event.data.reference, config, 'webhook', event.data);
    if (!order.alreadyFulfilled) {
      const receipt = await pool.query('SELECT customer_email, total FROM orders WHERE id = $1', [order.id]);
      if (receipt.rowCount) {
        await sendMail(config, receipt.rows[0].customer_email, `Grenel Boutique order ${order.id} is paid`, `Payment for order ${order.id} was confirmed. Total KSh ${Number(receipt.rows[0].total).toFixed(2)}.`);
      }
    }
    res.json({ received: true, orderId: order.id });
  }));

  app.get('/api/orders/by-token/:token', asyncHandler(async (req, res) => {
    res.json({ order: await orderByToken(req.params.token) });
  }));

  app.get('/api/orders', auth(config), asyncHandler(async (req, res) => {
    const rows = await pool.query(
      `SELECT o.*, COALESCE((
         SELECT json_agg(json_build_object(
           'productName', i.product_name, 'quantity', i.quantity, 'unitPrice', i.unit_price, 'size', i.size, 'color', i.color, 'image', i.image
         ) ORDER BY i.id) FROM order_items i WHERE i.order_id = o.id
       ), '[]'::json) AS items
       FROM orders o WHERE o.user_id = $1 ORDER BY o.created_at DESC LIMIT 50`,
      [req.user!.id],
    );
    res.json({ orders: rows.rows.map((row) => orderMapper(row)) });
  }));

  app.get('/api/account/activity', auth(config), asyncHandler(async (req, res) => {
    const rows = await pool.query(
      `SELECT id, action, description, created_at FROM activity_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.user!.id],
    );
    res.json({
      activity: rows.rows.map((row) => ({
        id: Number(row.id),
        action: row.action,
        description: row.description,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  }));

  app.get('/api/messages', auth(config), asyncHandler(async (req, res) => {
    const conversation = await pool.query('SELECT id FROM conversations WHERE user_id = $1', [req.user!.id]);
    if (!conversation.rowCount) return res.json({ messages: [] });
    const rows = await pool.query(
      `SELECT id, body, sender, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC`,
      [conversation.rows[0].id],
    );
    res.json({
      messages: rows.rows.map((row) => ({
        id: Number(row.id),
        body: row.body,
        sender: row.sender,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  }));

  app.post('/api/messages', auth(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ body: string }>(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
    const existing = await pool.query('SELECT id FROM conversations WHERE user_id = $1', [req.user!.id]);
    const conversationId = existing.rowCount
      ? Number(existing.rows[0].id)
      : Number((await pool.query('INSERT INTO conversations (user_id) VALUES ($1) RETURNING id', [req.user!.id])).rows[0].id);
    const inserted = await pool.query(
      `INSERT INTO messages (conversation_id, user_id, body, sender) VALUES ($1, $2, $3, 'customer') RETURNING id, created_at`,
      [conversationId, req.user!.id, body.body],
    );
    res.status(201).json({
      message: { id: Number(inserted.rows[0].id), body: body.body, sender: 'customer', createdAt: new Date(inserted.rows[0].created_at).toISOString() },
    });
  }));

  app.post('/api/contact', asyncHandler(async (req, res) => {
    const body = parseBody<{ name: string; email: string; message: string }>(
      z.object({
        name: z.string().trim().min(2).max(200),
        email: z.string().trim().email().max(255),
        message: z.string().trim().min(5).max(4000),
      }),
      req.body,
    );
    await pool.query('INSERT INTO contact_messages (name, email, message) VALUES ($1, $2, $3)', [body.name, body.email.toLowerCase(), body.message]);
    res.status(201).json({ ok: true });
  }));

  app.get('/api/media/:name', asyncHandler(async (req, res) => {
    const name = req.params.name;
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) throw new HttpError(400, 'Invalid file');
    const row = await pool.query('SELECT mime, stored_name, bytes FROM media WHERE stored_name = $1', [name]);
    if (!row.rowCount) throw new HttpError(404, 'Not found');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');
    if (row.rows[0].bytes) {
      res.type(row.rows[0].mime);
      res.send(row.rows[0].bytes);
      return;
    }
    const remote = publicMediaUrl(config, String(row.rows[0].stored_name));
    if (remote) {
      res.redirect(302, remote);
      return;
    }
    const dir = path.resolve(config.uploadDir);
    const full = path.resolve(dir, row.rows[0].stored_name);
    if (!full.startsWith(`${dir}${path.sep}`)) throw new HttpError(400, 'Invalid file');
    res.type(row.rows[0].mime);
    res.sendFile(full);
  }));

  app.get('/api/admin/stats', auth(config, true), asyncHandler(async (_req, res) => {
    const [products, orders, customers, featured, revenue, messages] = await Promise.all([
      pool.query('SELECT COUNT(*)::int AS count FROM products'),
      pool.query('SELECT COUNT(*)::int AS count FROM orders'),
      pool.query(`SELECT COUNT(*)::int AS count FROM users WHERE role = 'customer'`),
      pool.query('SELECT COUNT(*)::int AS count FROM featured_products'),
      pool.query(`SELECT COALESCE(SUM(total), 0)::text AS sum FROM orders WHERE status IN ('paid', 'processing', 'shipped', 'delivered')`),
      pool.query(`SELECT COUNT(*)::int AS count FROM messages WHERE sender = 'customer' AND read_at IS NULL`),
    ]);
    res.json({
      products: products.rows[0].count,
      orders: orders.rows[0].count,
      customers: customers.rows[0].count,
      featured: featured.rows[0].count,
      revenueKsh: money(revenue.rows[0].sum),
      unreadMessages: messages.rows[0].count,
    });
  }));

  app.get('/api/admin/activity', auth(config, true), asyncHandler(async (req, res) => {
    const { page, limit } = listParams(req);
    const count = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM activity_logs');
    const rows = await pool.query(
      `SELECT a.id, a.action, a.description, a.role, a.created_at, u.email
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.created_at DESC LIMIT $1 OFFSET $2`,
      [limit, (page - 1) * limit],
    );
    res.json({
      activity: rows.rows.map((row) => ({
        id: Number(row.id),
        action: row.action,
        description: row.description,
        role: row.role,
        email: row.email,
        createdAt: new Date(row.created_at).toISOString(),
      })),
      total: Number(count.rows[0]?.count || 0),
    });
  }));

  app.get('/api/admin/products', auth(config, true), asyncHandler(async (req, res) => {
    const { page, limit } = listParams(req);
    const result = await listProducts({ page, limit, sort: 'newest', search: searchText(req.query.search) || undefined });
    res.json(result);
  }));

  app.post('/api/admin/products', auth(config, true), asyncHandler(async (req, res) => {
    const body = parseBody<z.infer<typeof productSchema>>(productSchema, req.body);
    const category = await pool.query('SELECT id FROM categories WHERE slug = $1', [body.categorySlug]);
    if (!category.rowCount) throw new HttpError(400, 'Unknown collection');
    let slug = slugify(body.name);
    const clash = await pool.query('SELECT 1 FROM products WHERE slug = $1', [slug]);
    if (clash.rowCount) slug = `${slug}-${Date.now().toString().slice(-4)}`;
    const status = stockStatus(body.unitsAvailable);
    const inserted = await pool.query(
      `INSERT INTO products (name, slug, description, price_ksh, units_available, category_id, gender_category, stock_status, rating)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [body.name, slug, body.description, body.priceKsh, body.unitsAvailable, category.rows[0].id, body.genderCategory, status, body.rating ?? null],
    );
    const id = Number(inserted.rows[0].id);
    if (body.variants?.length) await setVariantStock(pool, id, body.variants as VariantInput[]);
    else {
      await writeOptions(id, body.sizes, body.colors);
      await rebuildStock(pool, id, body.sizes, body.colors, body.unitsAvailable);
    }
    await setFeatured(id, body.featured);
    await logActivity(req.user!.id, 'admin', 'product', `Added ${body.name}`, { productId: id }, clientIp(req));
    res.status(201).json({ product: await getProduct(String(id)) });
  }));

  app.patch('/api/admin/products/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) throw new HttpError(400, 'Invalid product');
    const existing = await pool.query('SELECT id, name FROM products WHERE id = $1', [id]);
    if (!existing.rowCount) throw new HttpError(404, 'Product not found');
    const body = parseBody<z.infer<typeof productSchema>>(productSchema, req.body);
    const category = await pool.query('SELECT id FROM categories WHERE slug = $1', [body.categorySlug]);
    if (!category.rowCount) throw new HttpError(400, 'Unknown collection');
    await pool.query(
      `UPDATE products
       SET name = $1, description = $2, price_ksh = $3, units_available = $4, category_id = $5,
           gender_category = $6, stock_status = $7, rating = $8
       WHERE id = $9`,
      [body.name, body.description, body.priceKsh, body.unitsAvailable, category.rows[0].id, body.genderCategory, stockStatus(body.unitsAvailable), body.rating ?? null, id],
    );
    await syncProductOptions(pool, id, body.sizes, body.colors, body.variants as VariantInput[] | undefined, body.unitsAvailable);
    await setFeatured(id, body.featured);
    await logActivity(req.user!.id, 'admin', 'product', `Updated ${body.name}`, { productId: id }, clientIp(req));
    res.json({ product: await getProduct(String(id)) });
  }));

  app.delete('/api/admin/products/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const deleted = await pool.query('DELETE FROM products WHERE id = $1 RETURNING name', [id]);
    if (!deleted.rowCount) throw new HttpError(404, 'Product not found');
    await logActivity(req.user!.id, 'admin', 'product', `Deleted ${deleted.rows[0].name}`, { productId: id }, clientIp(req));
    res.json({ ok: true });
  }));

  app.patch('/api/admin/products/:id/stock', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const body = parseBody<{ variants: VariantInput[] }>(
      z.object({
        variants: z.array(z.object({
          size: z.string().trim().max(20),
          color: z.string().trim().max(80),
          units: z.number().int().min(0).max(1_000_000),
        })).min(1).max(200),
      }),
      req.body,
    );
    const product = await pool.query('SELECT id FROM products WHERE id = $1', [id]);
    if (!product.rowCount) throw new HttpError(404, 'Product not found');
    await setVariantStock(pool, id, body.variants);
    await logActivity(req.user!.id, 'admin', 'product', `Updated stock for product ${id}`, { productId: id }, clientIp(req));
    const updated = await getProduct(String(id));
    res.json({ product: updated });
  }));

  app.get('/api/admin/products/:id/media', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const product = await pool.query('SELECT id, video_path FROM products WHERE id = $1', [id]);
    if (!product.rowCount) throw new HttpError(404, 'Product not found');
    const images = await pool.query(
      'SELECT id, path, sort_order, is_primary FROM product_images WHERE product_id = $1 ORDER BY sort_order, id',
      [id],
    );
    res.json({
      images: images.rows.map((row) => ({
        id: Number(row.id),
        path: row.path,
        sortOrder: Number(row.sort_order),
        isPrimary: Boolean(row.is_primary),
      })),
      video: product.rows[0].video_path ? { path: product.rows[0].video_path } : null,
    });
  }));

  app.patch('/api/admin/products/:id/images/:imageId', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const imageId = Number(req.params.imageId);
    const body = parseBody<{ isPrimary?: boolean; sortOrder?: number }>(
      z.object({
        isPrimary: z.boolean().optional(),
        sortOrder: z.number().int().min(0).max(9999).optional(),
      }),
      req.body,
    );
    const image = await pool.query('SELECT id FROM product_images WHERE id = $1 AND product_id = $2', [imageId, id]);
    if (!image.rowCount) throw new HttpError(404, 'Image not found');
    await withTx(async (client) => {
      if (body.isPrimary === true) {
        await client.query('UPDATE product_images SET is_primary = false WHERE product_id = $1', [id]);
      }
      const changes: string[] = [];
      const params: unknown[] = [];
      if (body.isPrimary !== undefined) {
        params.push(body.isPrimary);
        changes.push(`is_primary = $${params.length}`);
      }
      if (body.sortOrder !== undefined) {
        params.push(body.sortOrder);
        changes.push(`sort_order = $${params.length}`);
      }
      if (!changes.length) return;
      params.push(imageId, id);
      await client.query(
        `UPDATE product_images SET ${changes.join(', ')} WHERE id = $${params.length - 1} AND product_id = $${params.length}`,
        params,
      );
    });
    res.json({ ok: true });
  }));

  app.delete('/api/admin/products/:id/images/:imageId', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const imageId = Number(req.params.imageId);
    const image = await pool.query('SELECT id, path FROM product_images WHERE id = $1 AND product_id = $2', [imageId, id]);
    if (!image.rowCount) throw new HttpError(404, 'Image not found');
    const pathValue = String(image.rows[0].path);
    const storedName = pathValue.startsWith('/api/media/') ? pathValue.slice('/api/media/'.length) : '';
    await withTx(async (client) => {
      await client.query('DELETE FROM product_images WHERE id = $1', [imageId]);
      if (storedName) {
        await client.query('DELETE FROM media WHERE stored_name = $1', [storedName]);
      }
    });
    if (storedName && /^[a-zA-Z0-9._-]+$/.test(storedName)) {
      await deleteMediaObject(config, storedName).catch(() => undefined);
    }
    await logActivity(req.user!.id, 'admin', 'product', `Removed image from product ${id}`, { productId: id }, clientIp(req));
    res.json({ ok: true });
  }));

  app.post('/api/admin/products/:id/images', auth(config, true), upload.single('file'), asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose an image');
    const id = Number(req.params.id);
    const product = await pool.query('SELECT id FROM products WHERE id = $1', [id]);
    if (!product.rowCount) throw new HttpError(404, 'Product not found');
    const saved = await saveUpload(req.file, 'image', req.user!.id, config);
    const count = await pool.query('SELECT COUNT(*)::int AS count FROM product_images WHERE product_id = $1', [id]);
    await pool.query(
      `INSERT INTO product_images (product_id, path, sort_order, is_primary) VALUES ($1, $2, $3, $4)`,
      [id, saved.path, count.rows[0].count, count.rows[0].count === 0],
    );
    res.status(201).json(saved);
  }));

  app.post('/api/admin/products/:id/video', auth(config, true), upload.single('file'), asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a video');
    const id = Number(req.params.id);
    const product = await pool.query('SELECT id FROM products WHERE id = $1', [id]);
    if (!product.rowCount) throw new HttpError(404, 'Product not found');
    const saved = await saveUpload(req.file, 'video', req.user!.id, config);
    await pool.query('UPDATE products SET video_path = $1 WHERE id = $2', [saved.path, id]);
    res.status(201).json(saved);
  }));

  app.post('/api/admin/media', auth(config, true), upload.single('file'), asyncHandler(async (req, res) => {
    if (!req.file) throw new HttpError(400, 'Choose a file');
    const kind = req.body?.kind === 'video' || req.body?.kind === 'ad' ? req.body.kind : 'image';
    const saved = await saveUpload(req.file, kind, req.user!.id, config);
    await logActivity(req.user!.id, 'admin', 'media', `Uploaded ${saved.kind}`, { mediaId: saved.id }, clientIp(req));
    res.status(201).json(saved);
  }));

  app.get('/api/admin/media', auth(config, true), asyncHandler(async (req, res) => {
    const { page, limit } = listParams(req);
    const search = searchText(req.query.search);
    const params: unknown[] = [search ? `%${search}%` : '%'];
    const count = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM media WHERE original_name ILIKE $1',
      params,
    );
    params.push(limit, (page - 1) * limit);
    const rows = await pool.query(
      `SELECT id, kind, original_name, stored_name, is_active, created_at FROM media
       WHERE original_name ILIKE $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      params,
    );
    res.json({ media: rows.rows.map(mediaMapper), total: Number(count.rows[0]?.count || 0) });
  }));

  app.patch('/api/admin/media/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const body = parseBody<{ isActive: boolean }>(
      z.object({ isActive: z.boolean() }),
      req.body,
    );
    const updated = await pool.query(
      'UPDATE media SET is_active = $1 WHERE id = $2 RETURNING id, kind, original_name, stored_name, is_active, created_at',
      [body.isActive, id],
    );
    if (!updated.rowCount) throw new HttpError(404, 'Media not found');
    await logActivity(req.user!.id, 'admin', 'media', `${body.isActive ? 'Activated' : 'Hidden'} media ${id}`, { mediaId: id }, clientIp(req));
    res.json({ media: mediaMapper(updated.rows[0]) });
  }));

  app.delete('/api/admin/media/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const found = await pool.query('SELECT stored_name FROM media WHERE id = $1', [id]);
    if (!found.rowCount) throw new HttpError(404, 'Media not found');
    const storedName = String(found.rows[0].stored_name);
    if (!/^[a-zA-Z0-9._-]+$/.test(storedName)) throw new HttpError(400, 'Invalid file');
    const pathValue = `/api/media/${storedName}`;
    await withTx(async (client) => {
      await client.query('DELETE FROM product_images WHERE path = $1', [pathValue]);
      await client.query('UPDATE products SET video_path = NULL WHERE video_path = $1', [pathValue]);
      await client.query('DELETE FROM media WHERE id = $1', [id]);
    });
    await deleteMediaObject(config, storedName).catch(() => undefined);
    await logActivity(req.user!.id, 'admin', 'media', `Deleted media ${id}`, { mediaId: id }, clientIp(req));
    res.json({ ok: true });
  }));

  app.get('/api/admin/orders', auth(config, true), asyncHandler(async (req, res) => {
    const { page, limit } = listParams(req);
    const search = searchText(req.query.search);
    const status = typeof req.query.status === 'string' && /^(pending|paid|processing|shipped|delivered|cancelled)$/.test(req.query.status)
      ? req.query.status
      : '';
    const where: string[] = [];
    const params: unknown[] = [];
    if (search) {
      params.push(`%${search}%`);
      where.push(`(o.customer_name ILIKE $${params.length} OR o.customer_email ILIKE $${params.length} OR o.id::text LIKE $${params.length})`);
    }
    if (status) {
      params.push(status);
      where.push(`o.status = $${params.length}`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const count = await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM orders o ${whereSql}`, params);
    const listParamsValues = [...params, limit, (page - 1) * limit];
    const rows = await pool.query(
      `SELECT o.*, COALESCE((
         SELECT json_agg(json_build_object(
           'productName', i.product_name, 'quantity', i.quantity, 'unitPrice', i.unit_price, 'size', i.size, 'color', i.color, 'image', i.image
         ) ORDER BY i.id) FROM order_items i WHERE i.order_id = o.id
       ), '[]'::json) AS items
       FROM orders o ${whereSql} ORDER BY o.created_at DESC LIMIT $${listParamsValues.length - 1} OFFSET $${listParamsValues.length}`,
      listParamsValues,
    );
    res.json({ orders: rows.rows.map((row) => orderMapper(row)), total: Number(count.rows[0]?.count || 0) });
  }));

  app.get('/api/admin/orders/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const rows = await pool.query(
      `SELECT o.*, COALESCE((
         SELECT json_agg(json_build_object(
           'productName', i.product_name, 'quantity', i.quantity, 'unitPrice', i.unit_price,
           'size', i.size, 'color', i.color, 'image', i.image
         ) ORDER BY i.id) FROM order_items i WHERE i.order_id = o.id
       ), '[]'::json) AS items
       FROM orders o WHERE o.id = $1`,
      [id],
    );
    if (!rows.rowCount) throw new HttpError(404, 'Order not found');
    const payments = await pool.query(
      `SELECT id, provider, reference, amount, status, channel, refund_reference, created_at
       FROM payments WHERE order_id = $1 ORDER BY id`,
      [id],
    );
    await pool.query('UPDATE orders SET admin_viewed = true WHERE id = $1', [id]);
    res.json({
      order: {
        ...orderMapper(rows.rows[0]),
        customerPhone: rows.rows[0].customer_phone,
        payments: payments.rows.map((payment) => ({
          id: Number(payment.id),
          provider: payment.provider,
          reference: payment.reference,
          amountKsh: money(payment.amount as string),
          status: payment.status,
          channel: payment.channel,
          refundReference: payment.refund_reference,
          createdAt: new Date(payment.created_at as string).toISOString(),
        })),
      },
    });
  }));

  app.patch('/api/admin/orders/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const body = parseBody<{ status: string }>(
      z.object({ status: z.enum(['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled']) }),
      req.body,
    );
    if (body.status === 'cancelled') await refundPaidOrder(id, config);
    const updated = await withTx(async (client) => {
      const current = await client.query('SELECT id, status, customer_email FROM orders WHERE id = $1 FOR UPDATE', [id]);
      if (!current.rowCount) throw new HttpError(404, 'Order not found');
      const previous = current.rows[0].status as string;
      if (previous === 'cancelled' && body.status !== 'cancelled') {
        const payment = await client.query(`SELECT status FROM payments WHERE order_id = $1`, [id]);
        if (payment.rows[0]?.status === 'refunded') throw new HttpError(409, 'A refunded order cannot be reopened');
      }
      if (previous !== 'cancelled' && body.status === 'cancelled') await restoreStock(id, client);
      if (previous === 'cancelled' && body.status !== 'cancelled') {
        const items = await client.query<{ product_id: number | null; quantity: number; size: string | null; color: string | null }>(
          'SELECT product_id, quantity, size, color FROM order_items WHERE order_id = $1',
          [id],
        );
        for (const item of items.rows) {
          if (!item.product_id) continue;
          const ok = await changeVariantStock(client, item.product_id, item.size || '', item.color || '', -Number(item.quantity));
          if (!ok) throw new HttpError(409, 'Not enough stock to reopen this order');
          await client.query('UPDATE products SET sold_count = sold_count + $1 WHERE id = $2', [item.quantity, item.product_id]);
        }
      }
      const row = await client.query(
        `UPDATE orders SET status = $1, admin_viewed = true WHERE id = $2 RETURNING *`,
        [body.status, id],
      );
      return row.rows[0];
    });
    await sendMail(config, String(updated.customer_email), `Grenel Boutique order ${id} is ${body.status}`, `Your order ${id} is now ${body.status}.`);
    await logActivity(req.user!.id, 'admin', 'order', `Order ${id} marked ${body.status}`, { orderId: id }, clientIp(req));
    res.json({ order: orderMapper({ ...updated, items: [] }) });
  }));

  app.get('/api/admin/customers', auth(config, true), asyncHandler(async (req, res) => {
    const { page, limit } = listParams(req);
    const search = searchText(req.query.search);
    const where = search ? `AND (u.name ILIKE $1 OR u.email ILIKE $1 OR u.phone ILIKE $1)` : '';
    const params = search ? [`%${search}%`] : [];
    const count = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users u WHERE u.role = 'customer' ${where}`,
      params,
    );
    const listValues = [...params, limit, (page - 1) * limit];
    const rows = await pool.query(
      `SELECT u.id, u.name, u.email, u.phone, u.created_at, COUNT(o.id)::int AS orders
       FROM users u
       LEFT JOIN orders o ON o.user_id = u.id
       WHERE u.role = 'customer' ${where}
       GROUP BY u.id
       ORDER BY u.created_at DESC LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );
    res.json({
      customers: rows.rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        email: row.email,
        phone: row.phone,
        orders: row.orders,
        createdAt: new Date(row.created_at).toISOString(),
      })),
      total: Number(count.rows[0]?.count || 0),
    });
  }));

  app.get('/api/admin/customers/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const user = await pool.query(
      `SELECT id, name, email, phone, address, created_at FROM users WHERE id = $1 AND role = 'customer'`,
      [id],
    );
    if (!user.rowCount) throw new HttpError(404, 'Customer not found');
    const orders = await pool.query(
      `SELECT id, customer_name, total, payment_method, status, created_at FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
      [id],
    );
    const lifetime = await pool.query<{ sum: string }>(
      `SELECT COALESCE(SUM(total), 0)::text AS sum FROM orders WHERE user_id = $1 AND status IN ('paid', 'processing', 'shipped', 'delivered')`,
      [id],
    );
    const row = user.rows[0];
    res.json({
      customer: {
        id: Number(row.id),
        name: row.name,
        email: row.email,
        phone: row.phone,
        address: row.address,
        createdAt: new Date(row.created_at).toISOString(),
      },
      lifetimeValueKsh: money(lifetime.rows[0].sum),
      orders: orders.rows.map((order) => ({
        id: Number(order.id),
        customerName: order.customer_name,
        total: money(order.total as string),
        paymentMethod: order.payment_method,
        status: order.status,
        createdAt: new Date(order.created_at).toISOString(),
      })),
    });
  }));

  app.delete('/api/admin/customers/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user!.id) throw new HttpError(400, 'You cannot delete your own account');
    const deleted = await pool.query(`DELETE FROM users WHERE id = $1 AND role = 'customer' RETURNING email`, [id]);
    if (!deleted.rowCount) throw new HttpError(404, 'Customer not found');
    await logActivity(req.user!.id, 'admin', 'customer', `Removed customer ${deleted.rows[0].email}`, {}, clientIp(req));
    res.json({ ok: true });
  }));

  app.post('/api/admin/users', auth(config, true), asyncHandler(async (req, res) => {
    const body = parseBody<{ name: string; email: string; password: string; role: 'customer' | 'admin' | 'cashier' }>(
      z.object({
        name: z.string().trim().min(2).max(255),
        email: z.string().trim().email().max(255),
        password: passwordSchema,
        role: z.enum(['customer', 'admin', 'cashier']),
      }),
      req.body,
    );
    const hash = await bcrypt.hash(body.password, config.bcryptRounds);
    try {
      const inserted = await pool.query(
        `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING id, email, role`,
        [body.name, body.email.toLowerCase(), hash, body.role],
      );
      await logActivity(req.user!.id, 'admin', 'user', `Created ${body.role} ${inserted.rows[0].email}`, {}, clientIp(req));
      res.status(201).json({ user: { id: Number(inserted.rows[0].id), email: inserted.rows[0].email, role: inserted.rows[0].role } });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && (error as { code?: string }).code === '23505') {
        throw new HttpError(409, 'Email is already registered');
      }
      throw error;
    }
  }));

  app.get('/api/admin/users', auth(config, true), asyncHandler(async (req, res) => {
    const { page, limit } = listParams(req);
    const search = searchText(req.query.search);
    const role = typeof req.query.role === 'string' && ['admin', 'cashier', 'customer'].includes(req.query.role)
      ? req.query.role
      : '';
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length})`);
    }
    if (role) {
      params.push(role);
      conditions.push(`role = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const count = await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM users ${where}`, params);
    const listValues = [...params, limit, (page - 1) * limit];
    const rows = await pool.query(
      `SELECT id, name, email, phone, role, created_at, updated_at FROM users ${where} ORDER BY id LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );
    res.json({
      users: rows.rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        email: row.email,
        phone: row.phone,
        role: row.role,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
      })),
      total: Number(count.rows[0]?.count || 0),
    });
  }));

  app.patch('/api/admin/users/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const body = parseBody<{ name?: string; email?: string; role?: 'admin' | 'cashier' | 'customer'; password?: string }>(
      z.object({
        name: z.string().trim().min(2).max(255).optional(),
        email: z.string().trim().email().max(255).optional(),
        role: z.enum(['admin', 'cashier', 'customer']).optional(),
        password: passwordSchema.optional(),
      }),
      req.body,
    );
    if (id === req.user!.id && body.role && body.role !== 'admin') {
      throw new HttpError(400, 'You cannot remove your own admin role');
    }
    const existing = await pool.query('SELECT id, role FROM users WHERE id = $1', [id]);
    if (!existing.rowCount) throw new HttpError(404, 'User not found');
    if (existing.rows[0].role === 'admin' && body.role && body.role !== 'admin') {
      const admins = await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM users WHERE role = 'admin'`);
      if (Number(admins.rows[0].count) <= 1) throw new HttpError(409, 'At least one admin is required');
    }
    const hash = body.password ? await bcrypt.hash(body.password, config.bcryptRounds) : null;
    try {
      const updated = await pool.query(
        `UPDATE users SET
           name = COALESCE($1, name), email = COALESCE($2, email), role = COALESCE($3, role),
           password_hash = COALESCE($4, password_hash), updated_at = now()
         WHERE id = $5 RETURNING id, name, email, phone, role, created_at, updated_at`,
        [body.name ?? null, body.email?.toLowerCase() ?? null, body.role ?? null, hash, id],
      );
      if (body.password) await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [id]);
      await logActivity(req.user!.id, 'admin', 'user', `Updated ${updated.rows[0].email}`, { userId: id }, clientIp(req));
      const row = updated.rows[0];
      res.json({
        user: {
          id: Number(row.id), name: row.name, email: row.email, phone: row.phone, role: row.role,
          createdAt: new Date(row.created_at).toISOString(),
          updatedAt: new Date(row.updated_at).toISOString(),
        },
      });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && (error as { code?: string }).code === '23505') {
        throw new HttpError(409, 'Email is already registered');
      }
      throw error;
    }
  }));

  app.delete('/api/admin/users/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (id === req.user!.id) throw new HttpError(400, 'You cannot delete your own account');
    const deleted = await pool.query('DELETE FROM users WHERE id = $1 RETURNING email, role', [id]);
    if (!deleted.rowCount) throw new HttpError(404, 'User not found');
    await logActivity(req.user!.id, 'admin', 'user', `Deleted ${deleted.rows[0].email}`, { userId: id }, clientIp(req));
    res.json({ ok: true });
  }));

  app.post('/api/auth/password', auth(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ currentPassword: string; newPassword: string }>(
      z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema }),
      req.body,
    );
    const row = await pool.query<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = $1', [req.user!.id]);
    if (!row.rowCount || !(await bcrypt.compare(body.currentPassword, row.rows[0].password_hash))) {
      throw new HttpError(400, 'Current password is incorrect');
    }
    const hash = await bcrypt.hash(body.newPassword, config.bcryptRounds);
    await pool.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [hash, req.user!.id]);
    await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [req.user!.id]);
    res.json({ ok: true });
  }));

  app.get('/api/admin/conversations', auth(config, true), asyncHandler(async (_req, res) => {
    const rows = await pool.query(
      `SELECT c.id, u.name, u.email,
              (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_body,
              (SELECT COUNT(*)::int FROM messages m WHERE m.conversation_id = c.id AND m.sender = 'customer' AND m.read_at IS NULL) AS unread
       FROM conversations c
       JOIN users u ON u.id = c.user_id
       ORDER BY c.id DESC`,
    );
    res.json({
      conversations: rows.rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        email: row.email,
        lastBody: row.last_body,
        unread: row.unread,
      })),
    });
  }));

  app.get('/api/admin/conversations/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await pool.query(
      `UPDATE messages SET read_at = now() WHERE conversation_id = $1 AND sender = 'customer' AND read_at IS NULL`,
      [id],
    );
    const rows = await pool.query(
      `SELECT id, body, sender, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC`,
      [id],
    );
    res.json({
      messages: rows.rows.map((row) => ({
        id: Number(row.id),
        body: row.body,
        sender: row.sender,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  }));

  app.post('/api/admin/conversations/:id', auth(config, true), asyncHandler(async (req, res) => {
    const body = parseBody<{ body: string }>(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
    const id = Number(req.params.id);
    const conversation = await pool.query('SELECT user_id FROM conversations WHERE id = $1', [id]);
    if (!conversation.rowCount) throw new HttpError(404, 'Conversation not found');
    const inserted = await pool.query(
      `INSERT INTO messages (conversation_id, user_id, body, sender) VALUES ($1, $2, $3, 'admin') RETURNING id, created_at`,
      [id, req.user!.id, body.body],
    );
    res.status(201).json({
      message: { id: Number(inserted.rows[0].id), body: body.body, sender: 'admin', createdAt: new Date(inserted.rows[0].created_at).toISOString() },
    });
  }));

  app.get('/api/admin/contacts', auth(config, true), asyncHandler(async (req, res) => {
    const { page, limit } = listParams(req);
    const search = searchText(req.query.search);
    const params = search ? [`%${search}%`] : [];
    const where = search ? 'WHERE name ILIKE $1 OR email ILIKE $1 OR message ILIKE $1' : '';
    const count = await pool.query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM contact_messages ${where}`, params);
    const listValues = [...params, limit, (page - 1) * limit];
    const rows = await pool.query(
      `SELECT id, name, email, message, created_at FROM contact_messages ${where} ORDER BY created_at DESC LIMIT $${listValues.length - 1} OFFSET $${listValues.length}`,
      listValues,
    );
    res.json({
      contacts: rows.rows.map((row) => ({
        id: Number(row.id),
        name: row.name,
        email: row.email,
        message: row.message,
        createdAt: new Date(row.created_at).toISOString(),
      })),
      total: Number(count.rows[0]?.count || 0),
    });
  }));

  app.delete('/api/admin/contacts/:id', auth(config, true), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const deleted = await pool.query('DELETE FROM contact_messages WHERE id = $1 RETURNING id', [id]);
    if (!deleted.rowCount) throw new HttpError(404, 'Contact message not found');
    await logActivity(req.user!.id, 'admin', 'contact', `Deleted contact message ${id}`, { contactId: id }, clientIp(req));
    res.json({ ok: true });
  }));

  app.get('/api/admin/settings', auth(config, true), asyncHandler(async (_req, res) => {
    res.json(await shopSettings(config));
  }));

  app.patch('/api/admin/settings', auth(config, true), asyncHandler(async (req, res) => {
    const body = parseBody<{ shopName?: string; shopAddress?: string; shopPhone?: string; shopKraPin?: string; vatRegistered?: boolean }>(
      z.object({
        shopName: z.string().trim().min(2).max(120).optional(),
        shopAddress: z.string().trim().min(2).max(500).optional(),
        shopPhone: z.string().trim().max(64).optional(),
        shopKraPin: z.string().trim().max(30).optional(),
        vatRegistered: z.boolean().optional(),
      }),
      req.body,
    );
    await pool.query(
      `UPDATE shop_settings SET
         shop_name = COALESCE($1, shop_name), shop_address = COALESCE($2, shop_address),
         shop_phone = COALESCE($3, shop_phone), shop_kra_pin = COALESCE($4, shop_kra_pin),
         vat_registered = COALESCE($5, vat_registered), updated_at = now()
       WHERE id = 1`,
      [body.shopName ?? null, body.shopAddress ?? null, body.shopPhone ?? null, body.shopKraPin ?? null, body.vatRegistered ?? null],
    );
    await logActivity(req.user!.id, 'admin', 'settings', 'Updated shop settings', {}, clientIp(req));
    res.json(await shopSettings(config));
  }));

  app.get('/api/pos/config', staff(config), asyncHandler(async (_req, res) => {
    res.json({
      shopName: config.shopName,
      shopAddress: config.shopAddress,
      shopPhone: config.shopPhone,
      kraPin: config.shopKraPin || null,
      vatRegistered: config.vatRegistered,
      vatRate: 0.16,
      mpesaMock: config.mpesaMock,
      currency: 'KES',
    });
  }));

  app.get('/api/pos/shift', staff(config), asyncHandler(async (req, res) => {
    res.json({ shift: await currentShift(req.user!.id) });
  }));

  app.post('/api/pos/shift/open', staff(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ openingFloat: number }>(
      z.object({ openingFloat: z.number().min(0).max(1000000) }),
      req.body,
    );
    const shift = await openShift(req.user!.id, body.openingFloat);
    await logActivity(req.user!.id, req.user!.role, 'pos', 'Opened till', { shiftId: shift.id }, clientIp(req));
    res.status(201).json({ shift });
  }));

  app.post('/api/pos/shift/close', staff(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ closingCash: number; notes?: string }>(
      z.object({ closingCash: z.number().min(0).max(10000000), notes: z.string().trim().max(400).optional() }),
      req.body,
    );
    const shift = await closeShift(req.user!.id, body.closingCash, body.notes);
    await logActivity(req.user!.id, req.user!.role, 'pos', 'Closed till', { shiftId: shift.id }, clientIp(req));
    res.json({ shift });
  }));

  app.get('/api/pos/customers', staff(config), asyncHandler(async (req, res) => {
    const phone = String(req.query.phone || '');
    res.json({ customer: await lookupCustomer(phone) });
  }));

  app.post('/api/pos/mpesa/stk', staff(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ phone: string; amount: number }>(
      z.object({ phone: z.string().trim().min(9).max(20), amount: z.number().positive().max(1000000) }),
      req.body,
    );
    res.status(201).json(await startStkPush(config, req.user!.id, body.phone, body.amount));
  }));

  app.get('/api/pos/mpesa/stk/:id', staff(config), asyncHandler(async (req, res) => {
    res.json(await stkStatus(req.params.id, req.user!.id));
  }));

  app.post('/api/pos/mpesa/callback', asyncHandler(async (req, res) => {
    const secret = typeof req.query.secret === 'string' ? req.query.secret : undefined;
    res.json(await applyStkCallback(config, secret, req.body));
  }));

  app.post('/api/pos/sales', staff(config), asyncHandler(async (req, res) => {
    const body = parseBody<{
      items: { productId: number; size: string; color: string; quantity: number }[];
      payments: { method: 'cash' | 'mpesa' | 'card' | 'bank'; amount: number; tendered?: number; mpesaPhone?: string; mpesaCode?: string; reference?: string }[];
      discount?: number;
      discountReason?: string;
      customerName?: string;
      customerPhone?: string;
      customerKraPin?: string;
    }>(
      z.object({
        items: z.array(z.object({
          productId: z.number().int().positive(),
          size: z.string().trim().max(20).default(''),
          color: z.string().trim().max(80).default(''),
          quantity: z.number().int().min(1).max(20),
        })).min(1).max(40),
        payments: z.array(z.object({
          method: z.enum(['cash', 'mpesa', 'card', 'bank']),
          amount: z.number().positive(),
          tendered: z.number().min(0).optional(),
          mpesaPhone: z.string().trim().max(20).optional(),
          mpesaCode: z.string().trim().max(20).optional(),
          reference: z.string().trim().max(80).optional(),
        })).min(1).max(4),
        discount: z.number().min(0).optional(),
        discountReason: z.string().trim().max(200).optional(),
        customerName: z.string().trim().max(200).optional(),
        customerPhone: z.string().trim().max(20).optional(),
        customerKraPin: z.string().trim().max(20).optional(),
      }),
      req.body,
    );
    const saleId = await completeSale(req.user!, body);
    await logActivity(req.user!.id, req.user!.role, 'pos', `Till sale ${saleId}`, { saleId }, clientIp(req));
    res.status(201).json({ receipt: await saleReceipt(config, saleId) });
  }));

  app.get('/api/pos/sales/:receiptNo', staff(config), asyncHandler(async (req, res) => {
    const saleId = await findSaleByReceipt(req.params.receiptNo);
    res.json({ receipt: await saleReceipt(config, saleId) });
  }));

  app.post('/api/pos/sales/:receiptNo/returns', staff(config), asyncHandler(async (req, res) => {
    const saleId = await findSaleByReceipt(req.params.receiptNo);
    const body = parseBody<{
      reason: string;
      refundMethod: 'cash' | 'mpesa' | 'card' | 'bank';
      items: { saleItemId: number; quantity: number }[];
    }>(
      z.object({
        reason: z.string().trim().min(3).max(200),
        refundMethod: z.enum(['cash', 'mpesa', 'card', 'bank']),
        items: z.array(z.object({
          saleItemId: z.number().int().positive(),
          quantity: z.number().int().min(1).max(20),
        })).min(1),
      }),
      req.body,
    );
    const result = await returnSale(req.user!, saleId, body);
    await logActivity(req.user!.id, req.user!.role, 'pos', `Return on ${req.params.receiptNo}`, result, clientIp(req));
    res.status(201).json(result);
  }));

  app.post('/api/pos/sales/:receiptNo/void', auth(config, true), asyncHandler(async (req, res) => {
    const saleId = await findSaleByReceipt(req.params.receiptNo);
    await voidSale(req.user!, saleId);
    await logActivity(req.user!.id, 'admin', 'pos', `Voided ${req.params.receiptNo}`, { saleId }, clientIp(req));
    res.json({ receipt: await saleReceipt(config, saleId) });
  }));

  app.get('/api/pos/report', staff(config), asyncHandler(async (req, res) => {
    const day = typeof req.query.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.day) ? req.query.day : undefined;
    const mine = req.user!.role === 'cashier' || req.query.scope === 'mine';
    res.json({ report: await shiftReport(mine ? req.user!.id : null, day) });
  }));

  app.get('/api/pos/held', staff(config), asyncHandler(async (req, res) => {
    const rows = await pool.query(
      `SELECT id, label, payload, created_at FROM pos_held_sales WHERE cashier_id = $1 ORDER BY id DESC`,
      [req.user!.id],
    );
    res.json({
      held: rows.rows.map((row) => ({
        id: Number(row.id),
        label: row.label,
        payload: row.payload,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    });
  }));

  app.post('/api/pos/held', staff(config), asyncHandler(async (req, res) => {
    const body = parseBody<{ label: string; payload: unknown }>(
      z.object({ label: z.string().trim().min(1).max(80), payload: z.unknown() }),
      req.body,
    );
    const inserted = await pool.query(
      `INSERT INTO pos_held_sales (cashier_id, label, payload) VALUES ($1, $2, $3::jsonb) RETURNING id`,
      [req.user!.id, body.label, JSON.stringify(body.payload ?? {})],
    );
    res.status(201).json({ id: Number(inserted.rows[0].id) });
  }));

  app.delete('/api/pos/held/:id', staff(config), asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const deleted = await pool.query(`DELETE FROM pos_held_sales WHERE id = $1 AND cashier_id = $2 RETURNING id`, [id, req.user!.id]);
    if (!deleted.rowCount) throw new HttpError(404, 'Held sale not found');
    res.json({ ok: true });
  }));

  const frontendDir = [
    process.env.FRONTEND_DIST,
    path.resolve(process.cwd(), 'frontend/dist'),
    path.resolve(process.cwd(), '../frontend/dist'),
    path.resolve(process.cwd(), 'public'),
  ].filter((candidate): candidate is string => Boolean(candidate))
    .map((candidate) => path.resolve(candidate))
    .find((candidate) => fs.existsSync(path.join(candidate, 'index.html')))
    || path.resolve(process.cwd(), 'frontend/dist');
  app.use(express.static(frontendDir, { index: false, fallthrough: true }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(frontendDir, 'index.html'), (error) => {
      if (error) next();
    });
  });

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err && typeof err === 'object' && 'name' in err && (err as { name: string }).name === 'MulterError') {
      res.status(400).json({ error: 'Upload rejected' });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, details: err.details });
      return;
    }
    console.error(err instanceof Error ? err.message : 'Unhandled error');
    res.status(500).json({ error: 'Something went wrong' });
  });

  return app;
}
