CREATE TABLE shop_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  shop_name VARCHAR(120) NOT NULL DEFAULT 'Grenel Boutique',
  shop_address TEXT NOT NULL DEFAULT 'Digital Shopping Mall, Moi Avenue - Shop G32, Nairobi',
  shop_phone VARCHAR(64) NOT NULL DEFAULT '+254 724 797975 / +254 769 079067',
  shop_kra_pin VARCHAR(30) NOT NULL DEFAULT '',
  vat_registered BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO shop_settings (id) VALUES (1);

ALTER TABLE media ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true;
