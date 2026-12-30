BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog, pg_temp;

ALTER TABLE stall_orders ADD COLUMN preparing_at timestamptz, ADD COLUMN collected_at timestamptz;

-- Do not invent timestamps for historical transitions.
CREATE FUNCTION stamp_order_stage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status='preparing' THEN NEW.preparing_at := clock_timestamp(); END IF;
    IF NEW.status='collected' THEN NEW.collected_at := clock_timestamp(); END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER stamp_order_stage BEFORE UPDATE OF status ON stall_orders
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION stamp_order_stage();

CREATE INDEX stall_order_history ON stall_orders(stall_id,created_at DESC,id);
CREATE INDEX payment_history ON payments(order_id,verified_at DESC);

-- Keep money exact inside JSON as well as in the top-level PostgreSQL numeric columns.
CREATE VIEW order_receipts AS
SELECT t.order_id,t.checkout_id,t.stall_id,s.name AS stall_name,t.currency,t.total_minor,
       t.stage,t.payment_status,t.attempt_id,o.created_at,o.preparing_at,o.ready_at,o.collected_at,
       (SELECT jsonb_agg(jsonb_set(line,'{unit_price_minor}',to_jsonb(line->>'unit_price_minor'))
                         ORDER BY pos)
        FROM jsonb_array_elements(t.items) WITH ORDINALITY AS lines(line,pos)) AS items
FROM ticket_summary t JOIN stall_orders o ON o.id=t.order_id JOIN stalls s ON s.id=t.stall_id;

CREATE FUNCTION ordering.visit_orders(token uuid, ticket uuid DEFAULT NULL, receipt uuid DEFAULT NULL)
RETURNS SETOF foodcourt.order_receipts
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT r.* FROM order_receipts r JOIN checkouts c ON c.id=r.checkout_id
    JOIN visits v ON v.id=c.visit_id
    WHERE v.id=token AND v.expires_at>clock_timestamp()
      AND (ticket IS NULL OR r.order_id=ticket) AND (receipt IS NULL OR c.id=receipt)
    ORDER BY r.created_at DESC,r.checkout_id,r.stall_id
$$;

-- Owners never receive a visit, checkout, customer contact or payment attempt identifier.
CREATE FUNCTION ordering.stall_tickets(ticket uuid, stall uuid, stages text[], page_size integer, page_offset integer)
RETURNS TABLE(order_id uuid,stall_id uuid,stall_name text,currency text,total_minor numeric,
              stage text,payment_status text,created_at timestamptz,preparing_at timestamptz,
              ready_at timestamptz,collected_at timestamptz,items jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT r.order_id,r.stall_id,r.stall_name,r.currency,r.total_minor,r.stage,r.payment_status,
           r.created_at,r.preparing_at,r.ready_at,r.collected_at,r.items
    FROM order_receipts r
    WHERE r.stall_id IN (SELECT ordering.my_stalls())
      AND (ticket IS NULL OR r.order_id=ticket) AND (stall IS NULL OR r.stall_id=stall)
      AND (stages IS NULL OR r.stage=ANY(stages))
    ORDER BY r.created_at DESC,r.order_id
    LIMIT page_size OFFSET page_offset
$$;

REVOKE EXECUTE ON FUNCTION ordering.visit_orders(uuid,uuid,uuid),
    ordering.stall_tickets(uuid,uuid,text[],integer,integer) FROM PUBLIC;
COMMIT;
