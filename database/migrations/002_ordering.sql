BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog, pg_temp;

ALTER TABLE courts ALTER COLUMN currency SET DEFAULT 'INR';
ALTER TABLE visits ADD COLUMN expires_at timestamptz;
UPDATE visits SET expires_at = created_at + interval '6 hours';
ALTER TABLE visits ALTER COLUMN expires_at SET NOT NULL,
    ALTER COLUMN expires_at SET DEFAULT now() + interval '6 hours';
ALTER TABLE checkouts ADD COLUMN request_key uuid,
    ADD UNIQUE (visit_id, request_key);

-- Keep the original category text for existing readers and writers.
CREATE TABLE menu_categories (
    stall_id uuid NOT NULL REFERENCES stalls,
    name text NOT NULL,
    PRIMARY KEY (stall_id, name)
);
INSERT INTO menu_categories SELECT DISTINCT stall_id, category FROM menu_items WHERE category IS NOT NULL;
ALTER TABLE menu_items ADD FOREIGN KEY (stall_id, category)
    REFERENCES menu_categories ON UPDATE CASCADE;

CREATE FUNCTION register_category() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    IF NEW.category IS NOT NULL THEN
        INSERT INTO menu_categories VALUES (NEW.stall_id, NEW.category) ON CONFLICT DO NOTHING;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER register_category BEFORE INSERT OR UPDATE OF category, stall_id ON menu_items
FOR EACH ROW EXECUTE FUNCTION register_category();

CREATE TABLE cart_lines (
    visit_id uuid NOT NULL,
    court_id uuid NOT NULL,
    stall_id uuid NOT NULL,
    item_id uuid NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    quoted_minor bigint NOT NULL CHECK (quoted_minor >= 0),
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    PRIMARY KEY (visit_id, item_id),
    FOREIGN KEY (visit_id, court_id) REFERENCES visits (id, court_id),
    FOREIGN KEY (stall_id, court_id) REFERENCES stalls (id, court_id),
    FOREIGN KEY (item_id, stall_id) REFERENCES menu_items (id, stall_id)
);

-- The order is the authoritative currency and merchant snapshot for every attempt.
ALTER TABLE payments ADD COLUMN verified_at timestamptz,
    ADD COLUMN retry_of uuid UNIQUE REFERENCES payments;
ALTER TABLE ready_notifications ADD COLUMN stall_name text;
UPDATE ready_notifications n SET stall_name = s.name
FROM stall_orders o JOIN stalls s ON s.id = o.stall_id WHERE n.order_id = o.id;
ALTER TABLE ready_notifications ALTER COLUMN stall_name SET NOT NULL;

CREATE FUNCTION snapshot_stall() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    SELECT s.name INTO NEW.stall_name FROM stall_orders o JOIN stalls s ON s.id=o.stall_id
    WHERE o.id=NEW.order_id AND o.status='ready';
    RETURN NEW;
END $$;
CREATE TRIGGER snapshot_stall BEFORE INSERT ON ready_notifications
FOR EACH ROW EXECUTE FUNCTION snapshot_stall();

CREATE VIEW pickup_jobs AS
SELECT n.order_id AS pickup_reference, n.stall_name, v.phone, n.queued_at,
       n.attempts, n.sent_at, n.provider_message_ref,
       CASE WHEN n.sent_at IS NOT NULL THEN 'sent'
            WHEN n.attempts > 0 THEN 'retry' ELSE 'queued' END AS delivery_state
FROM ready_notifications n JOIN stall_orders o ON o.id=n.order_id
JOIN checkouts c ON c.id=o.checkout_id JOIN visits v ON v.id=c.visit_id;

CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Immutable purchase data: %', TG_TABLE_NAME USING ERRCODE='23514';
END $$;
CREATE TRIGGER fixed_receipt BEFORE UPDATE OR DELETE ON order_items
FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER fixed_merchant BEFORE UPDATE OF provider, merchant_ref, stall_id ON payment_accounts
FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER fixed_order AFTER UPDATE OF account_id, currency, stall_id, checkout_id, court_id ON stall_orders
FOR EACH ROW EXECUTE FUNCTION reject_change();
CREATE TRIGGER fixed_attempt BEFORE UPDATE OF amount_minor, account_id, order_id, retry_of OR DELETE ON payments
FOR EACH ROW EXECUTE FUNCTION reject_change();

CREATE FUNCTION guard_line() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    IF EXISTS (SELECT FROM payments WHERE order_id=NEW.order_id) THEN
        RAISE EXCEPTION 'Receipt already finalized' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER seal_lines AFTER INSERT ON order_items FOR EACH ROW EXECUTE FUNCTION guard_line();

-- Private API. Only the trusted backend is granted selected entry points.
CREATE SCHEMA ordering;
REVOKE ALL ON SCHEMA ordering FROM PUBLIC;

