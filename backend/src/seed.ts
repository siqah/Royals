import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { pool } from './db';
import { migrate } from './migrate';
import { slugify, stockStatus } from './util';

type SeedProduct = {
  name: string;
  description: string;
  price: number;
  units: number;
  collection: string;
  sizes: string[];
  colors: string[];
  rating: number;
  sold: number;
  featured?: boolean;
};

const categories: Array<[string, string]> = [
  ['Dresses', 'dresses'],
  ['Tops & Blouses', 'tops'],
  ['Skirts', 'skirts'],
  ['Trousers', 'trousers'],
  ['Co-ords & Jumpsuits', 'coords'],
  ['Occasion', 'occasion'],
  ['Outerwear', 'outerwear'],
  ['Accessories', 'accessories'],
];

const retiredShoeSlugs = [
  'lacoste-officials',
  'nike-portal',
  'airforce-cactus-plant',
  'jordan-3-blavin',
  'air-max-97',
  'adidas-gazelle',
  'samba-messi',
  'new-balance-740',
  'vans-knu-skool',
  'jordan-4-pink-oreo',
  'clarks-wallabee',
  'fluffy-sandals',
  'puma-court',
  'timberland-casuals',
  'chuck-canvas',
  'clarks-desert-boot',
  'nike-pegasus',
];

const retiredShoeCategories = [
  'nike', 'adidas', 'puma', 'converse', 'fila', 'jordan', 'vans', 'gucci',
  'timberland', 'lv', 'newbalance', 'clarks', 'other',
];

const clothingSizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

