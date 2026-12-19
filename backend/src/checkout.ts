import crypto from 'crypto';
import type { AppConfig } from './config';
import { pool, withTx, type Queryable } from './db';
import { HttpError } from './errors';
import { mapProduct, type Product } from './catalog';
import { FREE_SHIPPING_THRESHOLD, findZone } from './shipping';
import { changeVariantStock, variantUnits } from './stock';
import { money } from './util';

export type LineInput = { productId: number; size: string; color: string; quantity: number };

export type CustomerInput = {
  name: string;
  email: string;
  phone: string;
  address: string;
};

export type PricedLine = {
  productId: number;
  productName: string;
  image: string | null;
  color: string;
  size: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export type Quote = {
  lines: PricedLine[];
  subtotal: number;
  shippingCost: number;
  total: number;
  zone: { id: string; name: string; areas: string; cost: number };
};

type CheckoutMeta = {
  items: LineInput[];
  customer: CustomerInput;
  zoneId: string;
  userId: number | null;
};

function round(value: number) {
  return Math.round(value * 100) / 100;
}

export async function quoteCart(items: LineInput[], zoneId: string, db: Queryable = pool): Promise<Quote> {
  if (!items.length) throw new HttpError(400, 'Your cart is empty');
  if (items.length > 30) throw new HttpError(400, 'Too many items in the cart');
  const zone = findZone(zoneId);
  if (!zone) throw new HttpError(400, 'Choose a shipping zone');
  const ids = [...new Set(items.map((item) => item.productId))];
  const result = await db.query(
    `SELECT p.id, p.name, p.slug, p.description, p.price_ksh, p.units_available, p.stock_status,
            p.gender_category, p.rating, p.sold_count, p.video_path, p.video_thumbnail, p.created_at,
            c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
            false AS featured,
            COALESCE((
              SELECT json_agg(json_build_object('path', i.path, 'isPrimary', i.is_primary) ORDER BY i.is_primary DESC, i.id)
              FROM product_images i WHERE i.product_id = p.id
            ), '[]'::json) AS images,
            COALESCE((SELECT json_agg(s.size) FROM product_sizes s WHERE s.product_id = p.id), '[]'::json) AS sizes,
            COALESCE((SELECT json_agg(col.color) FROM product_colors col WHERE col.product_id = p.id), '[]'::json) AS colors,
            '[]'::json AS variants
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.id = ANY($1::int[])`,
    [ids],
  );
  const byId = new Map<number, Product>(result.rows.map((row) => [Number(row.id), mapProduct(row)]));
  const totals = new Map<number, number>();
  for (const item of items) totals.set(item.productId, (totals.get(item.productId) || 0) + item.quantity);
  const variantTotals = new Map<string, number>();
  for (const item of items) {
    const key = `${item.productId}\0${item.size}\0${item.color}`;
    variantTotals.set(key, (variantTotals.get(key) || 0) + item.quantity);
  }
  const lines: PricedLine[] = [];
  for (const item of items) {
    const product = byId.get(item.productId);
    if (!product) throw new HttpError(400, 'A product in your cart is no longer available');
    if (product.sizes.length && !product.sizes.includes(item.size)) {
      throw new HttpError(400, `Choose a valid size for ${product.name}`);
    }
    if (product.colors.length && !product.colors.includes(item.color)) {
      throw new HttpError(400, `Choose a valid colour for ${product.name}`);
    }
    const requested = totals.get(item.productId) || item.quantity;
    if (product.unitsAvailable < requested || product.stockStatus === 'out_of_stock') {
      throw new HttpError(409, `${product.name} does not have enough stock`);
    }
    const available = await variantUnits(db, item.productId, item.size, item.color);
    const variantRequested = variantTotals.get(`${item.productId}\0${item.size}\0${item.color}`) || item.quantity;
    if (available !== null && available < variantRequested) {
      throw new HttpError(409, `${product.name} does not have enough stock in size ${item.size || 'one size'} and ${item.color || 'the selected colour'}`);
    }
    const unitPrice = product.priceKsh;
    lines.push({
      productId: product.id,
      productName: product.name,
      image: product.image,
      color: item.color,
      size: item.size,
      quantity: item.quantity,
      unitPrice,
      lineTotal: round(unitPrice * item.quantity),
    });
  }
  const subtotal = round(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  const shippingCost = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : zone.cost;
  return {
    lines,
    subtotal,
    shippingCost,
    total: round(subtotal + shippingCost),
    zone,
  };
}

async function insertOrder(
  db: Queryable,
  quote: Quote,
  customer: CustomerInput,
  userId: number | null,
  paymentMethod: 'paystack' | 'on_delivery',
  status: 'pending' | 'paid',
) {
  const qtyByProduct = new Map<number, number>();
  for (const line of quote.lines) {
    qtyByProduct.set(line.productId, (qtyByProduct.get(line.productId) || 0) + line.quantity);
  }
  const locked = await db.query<{ id: number; units_available: number; name: string }>(
    `SELECT id, units_available, name FROM products WHERE id = ANY($1::int[]) FOR UPDATE`,
    [[...qtyByProduct.keys()]],
  );
  for (const [productId, quantity] of qtyByProduct) {
    const row = locked.rows.find((item) => Number(item.id) === productId);
    if (!row || Number(row.units_available) < quantity) {
      throw new HttpError(409, 'Stock changed. Review your cart and try again.');
    }
  }
  const order = await db.query<{ id: number; public_token: string }>(
    `INSERT INTO orders (
       user_id, customer_name, customer_email, customer_phone, shipping_address,
       shipping_zone, shipping_cost, subtotal, total, payment_method, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id, public_token`,
    [
      userId,
      customer.name,
      customer.email.toLowerCase(),
      customer.phone,
      customer.address,
      `${quote.zone.name} (${quote.zone.areas})`,
      quote.shippingCost,
      quote.subtotal,
      quote.total,
      paymentMethod,
      status,
    ],
  );
  const orderId = Number(order.rows[0].id);
  for (const line of quote.lines) {
    await db.query(
      `INSERT INTO order_items (order_id, product_id, product_name, image, color, size, quantity, unit_price)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [orderId, line.productId, line.productName, line.image, line.color, line.size, line.quantity, line.unitPrice],
    );
  }
  for (const line of quote.lines) {
    const ok = await changeVariantStock(db, line.productId, line.size, line.color, -line.quantity);
    if (!ok) throw new HttpError(409, 'Stock changed. Review your cart and try again.');
  }
  for (const [productId, quantity] of qtyByProduct) {
    await db.query('UPDATE products SET sold_count = sold_count + $1 WHERE id = $2', [quantity, productId]);
  }
  if (userId) {
    await db.query('DELETE FROM cart_items WHERE user_id = $1', [userId]);
  }
  return { id: orderId, publicToken: order.rows[0].public_token };
}

export async function placeCodOrder(items: LineInput[], zoneId: string, customer: CustomerInput, userId: number | null) {
  return withTx(async (client) => {
    const quote = await quoteCart(items, zoneId, client);
    const order = await insertOrder(client, quote, customer, userId, 'on_delivery', 'pending');
    await client.query(
      `INSERT INTO payments (order_id, provider, reference, email, amount, currency, status, channel, metadata)
       VALUES ($1, 'cod', $2, $3, $4, 'KES', 'pending', 'cash', $5::jsonb)`,
      [order.id, `COD-${order.id}-${Date.now()}`, customer.email.toLowerCase(), quote.total, JSON.stringify({ zoneId })],
    );
    return { ...order, total: quote.total, status: 'pending' as const, paymentMethod: 'on_delivery' as const };
  });
}

function newReference() {
  return `BX-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

export async function initializePaystack(
  items: LineInput[],
  zoneId: string,
  customer: CustomerInput,
  userId: number | null,
  config: AppConfig,
) {
  const quote = await quoteCart(items, zoneId);
  if (!config.paystackMock && !config.paystackSecretKey) {
    throw new HttpError(503, 'Card and M-PESA payments are not configured');
  }
  const reference = newReference();
  const metadata: CheckoutMeta = { items, customer, zoneId, userId };
  await pool.query(
    `INSERT INTO payments (provider, reference, email, amount, currency, status, metadata)
     VALUES ('paystack', $1, $2, $3, 'KES', 'pending', $4::jsonb)`,
    [reference, customer.email.toLowerCase(), quote.total, JSON.stringify(metadata)],
  );
  if (config.paystackMock) {
    return {
      reference,
      amount: quote.total,
      currency: 'KES',
      publicKey: config.paystackPublicKey || null,
      accessCode: null,
      authorizationUrl: null,
      mock: true,
    };
  }
  const response = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.paystackSecretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email: customer.email,
      amount: Math.round(quote.total * 100),
      currency: 'KES',
      reference,
      channels: ['card', 'mobile_money'],
      callback_url: config.paystackCallbackUrl || undefined,
      metadata: { customer_name: customer.name, phone: customer.phone },
    }),
  });
  const payload = (await response.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: { access_code?: string; authorization_url?: string };
  } | null;
  if (!response.ok || !payload?.status) {
    await pool.query(`UPDATE payments SET status = 'failed', updated_at = now() WHERE reference = $1`, [reference]);
    throw new HttpError(502, 'Payment provider could not start the transaction');
  }
  return {
    reference,
    amount: quote.total,
    currency: 'KES',
    publicKey: config.paystackPublicKey || null,
    accessCode: payload.data?.access_code || null,
    authorizationUrl: payload.data?.authorization_url || null,
    mock: false,
  };
}

type PaystackData = {
  status?: string;
  amount?: number;
  currency?: string;
  reference?: string;
  channel?: string;
  gateway_response?: string;
};

async function loadPaystackTransaction(reference: string, config: AppConfig): Promise<PaystackData> {
  const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: { Authorization: `Bearer ${config.paystackSecretKey}` },
  });
  const payload = (await response.json().catch(() => null)) as { status?: boolean; data?: PaystackData } | null;
  if (!response.ok || !payload?.status || !payload.data) {
    throw new HttpError(402, 'Payment could not be verified');
  }
  return payload.data;
}

