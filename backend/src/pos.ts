import type { AppConfig } from './config';
import { pool, withTx, type Queryable } from './db';
import { HttpError } from './errors';
import { isKraPin, isMpesaCode, nairobiDate, normalizeKePhone, receiptNumber, roundMoney, vatBreakdown } from './kenya';
import { changeVariantStock, variantUnits } from './stock';
import type { PublicUser } from './types';

export type PosLineInput = { productId: number; size: string; color: string; quantity: number };
export type PosPaymentInput = {
  method: 'cash' | 'mpesa' | 'card' | 'bank';
  amount: number;
  tendered?: number;
  mpesaPhone?: string;
  mpesaCode?: string;
  reference?: string;
};

type PricedPosLine = PosLineInput & {
  productName: string;
  unitPrice: number;
  lineTotal: number;
};

function money(value: unknown) {
  return roundMoney(Number(value || 0));
}

export async function openShift(cashierId: number, openingFloat: number) {
  const existing = await pool.query(`SELECT id FROM pos_shifts WHERE cashier_id = $1 AND status = 'open'`, [cashierId]);
  if (existing.rowCount) throw new HttpError(409, 'Close the open till before starting another shift');
  const inserted = await pool.query(
    `INSERT INTO pos_shifts (cashier_id, opening_float) VALUES ($1, $2) RETURNING *`,
    [cashierId, roundMoney(openingFloat)],
  );
  return mapShift(inserted.rows[0]);
}

export async function currentShift(cashierId: number) {
  const row = await pool.query(`SELECT * FROM pos_shifts WHERE cashier_id = $1 AND status = 'open'`, [cashierId]);
  return row.rowCount ? mapShift(row.rows[0]) : null;
}

async function requireOpenShift(cashierId: number, db: Queryable = pool) {
  const row = await db.query(`SELECT * FROM pos_shifts WHERE cashier_id = $1 AND status = 'open' FOR UPDATE`, [cashierId]);
  if (!row.rowCount) throw new HttpError(409, 'Open the till before selling');
  return row.rows[0];
}

export async function closeShift(cashierId: number, closingCash: number, notes?: string) {
  return withTx(async (client) => {
    const shift = await requireOpenShift(cashierId, client);
    const cashSales = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(p.amount), 0)::text AS total
       FROM pos_payments p
       JOIN pos_sales s ON s.id = p.sale_id
       WHERE s.shift_id = $1 AND s.status <> 'voided' AND p.method = 'cash'`,
      [shift.id],
    );
    const cashRefunds = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(r.amount), 0)::text AS total
       FROM pos_returns r
       JOIN pos_sales s ON s.id = r.sale_id
       WHERE s.shift_id = $1 AND r.refund_method = 'cash'`,
      [shift.id],
    );
    const expected = roundMoney(money(shift.opening_float) + money(cashSales.rows[0].total) - money(cashRefunds.rows[0].total));
    const updated = await client.query(
      `UPDATE pos_shifts
       SET status = 'closed', closed_at = now(), closing_cash = $1, expected_cash = $2, notes = $3
       WHERE id = $4
       RETURNING *`,
      [roundMoney(closingCash), expected, notes || null, shift.id],
    );
    return mapShift(updated.rows[0]);
  });
}

