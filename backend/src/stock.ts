import type { Queryable } from './db';
import { stockStatus } from './util';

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
