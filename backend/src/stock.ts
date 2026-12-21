import type { Queryable } from './db';
import { stockStatus } from './util';

export type VariantInput = { size: string; color: string; units: number };

export async function syncProductUnits(db: Queryable, productId: number) {
  const sum = await db.query<{ units: string }>(
    'SELECT COALESCE(SUM(units), 0)::text AS units FROM product_stock WHERE product_id = $1',
    [productId],
  );
  const units = Number(sum.rows[0]?.units || 0);
  await db.query(
    'UPDATE products SET units_available = $1, stock_status = $2 WHERE id = $3',
    [units, stockStatus(units), productId],
  );
  return units;
}

export async function rebuildStock(
  db: Queryable,
  productId: number,
  sizes: string[],
  colors: string[],
  unitsPerVariant: number,
) {
  const sizeList = sizes.length ? sizes : [''];
  const colorList = colors.length ? colors : [''];
  await db.query('DELETE FROM product_stock WHERE product_id = $1', [productId]);
  for (const size of sizeList) {
    for (const color of colorList) {
      const units = unitsPerVariant;
      await db.query(
        'INSERT INTO product_stock (product_id, size, color, units) VALUES ($1, $2, $3, $4)',
        [productId, size, color, units],
      );
    }
  }
  await syncProductUnits(db, productId);
}

export async function variantUnits(db: Queryable, productId: number, size: string, color: string) {
  const row = await db.query<{ units: number }>(
    'SELECT units FROM product_stock WHERE product_id = $1 AND size = $2 AND color = $3',
    [productId, size, color],
  );
  if (row.rowCount) return Number(row.rows[0].units);
  const any = await db.query('SELECT 1 FROM product_stock WHERE product_id = $1 LIMIT 1', [productId]);
  if (any.rowCount) return 0;
  return null;
}

export async function changeVariantStock(
  db: Queryable,
  productId: number,
  size: string,
  color: string,
  delta: number,
) {
  const current = await variantUnits(db, productId, size, color);
  if (current === null) {
    const updated = await db.query<{ units_available: number }>(
      'UPDATE products SET units_available = units_available + $1 WHERE id = $2 AND units_available + $1 >= 0 RETURNING units_available',
      [delta, productId],
    );
    if (!updated.rowCount) return false;
    await db.query('UPDATE products SET stock_status = $1 WHERE id = $2', [stockStatus(Number(updated.rows[0].units_available)), productId]);
    return true;
  }
  const updated = await db.query(
    `UPDATE product_stock SET units = units + $1
     WHERE product_id = $2 AND size = $3 AND color = $4 AND units + $1 >= 0`,
    [delta, productId, size, color],
  );
  if (!updated.rowCount) return false;
  await syncProductUnits(db, productId);
  return true;
}

/**
 * Applies an edited variant grid without discarding stock for rows that were
 * not changed. Rows removed from the grid are dropped; new rows start at zero
 * unless a quantity was supplied. The product totals are then recalculated.
 */
export async function setVariantStock(db: Queryable, productId: number, variants: VariantInput[]) {
  const existing = await db.query<{ size: string; color: string }>(
    'SELECT size, color FROM product_stock WHERE product_id = $1',
    [productId],
  );
  const byKey = new Map<string, VariantInput>();
  for (const variant of variants) byKey.set(`${variant.size}\u0000${variant.color}`, variant);
  for (const row of existing.rows) {
    if (byKey.has(`${row.size}\u0000${row.color}`)) continue;
    await db.query(
      'DELETE FROM product_stock WHERE product_id = $1 AND size = $2 AND color = $3',
      [productId, row.size, row.color],
    );
  }
  for (const variant of variants) {
    const units = Math.max(0, Math.trunc(variant.units));
    const updated = await db.query(
      `UPDATE product_stock SET units = $3
       WHERE product_id = $1 AND size = $2 AND color = $4`,
      [productId, variant.size, units, variant.color],
    );
    if (!updated.rowCount) {
      await db.query(
        'INSERT INTO product_stock (product_id, size, color, units) VALUES ($1, $2, $3, $4)',
        [productId, variant.size, variant.color, units],
      );
    }
  }
  await syncProductUnits(db, productId);
}

/**
 * Keeps size/colour option tables in sync. When a variant grid is supplied it
 * is applied in place; otherwise the legacy "same units for every variant"
 * behaviour is used (needed when only the basic product fields are sent).
 */
export async function syncProductOptions(
  db: Queryable,
  productId: number,
  sizes: string[],
  colors: string[],
  variants?: VariantInput[],
  defaultUnits = 0,
) {
  const sizeList = sizes.length ? sizes : [''];
  const colorList = colors.length ? colors : [''];
  await db.query(
    `DELETE FROM product_sizes WHERE product_id = $1 AND NOT (size = ANY($2::text[]))`,
    [productId, sizeList],
  );
  await db.query(
    `DELETE FROM product_colors WHERE product_id = $1 AND NOT (color = ANY($2::text[]))`,
    [productId, colorList],
  );
  for (const size of sizeList) await db.query('INSERT INTO product_sizes (product_id, size) VALUES ($1, $2) ON CONFLICT DO NOTHING', [productId, size]);
  for (const color of colorList) await db.query('INSERT INTO product_colors (product_id, color) VALUES ($1, $2) ON CONFLICT DO NOTHING', [productId, color]);
  if (variants?.length) await setVariantStock(db, productId, variants);
  else await rebuildStock(db, productId, sizes, colors, defaultUnits);
}
