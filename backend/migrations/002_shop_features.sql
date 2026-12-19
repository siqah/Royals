CREATE TABLE product_stock (
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size VARCHAR(20) NOT NULL DEFAULT '',
  color VARCHAR(80) NOT NULL DEFAULT '',
  units INTEGER NOT NULL DEFAULT 0 CHECK (units >= 0),
  PRIMARY KEY (product_id, size, color)
);

INSERT INTO product_stock (product_id, size, color, units)
SELECT product_id, size, color,
  (units_available / combo_count) + CASE WHEN rn <= (units_available % combo_count) THEN 1 ELSE 0 END
FROM (
  SELECT p.id AS product_id,
         COALESCE(s.size, '') AS size,
         COALESCE(c.color, '') AS color,
         p.units_available,
         COUNT(*) OVER (PARTITION BY p.id) AS combo_count,
         ROW_NUMBER() OVER (PARTITION BY p.id ORDER BY COALESCE(s.size, ''), COALESCE(c.color, '')) AS rn
  FROM products p
  LEFT JOIN product_sizes s ON s.product_id = p.id
  LEFT JOIN product_colors c ON c.product_id = p.id
) combos;

CREATE TABLE password_resets (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE payments DROP CONSTRAINT payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check CHECK (status IN ('pending', 'success', 'failed', 'refunded'));
ALTER TABLE payments ADD COLUMN refund_reference VARCHAR(120);
