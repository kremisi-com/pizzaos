-- Synthetic domain only. No application role, credentials, hooks or provider.
CREATE TABLE customers (
    id serial PRIMARY KEY, email text UNIQUE, consent boolean NOT NULL,
    session_active boolean NOT NULL, notify boolean NOT NULL
);
INSERT INTO customers(email, consent, session_active, notify)
VALUES ('same@example.invalid', true, true, true), ('held@example.invalid', true, true, true);

CREATE TABLE menu_images (store int, id int, image bytea NOT NULL, PRIMARY KEY(store,id));
INSERT INTO menu_images SELECT i%2,i,decode(repeat(md5(i::text),256),'hex')
FROM generate_series(1,1000) i;
CREATE TABLE site_images (id int PRIMARY KEY, image bytea NOT NULL);
INSERT INTO site_images SELECT i,decode(repeat(md5(i::text),256),'hex')
FROM generate_series(1,100) i;

CREATE TABLE orders (
    id int PRIMARY KEY, store int NOT NULL, image int NOT NULL,
    total int NOT NULL, state text NOT NULL,
    FOREIGN KEY(store,image) REFERENCES menu_images(store,id)
);
INSERT INTO orders SELECT i,i%2,1+(i-1)%1000,1000,'paid' FROM generate_series(1,15000) i;
CREATE TABLE receipts (
    operation int PRIMARY KEY, order_id int NOT NULL REFERENCES orders,
    share int NOT NULL, payer int NOT NULL, cents int NOT NULL, currency text NOT NULL,
    status text NOT NULL, idem text UNIQUE NOT NULL, UNIQUE(order_id,share)
);
INSERT INTO receipts SELECT id,id,1,id,1000,'EUR','paid','k'||id FROM orders;
CREATE TABLE notes (
    order_id int PRIMARY KEY REFERENCES orders, closed_at timestamptz NOT NULL,
    held boolean NOT NULL, body text
);
INSERT INTO notes SELECT i,'2026-12-25 12:00Z',false,'test' FROM generate_series(1,52) i;
INSERT INTO notes VALUES (53,'2026-12-25 12:00:00.001Z',false,'recent');