const products: SeedProduct[] = [
  {
    name: 'Ivory Silk Midi Dress',
    description: 'A fluid silk midi with a soft V neckline and a full skirt. Made for daytime events and evening dinners.',
    price: 8900, units: 18, collection: 'dresses', rating: 4.8, sold: 42, featured: true,
    sizes: clothingSizes, colors: ['Ivory', 'Champagne'],
  },
  {
    name: 'Champagne Wrap Dress',
    description: 'A wrap dress in champagne crepe with a defined waist and a midi hem. Easy to wear from office to evening.',
    price: 7600, units: 16, collection: 'dresses', rating: 4.7, sold: 38, featured: true,
    sizes: clothingSizes, colors: ['Champagne', 'Black'],
  },
  {
    name: 'Floral Maxi Dress',
    description: 'A flowing maxi in blush and sage florals, with a gathered waist and a light lining.',
    price: 8200, units: 14, collection: 'dresses', rating: 4.6, sold: 29,
    sizes: clothingSizes, colors: ['Blush', 'Sage'],
  },
  {
    name: 'Black Satin Evening Gown',
    description: 'A floor-length satin gown with a clean neckline and a soft drape. Cut for formal evenings.',
    price: 14500, units: 10, collection: 'occasion', rating: 4.9, sold: 21, featured: true,
    sizes: clothingSizes, colors: ['Black', 'Navy'],
  },
  {
    name: 'Gold Sequin Mini Dress',
    description: 'A sequin mini with long sleeves and a fitted waist, made for celebrations and evening plans.',
    price: 9800, units: 12, collection: 'occasion', rating: 4.5, sold: 18,
    sizes: clothingSizes, colors: ['Gold', 'Black'],
  },
  {
    name: 'Cream Tailored Blouse',
    description: 'A cream blouse with a neat collar, covered buttons, and a relaxed tuck-in hem for workdays.',
    price: 4200, units: 22, collection: 'tops', rating: 4.6, sold: 51, featured: true,
    sizes: clothingSizes, colors: ['Cream', 'White', 'Black'],
  },
  {
    name: 'Blush Linen Shirt',
    description: 'A breathable linen shirt in blush, with a soft collar and rolled-sleeve option for warm Nairobi days.',
    price: 3900, units: 20, collection: 'tops', rating: 4.4, sold: 33,
    sizes: clothingSizes, colors: ['Blush', 'White'],
  },
  {
    name: 'Ivory Silk Cami',
    description: 'A silk camisole with fine straps and a bias cut. Wear it alone or under a blazer.',
    price: 3500, units: 24, collection: 'tops', rating: 4.5, sold: 27,
    sizes: clothingSizes, colors: ['Ivory', 'Black'],
  },
  {
    name: 'Emerald Pleated Skirt',
    description: 'A midi pleated skirt in emerald with a smooth waistband and a full, easy swing.',
    price: 5400, units: 15, collection: 'skirts', rating: 4.7, sold: 24, featured: true,
    sizes: clothingSizes, colors: ['Emerald', 'Black'],
  },
  {
    name: 'Navy Wide-Leg Trousers',
    description: 'High-waist navy trousers with a wide leg and a clean crease, cut for the office and evenings out.',
    price: 6100, units: 18, collection: 'trousers', rating: 4.6, sold: 31,
    sizes: clothingSizes, colors: ['Navy', 'Black', 'Camel'],
  },
  {
    name: 'Rose Co-ord Set',
    description: 'A matching rose blouse and wide-leg trouser set in the same soft fabric. Wear the pieces together or apart.',
    price: 11200, units: 12, collection: 'coords', rating: 4.8, sold: 19, featured: true,
    sizes: clothingSizes, colors: ['Rose', 'Ivory'],
  },
  {
    name: 'Ivory Tailored Jumpsuit',
    description: 'A tailored ivory jumpsuit with a defined waist and a straight leg, ready for work or dinner.',
    price: 9800, units: 11, collection: 'coords', rating: 4.5, sold: 16,
    sizes: clothingSizes, colors: ['Ivory', 'Black'],
  },
  {
    name: 'Camel Wool Coat',
    description: 'A camel wool-blend coat with a clean lapel and a mid-calf length for cooler evenings.',
    price: 12800, units: 9, collection: 'outerwear', rating: 4.8, sold: 14, featured: true,
    sizes: clothingSizes, colors: ['Camel', 'Black'],
  },
  {
    name: 'Soft Knit Cardigan',
    description: 'A fine knit cardigan in warm beige, with covered buttons and a relaxed shoulder.',
    price: 4800, units: 17, collection: 'outerwear', rating: 4.4, sold: 22,
    sizes: clothingSizes, colors: ['Beige', 'Black'],
  },
  {
    name: 'Tailored Black Blazer',
    description: 'A structured black blazer with a single button and a sharp shoulder, made to finish workwear.',
    price: 8700, units: 13, collection: 'outerwear', rating: 4.7, sold: 26,
    sizes: clothingSizes, colors: ['Black', 'Ivory'],
  },
  {
    name: 'Pearl Evening Clutch',
    description: 'A compact pearl clutch with a gold clasp, sized for a phone, keys, and lipstick.',
    price: 3200, units: 20, collection: 'accessories', rating: 4.6, sold: 35,
    sizes: ['One size'], colors: ['Pearl', 'Black'],
  },
  {
    name: 'Silk Print Scarf',
    description: 'A silk scarf in blush and gold florals. Wear it at the neck, in the hair, or on a bag.',
    price: 2800, units: 28, collection: 'accessories', rating: 4.5, sold: 40,
    sizes: ['One size'], colors: ['Blush', 'Gold'],
  },
];

async function ensureOptions(productId: number, product: SeedProduct) {
  for (const size of product.sizes) {
    await pool.query('INSERT INTO product_sizes (product_id, size) VALUES ($1, $2) ON CONFLICT DO NOTHING', [productId, size]);
  }
  for (const color of product.colors) {
    await pool.query('INSERT INTO product_colors (product_id, color) VALUES ($1, $2) ON CONFLICT DO NOTHING', [productId, color]);
    for (const size of product.sizes) {
      await pool.query(
        `INSERT INTO product_stock (product_id, size, color, units) VALUES ($1, $2, $3, 2)
         ON CONFLICT (product_id, size, color) DO NOTHING`,
        [productId, size, color],
      );
    }
  }
}

async function setDemoImage(productId: number, slug: string) {
  const imagePath = `/products/${slug}.jpg`;
  const updated = await pool.query(
    `UPDATE product_images SET path = $1 WHERE product_id = $2 AND is_primary = true`,
    [imagePath, productId],
  );
  if (!updated.rowCount) {
    await pool.query(
      `INSERT INTO product_images (product_id, path, sort_order, is_primary) VALUES ($1, $2, 0, true)`,
      [productId, imagePath],
    );
  }
}

