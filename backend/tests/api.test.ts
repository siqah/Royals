import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { pool } from '../src/db';
import { migrate } from '../src/migrate';

const app = createApp();
const password = 'Secret123';

async function reset() {
  await pool.query(`
    TRUNCATE TABLE
      contact_messages, messages, conversations, wishlist, cart_items,
      order_items, payments, orders, featured_products, product_images,
      product_colors, product_sizes, products, categories, media,
      activity_logs, refresh_tokens, users
    RESTART IDENTITY CASCADE
  `);
}

async function createProduct(units = 8, price = 3200) {
  const category = await pool.query(
    `INSERT INTO categories (name, slug) VALUES ('Dresses', 'dresses')
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
  );
  const product = await pool.query(
    `INSERT INTO products (name, slug, description, price_ksh, units_available, category_id, gender_category, stock_status)
     VALUES ('Ivory Silk Midi Dress', 'ivory-silk-midi-dress', 'A fluid silk midi dress', $1, $2, $3, 'women', 'in_stock')
     RETURNING id`,
    [price, units, category.rows[0].id],
  );
  const id = Number(product.rows[0].id);
  await pool.query(`INSERT INTO product_sizes (product_id, size) VALUES ($1, 'M')`, [id]);
  await pool.query(`INSERT INTO product_colors (product_id, color) VALUES ($1, 'Ivory')`, [id]);
  return id;
}

function checkoutBody(productId: number, amount?: number) {
  return {
    amount,
    items: [{ productId, size: 'M', color: 'Ivory', quantity: 1 }],
    shippingZoneId: 'nairobi-e',
    customer: {
      name: 'Amina Kariuki',
      email: 'amina@example.com',
      phone: '0712345678',
      address: 'Kilimani, Nairobi',
    },
  };
}

beforeAll(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate();
});

beforeEach(reset);

afterAll(async () => {
  await pool.end();
});

describe('Royals API', () => {
  it('reports health without leaking configuration', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', service: 'royals-api', database: 'up' });
    expect(JSON.stringify(res.body)).not.toMatch(/secret|password|postgres/i);
  });

  it('registers, logs in, refreshes, and logs out with httpOnly cookies', async () => {
    const agent = request.agent(app);
    const created = await agent.post('/api/auth/register').send({
      name: 'Amina Kariuki',
      email: 'amina@example.com',
      password,
    }).expect(201);
    expect(created.body.user.email).toBe('amina@example.com');
    expect(created.body.user.role).toBe('customer');
    expect(created.body.user.password).toBeUndefined();
    expect(JSON.stringify(created.body)).not.toMatch(/password_hash|passwordHash/);
    const cookieHeader = created.headers['set-cookie'];
    const cookieList = Array.isArray(cookieHeader) ? cookieHeader : cookieHeader ? [cookieHeader] : [];
    const cookies = cookieList.join(';');
    expect(cookies).toMatch(/HttpOnly/i);
    expect(cookies).not.toMatch(/amina@example.com/);

    await agent.get('/api/auth/me').expect(200);
    const refreshed = await agent.post('/api/auth/refresh').expect(200);
    const oldRefresh = cookieList.find((cookie) => cookie.startsWith('refresh_token='));
    await request(app).post('/api/auth/refresh').set('Cookie', oldRefresh!.split(';')[0]).expect(401);
    expect(refreshed.body.user.email).toBe('amina@example.com');

    await agent.post('/api/auth/logout').expect(200);
    await agent.get('/api/auth/me').expect(401);
    await agent.post('/api/auth/login').send({ email: 'amina@example.com', password: 'wrong-password' }).expect(401);
    await agent.post('/api/auth/login').send({ email: 'missing@example.com', password }).expect(401);
  });

  it('rejects weak passwords and duplicate emails', async () => {
    await request(app).post('/api/auth/register').send({
      name: 'Amina Kariuki',
      email: 'amina@example.com',
      password: 'short',
    }).expect(400);
    await request(app).post('/api/auth/register').send({
      name: 'Amina Kariuki',
      email: 'amina@example.com',
      password,
    }).expect(201);
    await request(app).post('/api/auth/register').send({
      name: 'Amina Kariuki',
      email: 'amina@example.com',
      password,
    }).expect(409);
  });

  it('keeps admin routes closed to customers and forged role claims', async () => {
    const agent = request.agent(app);
    const created = await agent.post('/api/auth/register').send({
      name: 'Amina Kariuki',
      email: 'amina@example.com',
      password,
    }).expect(201);
    await agent.get('/api/admin/stats').expect(403);
    await request(app).get('/api/admin/stats').expect(401);
    await request(app).post('/api/admin/users').send({
      name: 'New Admin',
      email: 'root@example.com',
      password,
      role: 'admin',
    }).expect(401);
    const forged = jwt.sign(
      { sub: String(created.body.user.id), typ: 'access', role: 'admin' },
      process.env.JWT_ACCESS_SECRET!,
      { algorithm: 'HS256', expiresIn: 60 },
    );
    await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${forged}`).expect(403);
    const refreshAsAccess = jwt.sign(
      { sub: String(created.body.user.id), typ: 'refresh' },
      process.env.JWT_ACCESS_SECRET!,
      { algorithm: 'HS256', expiresIn: 60 },
    );
    await request(app).get('/api/auth/me').set('Authorization', `Bearer ${refreshAsAccess}`).expect(401);

    await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'amina@example.com'`);
    const stats = await agent.get('/api/admin/stats').expect(200);
    expect(stats.body.products).toBe(0);
  });

  it('treats search text as data and keeps catalog rows intact', async () => {
    const id = await createProduct();
    const attack = await request(app).get('/api/products').query({ search: `%' OR '1'='1` });
    expect(attack.status).toBe(200);
    expect(attack.body.total).toBe(0);
    const drop = await request(app).get('/api/products').query({ search: `'; DROP TABLE products; --` });
    expect(drop.status).toBe(200);
    const stillThere = await pool.query('SELECT id FROM products WHERE id = $1', [id]);
    expect(stillThere.rowCount).toBe(1);
  });

  it('returns stored product names as JSON rather than HTML', async () => {
    await pool.query(`INSERT INTO categories (name, slug) VALUES ('Dresses', 'dresses')`);
    const admin = request.agent(app);
    await admin.post('/api/auth/register').send({ name: 'Admin User', email: 'admin@example.com', password }).expect(201);
    await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'`);
    const created = await admin.post('/api/admin/products').send({
      name: '<script>alert(1)</script>',
      description: 'A product description',
      priceKsh: 2800,
      unitsAvailable: 3,
      categorySlug: 'dresses',
      genderCategory: 'women',
      sizes: ['M'],
      colors: ['Ivory'],
      featured: false,
    }).expect(201);
    expect(created.headers['content-type']).toMatch(/application\/json/);
    expect(created.body.product.name).toBe('<script>alert(1)</script>');
    expect(created.body.product.stockStatus).toBe('low_stock');
  });

  it('blocks anonymous and unsafe uploads, and stores a random image name', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await request(app).post('/api/admin/media').attach('file', png, 'photo.png').expect(401);
    const admin = request.agent(app);
    await admin.post('/api/auth/register').send({ name: 'Admin User', email: 'admin@example.com', password }).expect(201);
    await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'`);
    const rejected = await admin.post('/api/admin/media').attach('file', Buffer.from('<?php echo 1;'), 'shell.php');
    expect(rejected.status).toBe(400);
    const saved = await admin.post('/api/admin/media').attach('file', png, '../../etc/passwd.png').expect(201);
    expect(saved.body.path).toMatch(/^\/api\/media\/[0-9a-f-]+\.png$/);
    expect(saved.body.path).not.toContain('..');
    const media = await request(app).get(saved.body.path).expect(200);
    expect(media.headers['content-type']).toMatch(/image\/png/);
    expect(media.headers['x-content-type-options']).toBe('nosniff');
  });

  it('prices Paystack from the database and ignores a client-supplied amount', async () => {
    const productId = await createProduct(5, 3200);
    const started = await request(app).post('/api/payments/paystack/initialize').send(checkoutBody(productId, 1)).expect(201);
    expect(started.body.amount).toBe(3400);
    expect(started.body.mock).toBe(true);
    expect(started.body.reference).toMatch(/^BX-/);
    const paid = await request(app).post('/api/payments/paystack/verify').send({ reference: started.body.reference }).expect(200);
    expect(paid.body.order.status).toBe('paid');
    expect(paid.body.order.paymentMethod).toBe('paystack');
    expect(paid.body.order.total).toBe(3400);
    const again = await request(app).post('/api/payments/paystack/verify').send({ reference: started.body.reference }).expect(200);
    expect(again.body.order.id).toBe(paid.body.order.id);
    const stock = await pool.query('SELECT units_available FROM products WHERE id = $1', [productId]);
    expect(Number(stock.rows[0].units_available)).toBe(4);
    const receipt = await request(app).get(`/api/orders/by-token/${paid.body.order.publicToken}`).expect(200);
    expect(receipt.body.order.customerName).toBe('Amina Kariuki');
  });

  it('rejects a Paystack webhook with a bad signature or the wrong amount', async () => {
    const productId = await createProduct(5, 3200);
    const reference = 'BX-100-abcdef12';
    await pool.query(
      `INSERT INTO payments (provider, reference, email, amount, status, metadata)
       VALUES ('paystack', $1, 'amina@example.com', 3400, 'pending', $2::jsonb)`,
      [reference, JSON.stringify({
        items: [{ productId, size: 'M', color: 'Ivory', quantity: 1 }],
        customer: checkoutBody(productId).customer,
        zoneId: 'nairobi-e',
        userId: null,
      })],
    );
    const bad = JSON.stringify({ event: 'charge.success', data: { reference, status: 'success', amount: 340000, currency: 'KES' } });
    await request(app)
      .post('/api/payments/paystack/webhook')
      .set('Content-Type', 'application/json')
      .set('x-paystack-signature', 'deadbeef')
      .send(bad)
      .expect(401);

    const mismatch = JSON.stringify({ event: 'charge.success', data: { reference, status: 'success', amount: 100, currency: 'KES' } });
    const mismatchSig = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!).update(mismatch).digest('hex');
    await request(app)
      .post('/api/payments/paystack/webhook')
      .set('Content-Type', 'application/json')
      .set('x-paystack-signature', mismatchSig)
      .send(mismatch)
      .expect(400);
    expect((await pool.query('SELECT COUNT(*)::int AS count FROM orders')).rows[0].count).toBe(0);

    const good = JSON.stringify({
      event: 'charge.success',
      data: { reference, status: 'success', amount: 340000, currency: 'KES', channel: 'mobile_money' },
    });
    const goodSig = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY!).update(good).digest('hex');
    const accepted = await request(app)
      .post('/api/payments/paystack/webhook')
      .set('Content-Type', 'application/json')
      .set('x-paystack-signature', goodSig)
      .set('Origin', 'https://evil.example')
      .send(good)
      .expect(200);
    expect(accepted.body.orderId).toBeGreaterThan(0);
    const payment = await pool.query('SELECT status, channel FROM payments WHERE reference = $1', [reference]);
    expect(payment.rows[0]).toMatchObject({ status: 'success', channel: 'mobile_money' });
  });

  it('does not trust a Paystack verify response whose amount does not match', async () => {
    const productId = await createProduct(4, 3200);
    const reference = 'BX-200-abcdef12';
    await pool.query(
      `INSERT INTO payments (provider, reference, email, amount, status, metadata)
       VALUES ('paystack', $1, 'amina@example.com', 3400, 'pending', $2::jsonb)`,
      [reference, JSON.stringify({
        items: [{ productId, size: 'M', color: 'Ivory', quantity: 1 }],
        customer: checkoutBody(productId).customer,
        zoneId: 'nairobi-e',
        userId: null,
      })],
    );
    const live = createApp({ paystackMock: false, paystackSecretKey: 'sk_test_unit_key_not_real_value' });
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        status: true,
        data: { status: 'success', amount: 100, currency: 'KES', reference, channel: 'card' },
      }),
    })));
    await request(live).post('/api/payments/paystack/verify').send({ reference }).expect(400);
    expect((await pool.query('SELECT COUNT(*)::int AS count FROM orders')).rows[0].count).toBe(0);
    vi.unstubAllGlobals();
  });

  it('places a pay-on-delivery order only for the signed-in customer', async () => {
    const productId = await createProduct(3, 2000);
    const buyer = request.agent(app);
    await buyer.post('/api/auth/register').send({ name: 'Buyer', email: 'buyer@example.com', password }).expect(201);
    const order = await buyer.post('/api/checkout/cod').send({
      ...checkoutBody(productId),
      customer: { ...checkoutBody(productId).customer, email: 'buyer@example.com' },
    }).expect(201);
    expect(order.body.order.status).toBe('pending');
    expect(order.body.order.paymentMethod).toBe('on_delivery');
    const other = request.agent(app);
    await other.post('/api/auth/register').send({ name: 'Other', email: 'other@example.com', password }).expect(201);
    const mine = await other.get('/api/orders').expect(200);
    expect(mine.body.orders).toHaveLength(0);
    const own = await buyer.get('/api/orders').expect(200);
    expect(own.body.orders).toHaveLength(1);
    await request(app).post('/api/cart').send({ productId, size: 'M', color: 'Ivory', quantity: 1 }).expect(401);
  });

  it('refuses out-of-stock checkout and blocks foreign origins', async () => {
    const productId = await createProduct(0, 3200);
    await pool.query(`UPDATE products SET stock_status = 'out_of_stock' WHERE id = $1`, [productId]);
    await request(app).post('/api/checkout/quote').send(checkoutBody(productId)).expect(409);
    await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: 'amina@example.com', password })
      .expect(403);
    await request(app)
      .post('/api/checkout/quote')
      .set('Origin', 'http://127.0.0.1:5173')
      .send({ items: [], shippingZoneId: 'nairobi-e' })
      .expect(400);
  });

  it('rate limits repeated login attempts', async () => {
    const limited = createApp({ authRateLimitMax: 2 });
    await request(limited).post('/api/auth/login').send({ email: 'amina@example.com', password: 'nope' }).expect(401);
    await request(limited).post('/api/auth/login').send({ email: 'amina@example.com', password: 'nope' }).expect(401);
    await request(limited).post('/api/auth/login').send({ email: 'amina@example.com', password: 'nope' }).expect(429);
  });

  it('requires an admin to delete a product', async () => {
    const productId = await createProduct();
    const customer = request.agent(app);
    await customer.post('/api/auth/register').send({ name: 'Buyer', email: 'buyer@example.com', password }).expect(201);
    await customer.delete(`/api/admin/products/${productId}`).expect(403);
    await request(app).get(`/api/admin/products/${productId}`).expect(404);
    expect((await pool.query('SELECT id FROM products WHERE id = $1', [productId])).rowCount).toBe(1);
    await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'buyer@example.com'`);
    await customer.delete(`/api/admin/products/${productId}`).expect(200);
    expect((await pool.query('SELECT id FROM products WHERE id = $1', [productId])).rowCount).toBe(0);
  });

  it('resets a password from a one-time token', async () => {
    await request(app).post('/api/auth/register').send({ name: 'Amina', email: 'amina@example.com', password }).expect(201);
    const forgot = await request(app).post('/api/auth/forgot').send({ email: 'amina@example.com' }).expect(200);
    expect(forgot.body.resetToken).toMatch(/^[a-f0-9]{64}$/);
    await request(app).post('/api/auth/forgot').send({ email: 'missing@example.com' }).expect(200);
    await request(app).post('/api/auth/reset').send({ token: forgot.body.resetToken, password: 'Newpass9' }).expect(200);
    await request(app).post('/api/auth/login').send({ email: 'amina@example.com', password }).expect(401);
    await request(app).post('/api/auth/login').send({ email: 'amina@example.com', password: 'Newpass9' }).expect(200);
    await request(app).post('/api/auth/reset').send({ token: forgot.body.resetToken, password: 'Otherpass9' }).expect(400);
  });

  it('blocks checkout when the chosen size is sold out', async () => {
    const productId = await createProduct(6, 3200);
    await pool.query(`INSERT INTO product_sizes (product_id, size) VALUES ($1, 'L')`, [productId]);
    await pool.query(
      `INSERT INTO product_stock (product_id, size, color, units) VALUES ($1, 'M', 'Ivory', 0), ($1, 'L', 'Ivory', 6)`,
      [productId],
    );
    await request(app).post('/api/checkout/quote').send(checkoutBody(productId)).expect(409);
    await request(app).post('/api/checkout/quote').send({
      ...checkoutBody(productId),
      items: [{ productId, size: 'L', color: 'Ivory', quantity: 1 }],
    }).expect(200);
  });

  it('refunds a paid Paystack order when an admin cancels it', async () => {
    const productId = await createProduct(5, 3200);
    const started = await request(app).post('/api/payments/paystack/initialize').send(checkoutBody(productId)).expect(201);
    const paid = await request(app).post('/api/payments/paystack/verify').send({ reference: started.body.reference }).expect(200);
    const admin = request.agent(app);
    await admin.post('/api/auth/register').send({ name: 'Admin', email: 'admin@example.com', password }).expect(201);
    await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'`);
    await admin.patch(`/api/admin/orders/${paid.body.order.id}`).send({ status: 'cancelled' }).expect(200);
    const payment = await pool.query('SELECT status FROM payments WHERE reference = $1', [started.body.reference]);
    expect(payment.rows[0].status).toBe('refunded');
    const stock = await pool.query('SELECT units_available FROM products WHERE id = $1', [productId]);
    expect(Number(stock.rows[0].units_available)).toBe(5);
  });

  it('lets an admin read contact messages and create staff', async () => {
    await request(app).post('/api/contact').send({
      name: 'Njeri',
      email: 'njeri@example.com',
      message: 'Do you have size M in the ivory dress?',
    }).expect(201);
    await request(app).get('/api/admin/contacts').expect(401);
    const admin = request.agent(app);
    await admin.post('/api/auth/register').send({ name: 'Admin', email: 'admin@example.com', password }).expect(201);
    await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'`);
    const contacts = await admin.get('/api/admin/contacts').expect(200);
    expect(contacts.body.contacts[0].email).toBe('njeri@example.com');
    const created = await admin.post('/api/admin/users').send({
      name: 'Shop Staff',
      email: 'staff@example.com',
      password,
      role: 'admin',
    }).expect(201);
    expect(created.body.user.role).toBe('admin');
  });

  it('rejects an M-PESA callback that does not carry the callback secret', async () => {
    await request(app).post('/api/pos/mpesa/callback').send({
      Body: { stkCallback: { CheckoutRequestID: 'ws_CO_forged', ResultCode: 0, ResultDesc: 'ok' } },
    }).expect(401);
    await request(app).post('/api/pos/mpesa/callback?secret=wrong').send({
      Body: { stkCallback: { CheckoutRequestID: 'ws_CO_forged', ResultCode: 0, ResultDesc: 'ok' } },
    }).expect(401);
  });

  it('runs a Kenyan till sale with cash, M-PESA, VAT, and a return', async () => {
    const productId = await createProduct(4, 3200);
    await request(app).post('/api/pos/shift/open').send({ openingFloat: 1000 }).expect(401);

    const customer = request.agent(app);
    await customer.post('/api/auth/register').send({ name: 'Buyer', email: 'buyer@example.com', password }).expect(201);
    await customer.post('/api/pos/shift/open').send({ openingFloat: 1000 }).expect(403);

    const till = request.agent(app);
    await till.post('/api/auth/register').send({ name: 'Cashier', email: 'till@example.com', password }).expect(201);
    await pool.query(`UPDATE users SET role = 'cashier' WHERE email = 'till@example.com'`);
    await till.post('/api/pos/sales').send({
      items: [{ productId, size: 'M', color: 'Ivory', quantity: 1 }],
      payments: [{ method: 'cash', amount: 3200, tendered: 3500 }],
    }).expect(409);

    await till.post('/api/pos/shift/open').send({ openingFloat: 1000 }).expect(201);
    const stk = await till.post('/api/pos/mpesa/stk').send({ phone: '0712345678', amount: 1200 }).expect(201);
    expect(stk.body.mpesaCode).toMatch(/^[A-Z0-9]{10}$/);
    expect(stk.body.phone).toBe('254712345678');

    const sale = await till.post('/api/pos/sales').send({
      items: [{ productId, size: 'M', color: 'Ivory', quantity: 1 }],
      payments: [{ method: 'cash', amount: 3200, tendered: 3500 }],
      customerName: 'Amina',
      customerPhone: '0712345678',
    }).expect(201);
    expect(sale.body.receipt.total).toBe(3200);
    expect(sale.body.receipt.vatAmount).toBe(441.38);
    expect(sale.body.receipt.taxableAmount).toBe(2758.62);
    expect(sale.body.receipt.receiptNo).toMatch(/^RYL-\d{8}-\d{6}$/);
    expect(sale.body.receipt.payments[0].changeDue).toBe(300);
    expect(sale.body.receipt.payments[0].method).toBe('cash');
    const stock = await pool.query('SELECT units_available FROM products WHERE id = $1', [productId]);
    expect(Number(stock.rows[0].units_available)).toBe(3);

    await till.post('/api/pos/sales').send({
      items: [{ productId, size: 'M', color: 'Ivory', quantity: 1 }],
      payments: [{ method: 'cash', amount: 1, tendered: 1 }],
    }).expect(400);

    const returned = await till.post(`/api/pos/sales/${sale.body.receipt.receiptNo}/returns`).send({
      reason: 'Wrong size',
      refundMethod: 'cash',
      items: [{ saleItemId: sale.body.receipt.items[0].id, quantity: 1 }],
    }).expect(201);
    expect(returned.body.amount).toBe(3200);
    const restored = await pool.query('SELECT units_available FROM products WHERE id = $1', [productId]);
    expect(Number(restored.rows[0].units_available)).toBe(4);

    const report = await till.get('/api/pos/report').expect(200);
    expect(report.body.report.sales).toBe(1);
    expect(report.body.report.payments.cash).toBe(3200);
    expect(stk.body.status).toBe('success');

    const closed = await till.post('/api/pos/shift/close').send({ closingCash: 1000 }).expect(200);
    expect(closed.body.shift.expectedCash).toBe(1000);
  });

  it('preserves per-variant stock when an admin edits a product', async () => {
    const productId = await createProduct();
    await pool.query(`INSERT INTO product_sizes (product_id, size) VALUES ($1, 'L')`, [productId]);
    await pool.query(
      `INSERT INTO product_stock (product_id, size, color, units) VALUES ($1, 'M', 'Ivory', 5), ($1, 'L', 'Ivory', 2)`,
      [productId],
    );
    const admin = request.agent(app);
    await admin.post('/api/auth/register').send({ name: 'Admin', email: 'admin@example.com', password }).expect(201);
    await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'`);
    const payload = {
      name: 'Ivory Silk Midi Dress', description: 'A fluid silk midi dress', priceKsh: 3200,
      unitsAvailable: 7, categorySlug: 'dresses', genderCategory: 'women', sizes: ['M', 'L'], colors: ['Ivory'],
      featured: false,
      variants: [{ size: 'M', color: 'Ivory', units: 5 }, { size: 'L', color: 'Ivory', units: 2 }],
    };
    const saved = await admin.patch(`/api/admin/products/${productId}`).send(payload).expect(200);
    expect(saved.body.product.unitsAvailable).toBe(7);
    await admin.patch(`/api/admin/products/${productId}`).send({ ...payload, name: 'Renamed dress' }).expect(200);
    const stock = await pool.query('SELECT units FROM product_stock WHERE product_id = $1 ORDER BY size', [productId]);
    expect(stock.rows.map((row) => Number(row.units))).toEqual([2, 5]);
  });

  it('serves order detail, shop settings and staff lists to an admin', async () => {
    const productId = await createProduct(5, 2000);
    await pool.query(`INSERT INTO product_stock (product_id, size, color, units) VALUES ($1, 'M', 'Ivory', 5)`, [productId]);
    const buyer = request.agent(app);
    await buyer.post('/api/auth/register').send({ name: 'Amina Kariuki', email: 'amina@example.com', password }).expect(201);
    const placed = await buyer.post('/api/checkout/cod').send(checkoutBody(productId)).expect(201);
    const admin = request.agent(app);
    await admin.post('/api/auth/register').send({ name: 'Admin', email: 'admin@example.com', password }).expect(201);
    await pool.query(`UPDATE users SET role = 'admin' WHERE email = 'admin@example.com'`);

    const detail = await admin.get(`/api/admin/orders/${placed.body.order.id}`).expect(200);
    expect(detail.body.order.items[0].productName).toBe('Ivory Silk Midi Dress');
    expect(detail.body.order.customerPhone).toBe('0712345678');
    expect(detail.body.order.payments).toHaveLength(1);

    const updated = await admin.patch('/api/admin/settings').send({ shopName: 'Royals Test' }).expect(200);
    expect(updated.body.shopName).toBe('Royals Test');
    expect((await request(app).get('/api/settings').expect(200)).body.shopName).toBe('Royals Test');
    const users = await admin.get('/api/admin/users').expect(200);
    expect(users.body.total).toBe(2);
  });
});
