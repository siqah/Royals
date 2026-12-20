import 'dotenv/config';
import bcrypt from 'bcryptjs';
import fs from 'fs/promises';
import path from 'path';
import { pool } from './db';
import { migrate } from './migrate';
import { slugify, stockStatus } from './util';

type SeedProduct = {
  name: string;
  description: string;
  price: number;
  units: number;
  brand: string;
  gender: string;
  sizes: string[];
  colors: string[];
  rating: number;
  sold: number;
  featured?: boolean;
  accent: string;
};

const categories: Array<[string, string]> = [
  ['Nike', 'nike'],
  ['Adidas', 'adidas'],
  ['Puma', 'puma'],
  ['Converse', 'converse'],
  ['Fila', 'fila'],
  ['Jordan', 'jordan'],
  ['Vans', 'vans'],
  ['Gucci', 'gucci'],
  ['Timberland', 'timberland'],
  ['LV', 'lv'],
  ['New Balance', 'newbalance'],
  ['Clarks', 'clarks'],
  ['Other', 'other'],
];

const products: SeedProduct[] = [
  {
    name: 'Lacoste Officials',
    description: 'Leather low-top with the crocodile mark, a cushioned footbed, and a rubber outsole for everyday wear.',
    price: 3500, units: 0, brand: 'puma', gender: 'all', rating: 4.4, sold: 12, featured: true, accent: '#c6a15b',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Black/gold', 'Grey/gold', 'Brown/gold'],
  },
  {
    name: 'Nike Portal',
    description: 'Layered street runner with a sculpted midsole, breathable upper, and durable grip.',
    price: 3200, units: 40, brand: 'nike', gender: 'men', rating: 4.6, sold: 80, featured: true, accent: '#3a7bd5',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Blue', 'Black', 'White'],
  },
  {
    name: 'Airforce Cactus Plant',
    description: 'Air Force 1 silhouette with exaggerated detailing, premium leather, and the classic cupsole.',
    price: 3500, units: 18, brand: 'nike', gender: 'unisex', rating: 4.8, sold: 64, featured: true, accent: '#f5f5f5',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['White'],
  },
  {
    name: 'Jordan 3 Blavin',
    description: 'Leather Jordan 3 with elephant-print overlays, a visible heel Air unit, and a padded collar.',
    price: 3200, units: 14, brand: 'jordan', gender: 'men', rating: 4.7, sold: 41, featured: true, accent: '#f0c419',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Yellow/white'],
  },
  {
    name: 'Air Max 97',
    description: 'Ripple-upper Air Max with a full-length visible Air unit. Soft pink, green, and cream colourways.',
    price: 3200, units: 22, brand: 'nike', gender: 'women', rating: 4.5, sold: 55, accent: '#e58ab0',
    sizes: ['36', '37', '38', '39', '40', '41'],
    colors: ['Pink', 'Green', 'Cream'],
  },
  {
    name: 'Adidas Gazelle',
    description: 'Suede Gazelle with the T-toe, gum-rubber sole, and gold foil branding.',
    price: 3400, units: 26, brand: 'adidas', gender: 'unisex', rating: 4.6, sold: 90, featured: true, accent: '#7eb6d6',
    sizes: ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45'],
    colors: ['Baby blue', 'Grey', 'Black'],
  },
  {
    name: 'Samba Messi',
    description: 'Leather Samba with suede overlays, a gum sole, and Messi-inspired colour accents.',
    price: 2999, units: 9, brand: 'adidas', gender: 'men', rating: 4.2, sold: 33, accent: '#8a5a3b',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Brown'],
  },
  {
    name: 'New Balance 740',
    description: 'High-top retro runner in leather and mesh with a cushioned midsole.',
    price: 3499, units: 16, brand: 'newbalance', gender: 'all', rating: 4.3, sold: 21, accent: '#9bb7c9',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Grey/baby blue'],
  },
  {
    name: 'Vans Knu Skool',
    description: 'Chunky reissue of the 90s skate shoe with a puffed tongue, suede upper, and waffle sole.',
    price: 2800, units: 30, brand: 'vans', gender: 'casual', rating: 4.4, sold: 48, accent: '#d7c4a3',
    sizes: ['38', '39', '40', '41', '42', '43', '44'],
    colors: ['Brown/blue', 'Black/white'],
  },
  {
    name: 'Jordan 4 Pink Oreo',
    description: 'Jordan 4 in soft pink with mesh panels, plastic lace wings, and a speckled midsole.',
    price: 3499, units: 11, brand: 'jordan', gender: 'women', rating: 4.9, sold: 27, featured: true, accent: '#f3b6c8',
    sizes: ['36', '37', '38', '39', '40', '41'],
    colors: ['Pink'],
  },
  {
    name: 'Clarks Wallabee',
    description: 'Cushioned Clarks casual with a crepe sole and a soft leather upper.',
    price: 3200, units: 20, brand: 'clarks', gender: 'men', rating: 4.4, sold: 19, accent: '#c4a484',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Brown', 'Black'],
  },
  {
    name: 'Fluffy Sandals',
    description: 'Faux-fur slip-on sandals with a cushioned insole for warm days.',
    price: 2000, units: 36, brand: 'other', gender: 'women', rating: 4.8, sold: 58, accent: '#e7b7c6',
    sizes: ['36', '37', '38', '39', '40', '41'],
    colors: ['Brown', 'Grey', 'Black', 'Light pink'],
  },
  {
    name: 'Puma Court',
    description: 'Low-profile Puma court shoe for school and weekend wear.',
    price: 2999, units: 4, brand: 'puma', gender: 'children', rating: 4.1, sold: 15, accent: '#e10600',
    sizes: ['36', '37', '38', '39'],
    colors: ['Black', 'White'],
  },
  {
    name: 'Timberland Casuals',
    description: 'Premium leather casuals with a cushioned insole, built for Nairobi weather.',
    price: 2999, units: 12, brand: 'timberland', gender: 'men', rating: 4.3, sold: 17, accent: '#8d6e4c',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Black', 'Grey'],
  },
  {
    name: 'Chuck Canvas',
    description: 'Classic canvas court shoe with a rubber toe cap and vulcanised sole.',
    price: 2800, units: 24, brand: 'converse', gender: 'casual', rating: 4.5, sold: 44, accent: '#f2f2f2',
    sizes: ['36', '37', '38', '39', '40', '41', '42', '43', '44'],
    colors: ['White', 'Black'],
  },
  {
    name: 'Clarks Desert Boot',
    description: 'Suede desert boot with a crepe sole, made for formal and office wear.',
    price: 4200, units: 14, brand: 'clarks', gender: 'formal', rating: 4.5, sold: 22, accent: '#b08968',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Sand', 'Black'],
  },
  {
    name: 'Nike Pegasus',
    description: 'Everyday running shoe with a responsive foam midsole and a breathable mesh upper.',
    price: 4500, units: 20, brand: 'nike', gender: 'sports', rating: 4.6, sold: 36, accent: '#2f6fed',
    sizes: ['40', '41', '42', '43', '44', '45'],
    colors: ['Blue', 'Black'],
  },
];

