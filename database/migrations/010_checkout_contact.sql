BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog, pg_temp;

-- A QR starts an anonymous cart. Never generate placeholder contact details.
ALTER TABLE visits ALTER COLUMN customer_name DROP NOT NULL,
    ALTER COLUMN phone DROP NOT NULL,
    ADD CONSTRAINT contact_pair CHECK ((customer_name IS NULL) = (phone IS NULL));

-- Keep each checkout's delivery destination independent of later orders.
ALTER TABLE checkouts ADD COLUMN pickup_name text, ADD COLUMN pickup_phone text;
UPDATE checkouts c SET pickup_name=v.customer_name,pickup_phone=v.phone
FROM visits v WHERE v.id=c.visit_id;
ALTER TABLE checkouts ALTER COLUMN pickup_name SET NOT NULL,
    ALTER COLUMN pickup_phone SET NOT NULL;

CREATE FUNCTION capture_contact() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    SELECT customer_name,phone INTO NEW.pickup_name,NEW.pickup_phone
    FROM visits WHERE id=NEW.visit_id;
    IF NEW.pickup_phone IS NULL THEN
        RAISE EXCEPTION 'Pickup contact required' USING ERRCODE='FC001';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER checkout_contact BEFORE INSERT ON checkouts
FOR EACH ROW EXECUTE FUNCTION capture_contact();
CREATE TRIGGER fixed_contact BEFORE UPDATE OF pickup_name,pickup_phone ON checkouts
FOR EACH ROW EXECUTE FUNCTION reject_change();

CREATE FUNCTION ordering.checkout_contact(token uuid, submission uuid, guest_name text, mobile text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE existing uuid;
BEGIN
    PERFORM ordering.lock_visit(token);
    SELECT id INTO existing FROM checkouts WHERE visit_id=token AND request_key=submission;
    IF FOUND THEN RETURN existing; END IF;
    UPDATE visits SET customer_name=guest_name,phone=mobile WHERE id=token;
    RETURN ordering.submit(token,submission);
END $$;
REVOKE EXECUTE ON FUNCTION ordering.checkout_contact(uuid,uuid,text,text) FROM PUBLIC;

CREATE OR REPLACE VIEW pickup_jobs AS
SELECT n.order_id AS pickup_reference,n.stall_name,c.pickup_phone AS phone,n.queued_at,
       n.attempts,n.sent_at,n.provider_message_ref,
       CASE WHEN n.sent_at IS NOT NULL THEN 'sent'
            WHEN o.status <> 'ready' THEN 'cancelled'
            WHEN n.lease_id IS NOT NULL AND n.next_attempt_at>now() THEN 'sending'
            WHEN n.attempts>=5 THEN 'failed'
            WHEN n.attempts>0 THEN 'retry' ELSE 'queued' END AS delivery_state,
       n.next_attempt_at,n.read_at
FROM ready_notifications n JOIN stall_orders o ON o.id=n.order_id
JOIN checkouts c ON c.id=o.checkout_id;

CREATE OR REPLACE FUNCTION ordering.claim_pickup()
RETURNS TABLE(pickup_reference uuid, stall_name text, phone text, lease_id uuid, attempts integer)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    WITH candidate AS (
        SELECT n.order_id,c.pickup_phone FROM ready_notifications n
        JOIN stall_orders o ON o.id=n.order_id JOIN checkouts c ON c.id=o.checkout_id
        WHERE n.sent_at IS NULL AND n.attempts<5 AND n.next_attempt_at<=now() AND o.status='ready'
        ORDER BY n.next_attempt_at,n.queued_at,n.order_id
        LIMIT 1 FOR UPDATE OF n SKIP LOCKED
    )
    UPDATE ready_notifications n
    SET attempts=n.attempts+1,lease_id=gen_random_uuid(),next_attempt_at=now()+interval '1 minute'
    FROM candidate c WHERE n.order_id=c.order_id
    RETURNING n.order_id,n.stall_name,c.pickup_phone,n.lease_id,n.attempts
$$;
COMMIT;