export async function fulfillPaystack(
  reference: string,
  config: AppConfig,
  source: 'verify' | 'webhook',
  webhookData?: PaystackData,
) {
  if (!/^[A-Za-z0-9_-]{6,120}$/.test(reference)) throw new HttpError(400, 'Invalid payment reference');
  return withTx(async (client) => {
    const paymentResult = await client.query(
      `SELECT id, order_id, amount, email, status, metadata FROM payments WHERE reference = $1 AND provider = 'paystack' FOR UPDATE`,
      [reference],
    );
    const payment = paymentResult.rows[0];
    if (!payment) throw new HttpError(404, 'Payment not found');
    if (payment.status === 'failed') throw new HttpError(402, 'Payment failed');
    if (payment.order_id) {
      const existing = await client.query(
        `SELECT id, public_token, total, status, payment_method FROM orders WHERE id = $1`,
        [payment.order_id],
      );
      const order = existing.rows[0];
      return {
        id: Number(order.id),
        publicToken: order.public_token as string,
        total: money(order.total),
        status: order.status as string,
        paymentMethod: order.payment_method as string,
        alreadyFulfilled: true,
      };
    }
    const meta = payment.metadata as CheckoutMeta;
    const quote = await quoteCart(meta.items, meta.zoneId, client);
    if (money(payment.amount) !== quote.total) {
      throw new HttpError(409, 'The order total changed. Start the payment again.');
    }
    let channel = 'mock';
    let gateway = source === 'webhook' ? 'webhook' : 'mock-verify';
    if (!config.paystackMock || source === 'webhook') {
      const data = webhookData || (await loadPaystackTransaction(reference, config));
      if (data.reference && data.reference !== reference) throw new HttpError(400, 'Payment reference mismatch');
      if (data.status !== 'success') throw new HttpError(402, 'Payment was not successful');
      if (data.currency !== 'KES') throw new HttpError(400, 'Payment currency mismatch');
      if (Number(data.amount) !== Math.round(quote.total * 100)) {
        throw new HttpError(400, 'Paid amount does not match the order');
      }
      channel = data.channel || 'paystack';
      gateway = data.gateway_response || source;
    }
    const order = await insertOrder(client, quote, meta.customer, meta.userId, 'paystack', 'paid');
    await client.query(
      `UPDATE payments
       SET order_id = $1, status = 'success', channel = $2, gateway_response = $3, updated_at = now()
       WHERE id = $4`,
      [order.id, channel, gateway, payment.id],
    );
    return { ...order, total: quote.total, status: 'paid' as const, paymentMethod: 'paystack' as const, alreadyFulfilled: false };
  });
}

