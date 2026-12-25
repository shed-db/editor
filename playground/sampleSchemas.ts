/** A small shop, written the way a person writes it for each database, with things in it that no diagram shows. */

export const POSTGRESQL_SHOP = `-- Who can sign in.
CREATE TYPE user_role AS ENUM ('customer', 'staff');

CREATE TABLE users (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email       text NOT NULL,          -- unique without case, see the index below
    role        user_role NOT NULL DEFAULT 'customer',
    created_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);

CREATE UNIQUE INDEX users_email_unique ON users (lower(email)) WHERE deleted_at IS NULL;

CREATE TABLE products (
    id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name   text NOT NULL,
    price  numeric(10, 2) NOT NULL CHECK (price >= 0),
    tags   text[] NOT NULL DEFAULT '{}'
);

CREATE INDEX products_tags ON products USING gin (tags);

CREATE TABLE orders (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    bigint NOT NULL REFERENCES users (id),
    placed_at  timestamptz NOT NULL DEFAULT now(),
    note       text
);

CREATE TABLE order_items (
    order_id    bigint NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    product_id  bigint NOT NULL REFERENCES products (id),
    quantity    integer NOT NULL DEFAULT 1,
    unit_price  numeric(10, 2) NOT NULL,
    total       numeric(12, 2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
    PRIMARY KEY (order_id, product_id)
);

CREATE VIEW order_totals AS
SELECT order_id, sum(total) AS total
FROM order_items
GROUP BY order_id;
`;

export const MYSQL_SHOP = `-- Who can sign in.
CREATE TABLE users (
    id          bigint unsigned NOT NULL AUTO_INCREMENT,
    email       varchar(255) NOT NULL,
    role        enum('customer', 'staff') NOT NULL DEFAULT 'customer',
    created_at  datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY users_email (email)
) ENGINE=InnoDB;

CREATE TABLE products (
    id     bigint unsigned NOT NULL AUTO_INCREMENT,
    name   varchar(200) NOT NULL,
    price  decimal(10, 2) NOT NULL,
    PRIMARY KEY (id),
    FULLTEXT KEY products_name (name),
    CONSTRAINT products_price CHECK (price >= 0)
) ENGINE=InnoDB;

CREATE TABLE orders (
    id         bigint unsigned NOT NULL AUTO_INCREMENT,
    user_id    bigint unsigned NOT NULL,
    placed_at  datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
    note       text,
    PRIMARY KEY (id),
    KEY orders_user (user_id),
    CONSTRAINT orders_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE order_items (
    order_id    bigint unsigned NOT NULL,
    product_id  bigint unsigned NOT NULL,
    quantity    int NOT NULL DEFAULT 1,
    unit_price  decimal(10, 2) NOT NULL,
    total       decimal(12, 2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
    PRIMARY KEY (order_id, product_id),
    KEY order_items_product (product_id),
    CONSTRAINT order_items_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
    CONSTRAINT order_items_product FOREIGN KEY (product_id) REFERENCES products (id)
) ENGINE=InnoDB;

CREATE VIEW order_totals AS
SELECT order_id, sum(total) AS total
FROM order_items
GROUP BY order_id;
`;
