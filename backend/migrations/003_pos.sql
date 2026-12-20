ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('customer', 'admin', 'cashier'));

CREATE TABLE pos_shifts (
  id SERIAL PRIMARY KEY,
  cashier_id INTEGER NOT NULL REFERENCES users(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  opening_float NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (opening_float >= 0),
  closing_cash NUMERIC(10,2),
  expected_cash NUMERIC(10,2),
  notes TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed'))
);

CREATE UNIQUE INDEX pos_shifts_one_open ON pos_shifts (cashier_id) WHERE status = 'open';

CREATE TABLE pos_sales (
  id SERIAL PRIMARY KEY,
  receipt_no VARCHAR(32) NOT NULL UNIQUE,
  shift_id INTEGER NOT NULL REFERENCES pos_shifts(id),
  cashier_id INTEGER NOT NULL REFERENCES users(id),
  customer_name VARCHAR(200),
  customer_phone VARCHAR(32),
  customer_kra_pin VARCHAR(20),
  subtotal NUMERIC(10,2) NOT NULL,
  discount NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  discount_reason VARCHAR(200),
  taxable_amount NUMERIC(10,2) NOT NULL,
  vat_amount NUMERIC(10,2) NOT NULL,
  total NUMERIC(10,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'voided', 'returned')),
  etims_status VARCHAR(30) NOT NULL DEFAULT 'not_submitted',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pos_sale_items (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES pos_sales(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name VARCHAR(255) NOT NULL,
  size VARCHAR(20) NOT NULL DEFAULT '',
  color VARCHAR(80) NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  returned_qty INTEGER NOT NULL DEFAULT 0 CHECK (returned_qty >= 0),
  unit_price NUMERIC(10,2) NOT NULL,
  line_total NUMERIC(10,2) NOT NULL
);

CREATE TABLE pos_payments (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES pos_sales(id) ON DELETE CASCADE,
  method VARCHAR(20) NOT NULL CHECK (method IN ('cash', 'mpesa', 'card', 'bank')),
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  tendered NUMERIC(10,2),
  change_due NUMERIC(10,2) NOT NULL DEFAULT 0,
  mpesa_phone VARCHAR(32),
  mpesa_code VARCHAR(20),
  reference VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pos_stk_requests (
  id SERIAL PRIMARY KEY,
  checkout_request_id VARCHAR(80) NOT NULL UNIQUE,
  cashier_id INTEGER NOT NULL REFERENCES users(id),
  phone VARCHAR(32) NOT NULL,
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'success', 'failed')),
  mpesa_code VARCHAR(20),
  result_desc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pos_held_sales (
  id SERIAL PRIMARY KEY,
  cashier_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label VARCHAR(80) NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pos_returns (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES pos_sales(id),
  cashier_id INTEGER NOT NULL REFERENCES users(id),
  reason VARCHAR(200) NOT NULL,
  refund_method VARCHAR(20) NOT NULL CHECK (refund_method IN ('cash', 'mpesa', 'card', 'bank')),
  amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE pos_return_items (
  id SERIAL PRIMARY KEY,
  return_id INTEGER NOT NULL REFERENCES pos_returns(id) ON DELETE CASCADE,
  sale_item_id INTEGER NOT NULL REFERENCES pos_sale_items(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  amount NUMERIC(10,2) NOT NULL
);