async function retireShoeCatalog() {
  await pool.query('DELETE FROM products WHERE slug = ANY($1::text[])', [retiredShoeSlugs]);
  await pool.query(
    `DELETE FROM categories
     WHERE slug = ANY($1::text[])
       AND NOT EXISTS (SELECT 1 FROM products WHERE products.category_id = categories.id)`,
    [retiredShoeCategories],
  );
}

async function main() {
  const password = process.env.SEED_ADMIN_PASSWORD || '';
  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@royals.test').toLowerCase();
  await migrate();
  for (const [name, slug] of categories) {
    await pool.query(
      `INSERT INTO categories (name, slug) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [name, slug],
    );
    await pool.query(
      `UPDATE categories SET name = $1 WHERE slug = $2 AND name <> $1
         AND NOT EXISTS (SELECT 1 FROM categories WHERE name = $1 AND slug <> $2)`,
      [name, slug],
    );
  }
  await retireShoeCatalog();
  if (password.length >= 8) {
    const rounds = Number(process.env.BCRYPT_ROUNDS || 12);
    const hash = await bcrypt.hash(password, rounds);
    await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Grenel Boutique Admin', $1, $2, 'admin')
       ON CONFLICT (email) DO NOTHING`,
      [email, hash],
    );
  }
  await pool.query(
    `UPDATE users SET name = 'Grenel Boutique Admin' WHERE email = $1 AND name = 'Royals Admin'`,
    [email],
  );
  let position = 1;
  for (const product of products) {
    const category = await pool.query('SELECT id FROM categories WHERE slug = $1', [product.collection]);
    const slug = slugify(product.name);
    const inserted = await pool.query(
      `INSERT INTO products (name, slug, description, price_ksh, units_available, category_id, gender_category, stock_status, rating, sold_count)
       VALUES ($1,$2,$3,$4,$5,$6,'women',$7,$8,$9)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id`,
      [
        product.name,
        slug,
        product.description,
        product.price,
        product.units,
        category.rows[0].id,
        stockStatus(product.units),
        product.rating,
        product.sold,
      ],
    );
    if (!inserted.rowCount) {
      const existing = await pool.query('SELECT id FROM products WHERE slug = $1', [slug]);
      if (existing.rowCount) {
        const existingId = Number(existing.rows[0].id);
        await setDemoImage(existingId, slug);
        await ensureOptions(existingId, product);
      }
      continue;
    }
    const id = Number(inserted.rows[0].id);
    for (const size of product.sizes) {
      await pool.query('INSERT INTO product_sizes (product_id, size) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, size]);
    }
    for (const color of product.colors) {
      await pool.query('INSERT INTO product_colors (product_id, color) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, color]);
    }
    const combos = product.sizes.length * product.colors.length || 1;
    const base = Math.floor(product.units / combos);
    let remainder = product.units % combos;
    for (const size of product.sizes.length ? product.sizes : ['']) {
      for (const color of product.colors.length ? product.colors : ['']) {
        const units = base + (remainder > 0 ? 1 : 0);
        if (remainder > 0) remainder -= 1;
        await pool.query(
          `INSERT INTO product_stock (product_id, size, color, units) VALUES ($1, $2, $3, $4)
           ON CONFLICT (product_id, size, color) DO NOTHING`,
          [id, size, color, units],
        );
      }
    }
    await setDemoImage(id, slug);
    if (product.featured) {
      await pool.query(
        'INSERT INTO featured_products (product_id, position) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [id, position],
      );
      position += 1;
    }
  }
  console.log(password.length >= 8 ? `Seed complete. Admin email: ${email}` : 'Seed complete. Set SEED_ADMIN_PASSWORD to create the admin.');
}

export async function seedCatalog() {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [872341]);
    await main();
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [872341]).catch(() => undefined);
    client.release();
  }
}

if (require.main === module) {
  main()
    .then(() => pool.end())
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : 'Seed failed');
      process.exit(1);
    });
}