export async function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export async function orderByToken(token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) throw new HttpError(404, 'Order not found');
  const result = await pool.query(
    `SELECT id, public_token, customer_name, customer_email, customer_phone, shipping_address,
            shipping_zone, shipping_cost, subtotal, total, payment_method, status, created_at
     FROM orders WHERE public_token = $1`,
    [token],
  );
  const order = result.rows[0];
  if (!order) throw new HttpError(404, 'Order not found');
  const items = await pool.query(
    `SELECT product_name, image, color, size, quantity, unit_price FROM order_items WHERE order_id = $1 ORDER BY id`,
    [order.id],
  );
  return {
    id: Number(order.id),
    publicToken: order.public_token,
    customerName: order.customer_name,
    customerEmail: order.customer_email,
    customerPhone: order.customer_phone,
    shippingAddress: order.shipping_address,
    shippingZone: order.shipping_zone,
    shippingCost: money(order.shipping_cost),
    subtotal: money(order.subtotal),
    total: money(order.total),
    paymentMethod: order.payment_method,
    status: order.status,
    createdAt: new Date(order.created_at).toISOString(),
    items: items.rows.map((item) => ({
      productName: item.product_name,
      image: item.image,
      color: item.color,
      size: item.size,
      quantity: Number(item.quantity),
      unitPrice: money(item.unit_price),
    })),
  };
}

