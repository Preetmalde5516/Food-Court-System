BEGIN;

CREATE SCHEMA foodcourt;
SET LOCAL search_path = foodcourt, pg_catalog;

CREATE TABLE courts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (btrim(name) <> ''),
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$')
);

CREATE TABLE qr_codes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    court_id uuid NOT NULL REFERENCES courts,
    location_label text,
    active boolean NOT NULL DEFAULT true,
    UNIQUE (id, court_id)
);

-- The login service owns credentials; this maps a verified identity to stalls.
CREATE TABLE owners (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_subject text NOT NULL UNIQUE CHECK (btrim(auth_subject) <> '')
);

CREATE TABLE stalls (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    court_id uuid NOT NULL REFERENCES courts,
    owner_id uuid NOT NULL REFERENCES owners,
    name text NOT NULL CHECK (btrim(name) <> ''),
    accepting_orders boolean NOT NULL DEFAULT false,
    UNIQUE (id, court_id)
);
CREATE INDEX stalls_owner ON stalls (owner_id);
CREATE INDEX stalls_court ON stalls (court_id);

-- Store provider references only, never bank credentials or card data.
CREATE TABLE payment_accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    stall_id uuid NOT NULL REFERENCES stalls,
    provider text NOT NULL CHECK (btrim(provider) <> ''),
    merchant_ref text NOT NULL CHECK (btrim(merchant_ref) <> ''),
    active boolean NOT NULL DEFAULT false,
    UNIQUE (provider, merchant_ref),
    UNIQUE (id, stall_id)
);
CREATE UNIQUE INDEX one_active_account ON payment_accounts (stall_id) WHERE active;

CREATE TABLE menu_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    stall_id uuid NOT NULL REFERENCES stalls,
    category text,
    name text NOT NULL CHECK (btrim(name) <> ''),
    description text,
    price_minor bigint NOT NULL CHECK (price_minor >= 0),
    available boolean NOT NULL DEFAULT true,
    UNIQUE (id, stall_id)
);
CREATE INDEX menu_by_stall ON menu_items (stall_id);

-- Create after the QR form is submitted. Phone is not a login or unique ID.
CREATE TABLE visits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    court_id uuid NOT NULL,
    qr_id uuid NOT NULL,
    customer_name text NOT NULL CHECK (btrim(customer_name) <> ''),
    phone text NOT NULL CHECK (phone ~ '^[+][1-9][0-9]{6,14}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (qr_id, court_id) REFERENCES qr_codes (id, court_id),
    UNIQUE (id, court_id)
);

CREATE TABLE checkouts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    visit_id uuid NOT NULL,
    court_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (visit_id, court_id) REFERENCES visits (id, court_id),
    UNIQUE (id, court_id)
);

CREATE TABLE stall_orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    checkout_id uuid NOT NULL,
    court_id uuid NOT NULL,
    stall_id uuid NOT NULL,
    account_id uuid NOT NULL,
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','preparing','ready','collected','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now(),
    ready_at timestamptz,
    FOREIGN KEY (checkout_id, court_id) REFERENCES checkouts (id, court_id),
    FOREIGN KEY (stall_id, court_id) REFERENCES stalls (id, court_id),
    FOREIGN KEY (account_id, stall_id) REFERENCES payment_accounts (id, stall_id),
    UNIQUE (checkout_id, stall_id),
    UNIQUE (id, stall_id),
    UNIQUE (id, account_id)
);
CREATE INDEX kitchen_queue ON stall_orders (stall_id, status, created_at);

CREATE TABLE order_items (
    order_id uuid NOT NULL,
    stall_id uuid NOT NULL,
    menu_item_id uuid NOT NULL,
    item_name text NOT NULL CHECK (btrim(item_name) <> ''),
    unit_price_minor bigint NOT NULL CHECK (unit_price_minor >= 0),
    quantity integer NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (order_id, menu_item_id),
    FOREIGN KEY (order_id, stall_id) REFERENCES stall_orders (id, stall_id),
    FOREIGN KEY (menu_item_id, stall_id) REFERENCES menu_items (id, stall_id)
);

CREATE VIEW order_totals AS
SELECT order_id, sum(unit_price_minor::numeric * quantity) AS total_minor
FROM order_items GROUP BY order_id;

CREATE TABLE payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL,
    account_id uuid NOT NULL,
    provider_payment_ref text,
    amount_minor bigint NOT NULL CHECK (amount_minor > 0),
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','paid','failed','refunded')),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (order_id, account_id) REFERENCES stall_orders (id, account_id),
    UNIQUE (account_id, provider_payment_ref),
    CHECK (status NOT IN ('paid','refunded') OR provider_payment_ref IS NOT NULL)
);
CREATE UNIQUE INDEX one_live_payment ON payments (order_id) WHERE status IN ('pending','paid');

-- One durable event per stall order. The worker resolves the phone via checkout -> visit.
CREATE TABLE ready_notifications (
    order_id uuid PRIMARY KEY REFERENCES stall_orders,
    queued_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    sent_at timestamptz,
    provider_message_ref text
);
CREATE INDEX pending_notifications ON ready_notifications (queued_at) WHERE sent_at IS NULL;

-- Called only by the backend with the authenticated owner's subject.
CREATE FUNCTION mark_ready(target_order uuid, subject text) RETURNS boolean
LANGUAGE sql SET search_path = pg_catalog, foodcourt AS $$
    WITH changed AS (
        UPDATE stall_orders o SET status = 'ready', ready_at = now()
        FROM stalls s JOIN owners a ON a.id = s.owner_id
        WHERE o.id = target_order AND o.stall_id = s.id AND a.auth_subject = subject
          AND o.status = 'preparing'
          AND EXISTS (SELECT 1 FROM payments p JOIN order_totals t USING (order_id)
                      WHERE p.order_id = o.id AND p.status = 'paid'
                        AND p.amount_minor = t.total_minor)
        RETURNING o.id
    ), queued AS (
        INSERT INTO ready_notifications (order_id) SELECT id FROM changed RETURNING order_id
    )
    SELECT EXISTS (SELECT FROM queued);
$$;
COMMIT;
