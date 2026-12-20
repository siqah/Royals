import type { QueryResultRow } from 'pg';
import { pool, type Queryable } from './db';
import { HttpError } from './errors';
import { likePattern, money } from './util';

export type ProductImage = { path: string; isPrimary: boolean };
export type Category = { id: number; name: string; slug: string };

export type Product = {
  id: number;
  name: string;
  slug: string;
  description: string;
  priceKsh: number;
  unitsAvailable: number;
  stockStatus: 'in_stock' | 'low_stock' | 'out_of_stock';
  genderCategory: string;
  rating: number | null;
  soldCount: number;
  videoPath: string | null;
  videoThumbnail: string | null;
  createdAt: string;
  category: Category | null;
  featured: boolean;
  images: ProductImage[];
  image: string | null;
  sizes: string[];
  colors: string[];
  variants: { size: string; color: string; units: number }[];
};

const PRODUCT_FROM = `
  SELECT p.id, p.name, p.slug, p.description, p.price_ksh, p.units_available, p.stock_status,
         p.gender_category, p.rating, p.sold_count, p.video_path, p.video_thumbnail, p.created_at,
         c.id AS category_id, c.name AS category_name, c.slug AS category_slug,
         EXISTS(SELECT 1 FROM featured_products f WHERE f.product_id = p.id) AS featured,
         COALESCE((
           SELECT json_agg(json_build_object('path', i.path, 'isPrimary', i.is_primary) ORDER BY i.is_primary DESC, i.sort_order, i.id)
           FROM product_images i WHERE i.product_id = p.id
         ), '[]'::json) AS images,
         COALESCE((SELECT json_agg(s.size ORDER BY s.size) FROM product_sizes s WHERE s.product_id = p.id), '[]'::json) AS sizes,
         COALESCE((SELECT json_agg(col.color ORDER BY col.color) FROM product_colors col WHERE col.product_id = p.id), '[]'::json) AS colors,
         COALESCE((
           SELECT json_agg(json_build_object('size', st.size, 'color', st.color, 'units', st.units) ORDER BY st.size, st.color)
           FROM product_stock st WHERE st.product_id = p.id
         ), '[]'::json) AS variants
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
`;

const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'One size'];

export function sortSizes(sizes: string[]): string[] {
  return [...sizes].sort((left, right) => {
    const leftRank = SIZE_ORDER.indexOf(left);
    const rightRank = SIZE_ORDER.indexOf(right);
    if (leftRank === -1 && rightRank === -1) return left.localeCompare(right);
    if (leftRank === -1) return 1;
    if (rightRank === -1) return -1;
    return leftRank - rightRank;
  });
}

export function mapProduct(row: QueryResultRow): Product {
  const images = (row.images || []) as ProductImage[];
  const primary = images.find((image) => image.isPrimary) || images[0];
  return {
    id: Number(row.id),
    name: row.name,
    slug: row.slug,
    description: row.description,
    priceKsh: money(row.price_ksh),
    unitsAvailable: Number(row.units_available),
    stockStatus: row.stock_status,
    genderCategory: row.gender_category,
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    soldCount: Number(row.sold_count || 0),
    videoPath: row.video_path,
    videoThumbnail: row.video_thumbnail,
    createdAt: new Date(row.created_at).toISOString(),
    category: row.category_id
      ? { id: Number(row.category_id), name: row.category_name, slug: row.category_slug }
      : null,
    featured: Boolean(row.featured),
    images,
    image: primary?.path ?? null,
    sizes: sortSizes((row.sizes || []) as string[]),
    colors: (row.colors || []) as string[],
    variants: ((row.variants || []) as { size: string; color: string; units: number }[]).map((variant) => ({
      size: variant.size,
      color: variant.color,
      units: Number(variant.units),
    })),
  };
}

export type ListFilters = {
  search?: string;
  brand?: string;
  gender?: string;
  section?: 'featured' | 'new' | 'recommended';
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'popular';
  page: number;
  limit: number;
};