export async function refundPaidOrder(orderId: number, config: AppConfig) {
  const payment = await pool.query<{ reference: string; status: string; provider: string }>(
    `SELECT reference, status, provider FROM payments WHERE order_id = $1`,
    [orderId],
  );
  const row = payment.rows[0];
  if (!row || row.provider !== 'paystack' || row.status !== 'success') return;
  if (!config.paystackMock) {
    if (!config.paystackSecretKey) throw new HttpError(503, 'Payment provider is not configured');
    const response = await fetch('https://api.paystack.co/refund', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.paystackSecretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transaction: row.reference }),
    });
    const payload = (await response.json().catch(() => null)) as { status?: boolean } | null;
    if (!response.ok || !payload?.status) throw new HttpError(502, 'Paystack could not refund this payment');
  }
  await pool.query(
    `UPDATE payments SET status = 'refunded', refund_reference = $1, updated_at = now() WHERE reference = $2 AND status = 'success'`,
    [`RF-${row.reference}`, row.reference],
  );
}

export async function restoreStock(orderId: number, db: Queryable) {
  const items = await db.query<{ product_id: number | null; quantity: number; size: string | null; color: string | null }>(
    `SELECT product_id, quantity, size, color FROM order_items WHERE order_id = $1`,
    [orderId],
  );
  for (const item of items.rows) {
    if (!item.product_id) continue;
    await changeVariantStock(db, item.product_id, item.size || '', item.color || '', item.quantity);
    await db.query('UPDATE products SET sold_count = GREATEST(sold_count - $1, 0) WHERE id = $2', [
      item.quantity,
      item.product_id,
    ]);
  }
}