function art(label: string, accent: string) {
  const safe = label.replace(/[&<>"]/g, '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
  <rect width="800" height="800" fill="#f3f3f3"/>
  <ellipse cx="400" cy="560" rx="230" ry="28" fill="#e4e4e4"/>
  <path d="M150 470c40-90 110-150 210-165 95-14 175 22 255 88 30 24 42 62 16 96-40 16-112 24-186 8-98-22-176-8-236 28-38 22-92 6-59-55z" fill="${accent}"/>
  <path d="M210 455c70-20 150-8 230 18" fill="none" stroke="#ffffff" stroke-width="10" stroke-linecap="round"/>
  <text x="400" y="700" text-anchor="middle" fill="#555" font-family="Georgia, serif" font-size="36">${safe}</text>
</svg>`;
}

async function main() {
  const password = process.env.SEED_ADMIN_PASSWORD || '';
  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@royals.test').toLowerCase();
  await migrate();
  const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'uploads');
  await fs.mkdir(uploadDir, { recursive: true });
  for (const [name, slug] of categories) {
    await pool.query('INSERT INTO categories (name, slug) VALUES ($1, $2) ON CONFLICT (slug) DO NOTHING', [name, slug]);
  }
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
    const category = await pool.query('SELECT id FROM categories WHERE slug = $1', [product.brand]);
    const slug = slugify(product.name);
    const inserted = await pool.query(
      `INSERT INTO products (name, slug, description, price_ksh, units_available, category_id, gender_category, stock_status, rating, sold_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (slug) DO NOTHING
       RETURNING id`,
      [
        product.name,
        slug,
        product.description,
        product.price,
        product.units,
        category.rows[0].id,
        product.gender,
        stockStatus(product.units),
        product.rating,
        product.sold,
      ],
    );
    if (!inserted.rowCount) {
      const existing = await pool.query('SELECT id FROM products WHERE slug = $1', [slug]);
      if (existing.rowCount) {
        const file = `seed-${slug}.svg`;
        const image = art(product.name, product.accent);
        await fs.writeFile(path.join(uploadDir, file), image);
        await pool.query(
          `INSERT INTO media (kind, original_name, stored_name, mime, size_bytes, bytes)
           VALUES ('image', $1, $2, 'image/svg+xml', $3, $4)
           ON CONFLICT (stored_name) DO UPDATE SET bytes = EXCLUDED.bytes, size_bytes = EXCLUDED.size_bytes`,
          [`${slug}.svg`, file, Buffer.byteLength(image), Buffer.from(image)],
        );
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
    const file = `seed-${slug}.svg`;
    const image = art(product.name, product.accent);
    await fs.writeFile(path.join(uploadDir, file), image);
    await pool.query(
      `INSERT INTO media (kind, original_name, stored_name, mime, size_bytes, bytes)
       VALUES ('image', $1, $2, 'image/svg+xml', $3, $4)
       ON CONFLICT (stored_name) DO UPDATE SET bytes = EXCLUDED.bytes, size_bytes = EXCLUDED.size_bytes`,
      [`${slug}.svg`, file, Buffer.byteLength(image), Buffer.from(image)],
    );
    await pool.query(
      `INSERT INTO product_images (product_id, path, sort_order, is_primary) VALUES ($1, $2, 0, true)`,
      [id, `/api/media/${file}`],
    );
    if (product.featured) {
      await pool.query(
        'INSERT INTO featured_products (product_id, position) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [id, position],
      );
      position += 1;
    }
  }
  const banner = art('Grenel Boutique', '#c6a15b');
  const bannerName = 'seed-hero-banner.svg';
  await fs.writeFile(path.join(uploadDir, bannerName), banner);
  await pool.query(
    `INSERT INTO media (kind, original_name, stored_name, mime, size_bytes, bytes)
     VALUES ('ad', 'New season', $1, 'image/svg+xml', $2, $3)
     ON CONFLICT (stored_name) DO UPDATE SET bytes = EXCLUDED.bytes, size_bytes = EXCLUDED.size_bytes`,
    [bannerName, Buffer.byteLength(banner), Buffer.from(banner)],
  );
  console.log(password.length >= 8 ? `Seed complete. Admin email: ${email}` : 'Seed complete. Set SEED_ADMIN_PASSWORD to create the admin.');
}

export async function seedCatalog() {
  await main();
}

if (require.main === module) {
  main()
    .then(() => pool.end())
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : 'Seed failed');
      process.exit(1);
    });
}