async function priceLines(items: PosLineInput[], db: Queryable): Promise<PricedPosLine[]> {
  if (!items.length) throw new HttpError(400, 'Add at least one pair');
  if (items.length > 40) throw new HttpError(400, 'Too many lines on this sale');
  const priced: PricedPosLine[] = [];
  for (const item of items) {
    const product = await db.query<{ id: number; name: string; price_ksh: string; units_available: number }>(
      `SELECT id, name, price_ksh, units_available FROM products WHERE id = $1`,
      [item.productId],
    );
    if (!product.rowCount) throw new HttpError(400, 'A product on this sale is no longer available');
    const sizes = await db.query<{ size: string }>(`SELECT size FROM product_sizes WHERE product_id = $1`, [item.productId]);
    const colors = await db.query<{ color: string }>(`SELECT color FROM product_colors WHERE product_id = $1`, [item.productId]);
    if (sizes.rowCount && !sizes.rows.some((row) => row.size === item.size)) {
      throw new HttpError(400, `Choose a size for ${product.rows[0].name}`);
    }
    if (colors.rowCount && !colors.rows.some((row) => row.color === item.color)) {
      throw new HttpError(400, `Choose a colour for ${product.rows[0].name}`);
    }
    const variant = await variantUnits(db, item.productId, item.size, item.color);
    const available = variant ?? Number(product.rows[0].units_available);
    if (available < item.quantity) throw new HttpError(409, `${product.rows[0].name} does not have enough stock`);
    const unitPrice = money(product.rows[0].price_ksh);
    priced.push({
      ...item,
      productName: product.rows[0].name,
      unitPrice,
      lineTotal: roundMoney(unitPrice * item.quantity),
    });
  }
  return priced;
}

function validatePayments(payments: PosPaymentInput[], total: number) {
  if (!payments.length) throw new HttpError(400, 'Add a payment');
  let paid = 0;
  const normalized = payments.map((payment) => {
    const amount = roundMoney(payment.amount);
    if (!(amount > 0)) throw new HttpError(400, 'Each payment must be more than zero');
    paid = roundMoney(paid + amount);
    if (payment.method === 'cash') {
      const tendered = roundMoney(payment.tendered ?? amount);
      if (tendered < amount) throw new HttpError(400, 'Cash tendered is less than the cash amount');
      return { ...payment, amount, tendered, changeDue: roundMoney(tendered - amount), mpesaPhone: null, mpesaCode: null };
    }
    if (payment.method === 'mpesa') {
      const phone = payment.mpesaPhone ? normalizeKePhone(payment.mpesaPhone) : null;
      const code = (payment.mpesaCode || '').trim().toUpperCase();
      if (!phone) throw new HttpError(400, 'Enter the customer M-PESA number');
      if (!isMpesaCode(code)) throw new HttpError(400, 'Enter the 10-character M-PESA code');
      return { ...payment, amount, tendered: amount, changeDue: 0, mpesaPhone: phone, mpesaCode: code };
    }
    return {
      ...payment,
      amount,
      tendered: amount,
      changeDue: 0,
      mpesaPhone: null,
      mpesaCode: null,
      reference: (payment.reference || '').trim() || null,
    };
  });
  if (paid !== total) throw new HttpError(400, 'Payments must equal the sale total');
  return normalized;
}