const ORDER: Record<NonNullable<ListFilters['sort']>, string> = {
  newest: 'p.id DESC',
  price_asc: 'p.price_ksh ASC, p.id DESC',
  price_desc: 'p.price_ksh DESC, p.id DESC',
  popular: 'p.sold_count DESC, p.rating DESC NULLS LAST, p.id DESC',
};

export async function listProducts(filters: ListFilters, db: Queryable = pool) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filters.search) {
    params.push(likePattern(filters.search));
    where.push(`(p.name ILIKE $${params.length} ESCAPE '\\' OR p.description ILIKE $${params.length} ESCAPE '\\')`);
  }
  if (filters.brand) {
    params.push(filters.brand.toLowerCase());
    where.push(`c.slug = $${params.length}`);
  }
  if (filters.gender && filters.gender !== 'all') {
    params.push(filters.gender.toLowerCase());
    if (filters.gender === 'men' || filters.gender === 'women') {
      where.push(`(p.gender_category = $${params.length} OR p.gender_category = 'all')`);
    } else {
      where.push(`p.gender_category = $${params.length}`);
    }
  }
  if (filters.section === 'featured') {
    where.push('EXISTS (SELECT 1 FROM featured_products f WHERE f.product_id = p.id)');
  }
  const sort = filters.section === 'recommended'
    ? ORDER.popular
    : filters.section === 'featured'
      ? '(SELECT f.position FROM featured_products f WHERE f.product_id = p.id) ASC, p.id DESC'
      : filters.section === 'new'
        ? ORDER.newest
        : ORDER[filters.sort || 'newest'];
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const count = await db.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM products p LEFT JOIN categories c ON c.id = p.category_id ${whereSql}`,
    params,
  );
  const offset = (filters.page - 1) * filters.limit;
  params.push(filters.limit, offset);
  const rows = await db.query(
    `${PRODUCT_FROM} ${whereSql} ORDER BY ${sort} LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    products: rows.rows.map(mapProduct),
    total: Number(count.rows[0]?.count || 0),
    page: filters.page,
    limit: filters.limit,
  };
}

export async function getProduct(idOrSlug: string, db: Queryable = pool): Promise<Product> {
  const numeric = /^\d+$/.test(idOrSlug);
  const result = await db.query(
    `${PRODUCT_FROM} WHERE ${numeric ? 'p.id = $1' : 'p.slug = $1'} LIMIT 1`,
    [numeric ? Number(idOrSlug) : idOrSlug],
  );
  const row = result.rows[0];
  if (!row) throw new HttpError(404, 'Product not found');
  return mapProduct(row);
}

export async function relatedProducts(product: Product, db: Queryable = pool): Promise<Product[]> {
  if (!product.category) return [];
  const rows = await db.query(
    `${PRODUCT_FROM} WHERE c.id = $1 AND p.id <> $2 ORDER BY p.sold_count DESC, p.id DESC LIMIT 4`,
    [product.category.id, product.id],
  );
  return rows.rows.map(mapProduct);
}

export async function listCategories(db: Queryable = pool): Promise<Category[]> {
  const rows = await db.query<Category & { id: number }>('SELECT id, name, slug FROM categories ORDER BY name ASC');
  return rows.rows.map((row) => ({ id: Number(row.id), name: row.name, slug: row.slug }));
}

export async function suggestProducts(query: string, db: Queryable = pool) {
  const rows = await db.query(
    `SELECT p.id, p.name, p.slug, p.price_ksh,
            (SELECT i.path FROM product_images i WHERE i.product_id = p.id ORDER BY i.is_primary DESC, i.sort_order LIMIT 1) AS image
     FROM products p
     WHERE p.name ILIKE $1 ESCAPE '\\'
     ORDER BY p.sold_count DESC, p.id DESC
     LIMIT 8`,
    [likePattern(query)],
  );
  return rows.rows.map((row) => ({
    id: Number(row.id),
    name: row.name as string,
    slug: row.slug as string,
    priceKsh: money(row.price_ksh as string),
    image: (row.image as string | null) ?? null,
  }));
}
