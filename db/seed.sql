-- Deterministic demo data (fixed UUIDs so demos and generated tests are repeatable).
INSERT INTO customers (id, email, full_name, role, password_demo) VALUES
  ('11111111-1111-1111-1111-111111111111', 'ada@example.com',   'Ada Lovelace', 'admin',    'demo-pass-ada'),
  ('22222222-2222-2222-2222-222222222222', 'grace@example.com', 'Grace Hopper', 'customer', 'demo-pass-grace'),
  ('33333333-3333-3333-3333-333333333333', 'alan@example.com',  'Alan Turing',  'customer', 'demo-pass-alan')
ON CONFLICT (id) DO NOTHING;

INSERT INTO transactions (id, customer_id, amount, currency, status) VALUES
  ('aaaaaaa1-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 42.50,  'USD', 'settled'),
  ('aaaaaaa1-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 19.99,  'USD', 'refunded'),
  ('aaaaaaa1-0000-0000-0000-000000000003', '33333333-3333-3333-3333-333333333333', 999.00, 'EUR', 'settled'),
  ('aaaaaaa1-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 5.00,   'USD', 'declined')
ON CONFLICT (id) DO NOTHING;