export async function completeSale(
  user: PublicUser,
  input: {
    items: PosLineInput[];
    payments: PosPaymentInput[];
    discount?: number;
    discountReason?: string;
    customerName?: string;
    customerPhone?: string;
    customerKraPin?: string;
  },
) {
  const discount = roundMoney(input.discount || 0);
  if (discount < 0) throw new HttpError(400, 'Discount cannot be negative');
  if (discount > 0 && !(input.discountReason || '').trim()) throw new HttpError(400, 'Give a reason for the discount');

  return withTx(async (client) => {
    const shift = await requireOpenShift(user.id, client);
    const lines = await priceLines(input.items, client);
    const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.lineTotal, 0));
    if (discount > subtotal) throw new HttpError(400, 'Discount cannot be more than the subtotal');
    if (user.role === 'cashier' && discount > roundMoney(subtotal * 0.2)) {
      throw new HttpError(403, 'A cashier discount cannot be more than 20%');
    }
    const total = roundMoney(subtotal - discount);
    const tax = vatBreakdown(total);
    const payments = validatePayments(input.payments, total);
    const phone = input.customerPhone ? normalizeKePhone(input.customerPhone) : null;
    if (input.customerPhone && !phone) throw new HttpError(400, 'Enter a Kenyan phone number');
    const kra = (input.customerKraPin || '').trim().toUpperCase();
    if (kra && !isKraPin(kra)) throw new HttpError(400, 'Enter a valid KRA PIN');

    const sale = await client.query<{ id: number }>(
      `INSERT INTO pos_sales (
         receipt_no, shift_id, cashier_id, customer_name, customer_phone, customer_kra_pin,
         subtotal, discount, discount_reason, taxable_amount, vat_amount, total, etims_status
       ) VALUES ('pending', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'not_submitted')
       RETURNING id`,
      [
        shift.id,
        user.id,
        input.customerName?.trim() || null,
        phone,
        kra || null,
        subtotal,
        discount,
        input.discountReason?.trim() || null,
        tax.taxable,
        tax.vat,
        total,
      ],
    );
    const saleId = Number(sale.rows[0].id);
    const receiptNo = receiptNumber(saleId);
    await client.query(`UPDATE pos_sales SET receipt_no = $1 WHERE id = $2`, [receiptNo, saleId]);

    for (const line of lines) {
      const ok = await changeVariantStock(client, line.productId, line.size, line.color, -line.quantity);
      if (!ok) throw new HttpError(409, 'Stock changed. Check the till and try again.');
      await client.query(`UPDATE products SET sold_count = sold_count + $1 WHERE id = $2`, [line.quantity, line.productId]);
      await client.query(
        `INSERT INTO pos_sale_items (sale_id, product_id, product_name, size, color, quantity, unit_price, line_total)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [saleId, line.productId, line.productName, line.size, line.color, line.quantity, line.unitPrice, line.lineTotal],
      );
    }
    for (const payment of payments) {
      await client.query(
        `INSERT INTO pos_payments (sale_id, method, amount, tendered, change_due, mpesa_phone, mpesa_code, reference)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [saleId, payment.method, payment.amount, payment.tendered, payment.changeDue, payment.mpesaPhone, payment.mpesaCode, payment.reference || null],
      );
    }
    return saleId;
  });
}

export async function saleReceipt(config: AppConfig, saleId: number) {
  const sale = await pool.query(
    `SELECT s.*, u.name AS cashier_name
     FROM pos_sales s JOIN users u ON u.id = s.cashier_id
     WHERE s.id = $1`,
    [saleId],
  );
  if (!sale.rowCount) throw new HttpError(404, 'Receipt not found');
  const items = await pool.query(`SELECT * FROM pos_sale_items WHERE sale_id = $1 ORDER BY id`, [saleId]);
  const payments = await pool.query(`SELECT * FROM pos_payments WHERE sale_id = $1 ORDER BY id`, [saleId]);
  const row = sale.rows[0];
  return {
    id: Number(row.id),
    receiptNo: row.receipt_no,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    cashierName: row.cashier_name,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    customerKraPin: row.customer_kra_pin,
    subtotal: money(row.subtotal),
    discount: money(row.discount),
    discountReason: row.discount_reason,
    taxableAmount: money(row.taxable_amount),
    vatAmount: money(row.vat_amount),
    vatRate: 0.16,
    total: money(row.total),
    etimsStatus: row.etims_status,
    shop: {
      name: config.shopName,
      address: config.shopAddress,
      phone: config.shopPhone,
      kraPin: config.shopKraPin || null,
      vatRegistered: config.vatRegistered,
    },
    items: items.rows.map((item) => ({
      id: Number(item.id),
      productId: item.product_id ? Number(item.product_id) : null,
      productName: item.product_name,
      size: item.size,
      color: item.color,
      quantity: Number(item.quantity),
      returnedQty: Number(item.returned_qty),
      unitPrice: money(item.unit_price),
      lineTotal: money(item.line_total),
    })),
    payments: payments.rows.map((payment) => ({
      method: payment.method,
      amount: money(payment.amount),
      tendered: payment.tendered === null ? null : money(payment.tendered),
      changeDue: money(payment.change_due),
      mpesaPhone: payment.mpesa_phone,
      mpesaCode: payment.mpesa_code,
      reference: payment.reference,
    })),
  };
}

export async function findSaleByReceipt(receiptNo: string) {
  const row = await pool.query(`SELECT id FROM pos_sales WHERE receipt_no = $1`, [receiptNo.trim().toUpperCase()]);
  if (!row.rowCount) throw new HttpError(404, 'Receipt not found');
  return Number(row.rows[0].id);
}