CREATE FUNCTION ordering.begin_visit(qr uuid, guest_name text, mobile text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE token uuid;
BEGIN
    INSERT INTO visits (court_id,qr_id,customer_name,phone)
    SELECT court_id,id,btrim(guest_name),mobile FROM qr_codes WHERE id=qr AND active
    RETURNING id INTO STRICT token;
    RETURN token;
END $$;

-- All cart writes and submissions for a visit serialize on this row.
CREATE FUNCTION ordering.lock_visit(token uuid) RETURNS uuid LANGUAGE plpgsql
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE court uuid;
BEGIN
    SELECT court_id INTO court FROM visits WHERE id=token AND expires_at>clock_timestamp() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid or expired visit' USING ERRCODE='42501'; END IF;
    RETURN court;
END $$;

CREATE FUNCTION ordering.menu(token uuid)
RETURNS TABLE(stall_id uuid, stall_name text, item_id uuid, category text, item_name text,
              description text, price_minor bigint, currency text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,m.id,m.category,m.name,m.description,m.price_minor,c.currency
    FROM visits v JOIN courts c ON c.id=v.court_id JOIN stalls s ON s.court_id=c.id
    JOIN menu_items m ON m.stall_id=s.id
    WHERE v.id=token AND v.expires_at>clock_timestamp() AND s.accepting_orders AND m.available
$$;

CREATE FUNCTION ordering.cart(token uuid)
RETURNS TABLE(item_id uuid, quantity integer, quoted_minor bigint, currency text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT l.item_id,l.quantity,l.quoted_minor,l.currency FROM cart_lines l JOIN visits v ON v.id=l.visit_id
    WHERE v.id=token AND v.expires_at>clock_timestamp()
$$;

CREATE FUNCTION ordering.set_line(token uuid, item uuid, units integer, confirmed_minor bigint, confirmed_currency text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE court uuid := ordering.lock_visit(token);
BEGIN
    IF units=0 THEN
        DELETE FROM cart_lines WHERE visit_id=token AND item_id=item;
        RETURN;
    END IF;
    INSERT INTO cart_lines
    SELECT token,court,stall_id,item,units,price_minor,currency FROM ordering.menu(token)
    WHERE item_id=item AND price_minor=confirmed_minor AND currency=confirmed_currency
    ON CONFLICT (visit_id,item_id) DO UPDATE SET quantity=excluded.quantity,
        quoted_minor=excluded.quoted_minor,currency=excluded.currency;
    IF NOT FOUND THEN RAISE EXCEPTION 'Review item availability and price' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION ordering.submit(token uuid, submission uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE
    court uuid := ordering.lock_visit(token);
    receipt uuid;
    line record;
    ticket uuid;
BEGIN
    IF submission IS NULL THEN RAISE EXCEPTION 'Submission key required'; END IF;
    SELECT id INTO receipt FROM checkouts WHERE visit_id=token AND request_key=submission;
    IF FOUND THEN RETURN receipt; END IF;
    INSERT INTO checkouts (visit_id,court_id,request_key) VALUES (token,court,submission) RETURNING id INTO receipt;
    FOR line IN
        SELECT l.*,m.name,m.price_minor,m.available,s.accepting_orders,c.currency AS current_currency
        FROM cart_lines l JOIN menu_items m ON m.id=l.item_id JOIN stalls s ON s.id=l.stall_id
        JOIN courts c ON c.id=l.court_id WHERE l.visit_id=token
        ORDER BY l.stall_id,l.item_id FOR SHARE OF m,s,c
    LOOP
        IF NOT line.available OR NOT line.accepting_orders OR line.price_minor<>line.quoted_minor
           OR line.currency<>line.current_currency THEN
            RAISE EXCEPTION 'Review item availability and price' USING ERRCODE='22023';
        END IF;
        SELECT id INTO ticket FROM stall_orders WHERE checkout_id=receipt AND stall_id=line.stall_id;
        IF NOT FOUND THEN
            INSERT INTO stall_orders (checkout_id,court_id,stall_id,account_id,currency)
            SELECT receipt,court,line.stall_id,id,line.currency FROM payment_accounts
            WHERE stall_id=line.stall_id AND active FOR SHARE
            RETURNING id INTO STRICT ticket;
        END IF;
        INSERT INTO order_items VALUES (ticket,line.stall_id,line.item_id,line.name,line.price_minor,line.quantity);
    END LOOP;
    IF NOT FOUND THEN RAISE EXCEPTION 'Empty cart' USING ERRCODE='22023'; END IF;
    INSERT INTO payments (order_id,account_id,amount_minor)
    SELECT o.id,o.account_id,t.total_minor FROM stall_orders o JOIN order_totals t ON t.order_id=o.id
    WHERE o.checkout_id=receipt;
    DELETE FROM cart_lines WHERE visit_id=token;
    RETURN receipt;
END $$;

-- For new checkouts only. Original tickets have no request key and retain 001 semantics.
CREATE FUNCTION guard_attempt() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE state text;
BEGIN
    SELECT o.status INTO state FROM stall_orders o JOIN checkouts c ON c.id=o.checkout_id
    WHERE o.id=NEW.order_id AND c.request_key IS NOT NULL FOR UPDATE OF o;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF state <> 'pending' OR NOT EXISTS (
        SELECT FROM order_totals WHERE order_id=NEW.order_id AND total_minor=NEW.amount_minor
    ) THEN RAISE EXCEPTION 'Invalid order or payment amount' USING ERRCODE='23514'; END IF;
    IF TG_OP='INSERT' THEN
        IF NEW.status<>'pending' OR NEW.verified_at IS NOT NULL OR
            (NEW.retry_of IS NULL AND EXISTS (SELECT FROM payments WHERE order_id=NEW.order_id)) OR
            (NEW.retry_of IS NOT NULL AND NOT EXISTS (
                SELECT FROM payments WHERE id=NEW.retry_of AND order_id=NEW.order_id
                  AND status='failed' AND verified_at IS NOT NULL
            )) OR EXISTS (
            SELECT FROM payments WHERE order_id=NEW.order_id AND (status<>'failed' OR verified_at IS NULL)
        ) THEN RAISE EXCEPTION 'Attempt not allowed' USING ERRCODE='23514'; END IF;
    ELSIF OLD.status<>'pending' OR NEW.status NOT IN ('paid','failed') OR NEW.verified_at IS NULL
          OR nullif(btrim(NEW.provider_payment_ref),'') IS NULL THEN
        RAISE EXCEPTION 'Invalid payment result' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER validate_payment BEFORE INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION guard_attempt();

CREATE FUNCTION guard_progress() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM checkouts WHERE id=NEW.checkout_id AND request_key IS NOT NULL)
        THEN RETURN NEW; END IF;
    IF TG_OP='INSERT' AND NEW.status='pending' THEN RETURN NEW; END IF;
    IF TG_OP='UPDATE' AND OLD.status='pending' AND NEW.status='cancelled' THEN RETURN NEW; END IF;
    IF TG_OP='INSERT' OR (OLD.status,NEW.status) NOT IN
        (('pending','preparing'),('preparing','ready'),('ready','collected'))
        OR NOT EXISTS (SELECT FROM payments WHERE order_id=NEW.id AND status='paid' AND verified_at IS NOT NULL)
        THEN RAISE EXCEPTION 'Invalid order transition' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER validate_progress BEFORE INSERT OR UPDATE OF status ON stall_orders
FOR EACH ROW EXECUTE FUNCTION guard_progress();

-- Use the attempt UUID as the gateway idempotency key after checkout commits.
CREATE FUNCTION ordering.payment_target(attempt uuid)
RETURNS TABLE(provider text,merchant_ref text,amount_minor bigint,currency text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT a.provider,a.merchant_ref,p.amount_minor,o.currency
    FROM payments p JOIN stall_orders o ON o.id=p.order_id
    JOIN payment_accounts a ON a.id=p.account_id JOIN checkouts c ON c.id=o.checkout_id
    WHERE p.id=attempt AND p.status='pending' AND o.status='pending' AND c.request_key IS NOT NULL
$$;

-- Only the trusted callback service may call this, after verification outside PostgreSQL.
CREATE FUNCTION ordering.record_result(attempt uuid, gateway text, merchant text, amount bigint,
    iso text, provider_ref text, result text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    UPDATE payments p SET status=result,verified_at=clock_timestamp(),provider_payment_ref=provider_ref
    FROM stall_orders o JOIN payment_accounts a ON a.id=o.account_id
    JOIN checkouts c ON c.id=o.checkout_id
    WHERE p.id=attempt AND p.order_id=o.id AND c.request_key IS NOT NULL
      AND p.status='pending' AND o.status='pending' AND p.amount_minor=amount AND o.currency=iso
      AND a.provider=gateway AND a.merchant_ref=merchant AND result IN ('paid','failed')
      AND nullif(btrim(provider_ref),'') IS NOT NULL;
    RETURN FOUND;
END $$;

CREATE FUNCTION ordering.retry(token uuid, failed_attempt uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE next_id uuid;
BEGIN
    PERFORM ordering.lock_visit(token);
    INSERT INTO payments (order_id,account_id,amount_minor,retry_of)
    SELECT p.order_id,p.account_id,p.amount_minor,p.id FROM payments p
    JOIN stall_orders o ON o.id=p.order_id JOIN checkouts c ON c.id=o.checkout_id
    WHERE p.id=failed_attempt AND c.visit_id=token AND o.status='pending'
      AND p.status='failed' AND p.verified_at IS NOT NULL
      AND NOT EXISTS (SELECT FROM payments x WHERE x.order_id=o.id AND x.status<>'failed')
    ON CONFLICT DO NOTHING RETURNING id INTO next_id;
    RETURN next_id;
END $$;

CREATE VIEW ticket_summary AS
SELECT o.id AS order_id,o.checkout_id,o.stall_id,o.currency,t.total_minor,
       CASE WHEN o.status='pending' AND p.status='paid' THEN 'paid' ELSE o.status END AS stage,
       o.ready_at, p.id AS attempt_id,p.status AS payment_status,
       (SELECT jsonb_agg(jsonb_build_object('name',i.item_name,'quantity',i.quantity,
                    'unit_price_minor',i.unit_price_minor) ORDER BY i.menu_item_id)
        FROM order_items i WHERE i.order_id=o.id) AS items
FROM stall_orders o JOIN order_totals t ON t.order_id=o.id
LEFT JOIN LATERAL (
    SELECT id,status FROM payments WHERE order_id=o.id
    ORDER BY (status IN ('paid','pending')) DESC, verified_at DESC NULLS LAST,created_at DESC,id LIMIT 1
) p ON true;

CREATE FUNCTION ordering.history(token uuid) RETURNS SETOF foodcourt.ticket_summary
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT t.* FROM ticket_summary t JOIN checkouts c ON c.id=t.checkout_id
    JOIN visits v ON v.id=c.visit_id WHERE v.id=token AND v.expires_at>clock_timestamp()
$$;

-- This setting is a trusted server assertion, not a client authentication mechanism.
CREATE FUNCTION ordering.my_stalls() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id FROM stalls s JOIN owners a ON a.id=s.owner_id
    WHERE a.auth_subject=nullif(current_setting('foodcourt.subject',true),'')
$$;

CREATE FUNCTION ordering.owner_orders()
RETURNS TABLE(order_id uuid,stall_id uuid,currency text,total_minor numeric,stage text,
              ready_at timestamptz,items jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT t.order_id,t.stall_id,t.currency,t.total_minor,t.stage,t.ready_at,t.items
    FROM ticket_summary t WHERE t.stall_id IN (SELECT ordering.my_stalls())
$$;

CREATE FUNCTION ordering.owner_menu() RETURNS SETOF foodcourt.menu_items
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT * FROM menu_items WHERE stall_id IN (SELECT ordering.my_stalls())
$$;
CREATE FUNCTION ordering.categories() RETURNS SETOF foodcourt.menu_categories
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT * FROM menu_categories WHERE stall_id IN (SELECT ordering.my_stalls())
$$;
CREATE FUNCTION ordering.save_category(stall uuid, previous text, label text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    IF NOT EXISTS (SELECT FROM ordering.my_stalls() id WHERE id=stall) THEN RETURN false; END IF;
    IF nullif(btrim(label),'') IS NULL THEN RAISE EXCEPTION 'Category required'; END IF;
    IF previous IS NULL THEN
        INSERT INTO menu_categories VALUES (stall,label) ON CONFLICT DO NOTHING;
    ELSE
        UPDATE menu_categories SET name=label WHERE stall_id=stall AND name=previous;
    END IF;
    RETURN FOUND;
END $$;

CREATE FUNCTION ordering.save_item(stall uuid, item uuid, label text, section text,
    details text, price bigint, enabled boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE saved uuid;
BEGIN
    IF NOT EXISTS (SELECT FROM ordering.my_stalls() id WHERE id=stall) THEN RETURN NULL; END IF;
    IF item IS NULL THEN
        INSERT INTO menu_items (stall_id,name,category,description,price_minor,available)
        VALUES (stall,label,section,details,price,enabled) RETURNING id INTO saved;
    ELSE
        UPDATE menu_items SET name=label,category=section,description=details,price_minor=price,available=enabled
        WHERE id=item AND stall_id=stall RETURNING id INTO saved;
    END IF;
    RETURN saved;
END $$;

CREATE FUNCTION ordering.advance(ticket uuid, next_stage text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    IF next_stage='ready' THEN
        RETURN mark_ready(ticket,current_setting('foodcourt.subject',true));
    END IF;
    UPDATE stall_orders o SET status=next_stage
    WHERE o.id=ticket AND o.stall_id IN (SELECT ordering.my_stalls())
      AND (o.status,next_stage) IN (('pending','preparing'),('ready','collected'))
      AND EXISTS (SELECT FROM payments p JOIN order_totals t USING (order_id)
                  WHERE p.order_id=o.id AND p.status='paid' AND p.amount_minor=t.total_minor);
    RETURN FOUND;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ordering FROM PUBLIC;
COMMIT;