export async function returnSale(
  user: PublicUser,
  saleId: number,
  input: { reason: string; refundMethod: 'cash' | 'mpesa' | 'card' | 'bank'; items: { saleItemId: number; quantity: number }[] },
) {
  if (!input.items.length) throw new HttpError(400, 'Choose the pairs to return');
  return withTx(async (client) => {
    await requireOpenShift(user.id, client);
    const sale = await client.query(`SELECT * FROM pos_sales WHERE id = $1 FOR UPDATE`, [saleId]);
    if (!sale.rowCount) throw new HttpError(404, 'Receipt not found');
    if (sale.rows[0].status === 'voided') throw new HttpError(409, 'A voided sale cannot be returned');
    let refund = 0;
    const prepared: { saleItemId: number; quantity: number; amount: number; productId: number | null; size: string; color: string }[] = [];
    for (const item of input.items) {
      const row = await client.query(`SELECT * FROM pos_sale_items WHERE id = $1 AND sale_id = $2 FOR UPDATE`, [item.saleItemId, saleId]);
      if (!row.rowCount) throw new HttpError(400, 'That line is not on this receipt');
      const remaining = Number(row.rows[0].quantity) - Number(row.rows[0].returned_qty);
      if (item.quantity < 1 || item.quantity > remaining) throw new HttpError(400, 'Return quantity is more than the quantity sold');
      const amount = roundMoney(money(row.rows[0].unit_price) * item.quantity);
      refund = roundMoney(refund + amount);
      prepared.push({
        saleItemId: item.saleItemId,
        quantity: item.quantity,
        amount,
        productId: row.rows[0].product_id ? Number(row.rows[0].product_id) : null,
        size: row.rows[0].size,
        color: row.rows[0].color,
      });
    }
    const discount = money(sale.rows[0].discount);
    const subtotal = money(sale.rows[0].subtotal);
    if (discount > 0 && subtotal > 0) refund = roundMoney(refund * (1 - discount / subtotal));
    const created = await client.query<{ id: number }>(
      `INSERT INTO pos_returns (sale_id, cashier_id, reason, refund_method, amount)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [saleId, user.id, input.reason.trim(), input.refundMethod, refund],
    );
    for (const item of prepared) {
      await client.query(
        `INSERT INTO pos_return_items (return_id, sale_item_id, quantity, amount) VALUES ($1, $2, $3, $4)`,
        [created.rows[0].id, item.saleItemId, item.quantity, item.amount],
      );
      await client.query(`UPDATE pos_sale_items SET returned_qty = returned_qty + $1 WHERE id = $2`, [item.quantity, item.saleItemId]);
      if (item.productId) {
        await changeVariantStock(client, item.productId, item.size, item.color, item.quantity);
        await client.query(`UPDATE products SET sold_count = GREATEST(sold_count - $1, 0) WHERE id = $2`, [item.quantity, item.productId]);
      }
    }
    const leftover = await client.query(
      `SELECT 1 FROM pos_sale_items WHERE sale_id = $1 AND returned_qty < quantity LIMIT 1`,
      [saleId],
    );
    if (!leftover.rowCount) await client.query(`UPDATE pos_sales SET status = 'returned' WHERE id = $1`, [saleId]);
    return { returnId: Number(created.rows[0].id), amount: refund };
  });
}

export async function voidSale(user: PublicUser, saleId: number) {
  if (user.role !== 'admin') throw new HttpError(403, 'Only an admin can void a sale');
  return withTx(async (client) => {
    const sale = await client.query(`SELECT * FROM pos_sales WHERE id = $1 FOR UPDATE`, [saleId]);
    if (!sale.rowCount) throw new HttpError(404, 'Receipt not found');
    if (sale.rows[0].status !== 'completed') throw new HttpError(409, 'Only a completed sale can be voided');
    if (nairobiDate(new Date(sale.rows[0].created_at)) !== nairobiDate()) {
      throw new HttpError(409, 'A sale can be voided only on the same Nairobi day');
    }
    const items = await client.query(`SELECT * FROM pos_sale_items WHERE sale_id = $1`, [saleId]);
    for (const item of items.rows) {
      if (!item.product_id) continue;
      const qty = Number(item.quantity) - Number(item.returned_qty);
      if (qty > 0) await changeVariantStock(client, Number(item.product_id), item.size, item.color, qty);
      await client.query(`UPDATE products SET sold_count = GREATEST(sold_count - $1, 0) WHERE id = $2`, [Number(item.quantity), item.product_id]);
    }
    await client.query(`UPDATE pos_sales SET status = 'voided' WHERE id = $1`, [saleId]);
  });
}

export async function shiftReport(cashierId: number | null, day?: string) {
  const params: unknown[] = [];
  const where = [`s.status <> 'voided'`];
  if (cashierId) {
    params.push(cashierId);
    where.push(`s.cashier_id = $${params.length}`);
  }
  if (day) {
    params.push(day);
    where.push(`(s.created_at AT TIME ZONE 'Africa/Nairobi')::date = $${params.length}::date`);
  }
  const sales = await pool.query(
    `SELECT COUNT(*)::int AS sales,
            COALESCE(SUM(s.total), 0) AS gross,
            COALESCE(SUM(s.discount), 0) AS discounts,
            COALESCE(SUM(s.vat_amount), 0) AS vat
     FROM pos_sales s
     WHERE ${where.join(' AND ')}`,
    params,
  );
  const payments = await pool.query(
    `SELECT p.method, COALESCE(SUM(p.amount), 0) AS total
     FROM pos_payments p
     JOIN pos_sales s ON s.id = p.sale_id
     WHERE ${where.join(' AND ')}
     GROUP BY p.method`,
    params,
  );
  const returns = await pool.query(
    `SELECT COALESCE(SUM(r.amount), 0) AS total, COUNT(*)::int AS count
     FROM pos_returns r
     JOIN pos_sales s ON s.id = r.sale_id
     WHERE ${where.join(' AND ')}`,
    params,
  );
  const byMethod = { cash: 0, mpesa: 0, card: 0, bank: 0 };
  for (const row of payments.rows) byMethod[row.method as keyof typeof byMethod] = money(row.total);
  return {
    sales: Number(sales.rows[0].sales),
    gross: money(sales.rows[0].gross),
    discounts: money(sales.rows[0].discounts),
    vat: money(sales.rows[0].vat),
    returns: money(returns.rows[0].total),
    returnCount: Number(returns.rows[0].count),
    payments: byMethod,
  };
}

export async function lookupCustomer(phoneInput: string) {
  const phone = normalizeKePhone(phoneInput);
  if (!phone) throw new HttpError(400, 'Enter a Kenyan phone number');
  const local = `0${phone.slice(3)}`;
  const user = await pool.query(
    `SELECT name, email, phone FROM users WHERE phone IN ($1, $2, $3) LIMIT 1`,
    [phone, local, `+${phone}`],
  );
  const previous = await pool.query(
    `SELECT customer_name, customer_phone, customer_kra_pin
     FROM pos_sales WHERE customer_phone = $1 ORDER BY id DESC LIMIT 1`,
    [phone],
  );
  return {
    phone,
    name: user.rows[0]?.name || previous.rows[0]?.customer_name || null,
    email: user.rows[0]?.email || null,
    kraPin: previous.rows[0]?.customer_kra_pin || null,
  };
}

function mapShift(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    cashierId: Number(row.cashier_id),
    status: row.status,
    openingFloat: money(row.opening_float),
    closingCash: row.closing_cash === null || row.closing_cash === undefined ? null : money(row.closing_cash),
    expectedCash: row.expected_cash === null || row.expected_cash === undefined ? null : money(row.expected_cash),
    openedAt: new Date(String(row.opened_at)).toISOString(),
    closedAt: row.closed_at ? new Date(String(row.closed_at)).toISOString() : null,
    notes: row.notes || null,
  };
}
