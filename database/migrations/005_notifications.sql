BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog, pg_temp;

ALTER TABLE ready_notifications
    ADD COLUMN read_at timestamptz,
    ADD COLUMN lease_id uuid,
    ADD COLUMN next_attempt_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX notification_schedule ON ready_notifications(next_attempt_at,queued_at)
    WHERE sent_at IS NULL AND attempts < 5;

CREATE OR REPLACE VIEW pickup_jobs AS
SELECT n.order_id AS pickup_reference, n.stall_name, v.phone, n.queued_at,
       n.attempts, n.sent_at, n.provider_message_ref,
       CASE WHEN n.sent_at IS NOT NULL THEN 'sent'
            WHEN o.status <> 'ready' THEN 'cancelled'
            WHEN n.lease_id IS NOT NULL AND n.next_attempt_at>now() THEN 'sending'
            WHEN n.attempts>=5 THEN 'failed'
            WHEN n.attempts>0 THEN 'retry' ELSE 'queued' END AS delivery_state,
       n.next_attempt_at,n.read_at
FROM ready_notifications n JOIN stall_orders o ON o.id=n.order_id
JOIN checkouts c ON c.id=o.checkout_id JOIN visits v ON v.id=c.visit_id;

CREATE FUNCTION ordering.inbox(token uuid)
RETURNS TABLE(pickup_reference uuid, stall_name text, ready_at timestamptz, read_at timestamptz, stage text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT n.order_id,n.stall_name,o.ready_at,n.read_at,o.status
    FROM visits v JOIN checkouts c ON c.visit_id=v.id
    JOIN stall_orders o ON o.checkout_id=c.id JOIN ready_notifications n ON n.order_id=o.id
    WHERE v.id=token AND v.expires_at>clock_timestamp()
    ORDER BY o.ready_at DESC,n.order_id
$$;

CREATE FUNCTION ordering.read_notification(token uuid, ticket uuid) RETURNS timestamptz
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    UPDATE ready_notifications n SET read_at=coalesce(n.read_at,clock_timestamp())
    FROM stall_orders o JOIN checkouts c ON c.id=o.checkout_id JOIN visits v ON v.id=c.visit_id
    WHERE n.order_id=ticket AND o.id=ticket AND v.id=token AND v.expires_at>clock_timestamp()
    RETURNING n.read_at
$$;

-- Claim and commit before contacting any provider. The lease also serves as a fencing token.
CREATE FUNCTION ordering.claim_pickup()
RETURNS TABLE(pickup_reference uuid, stall_name text, phone text, lease_id uuid, attempts integer)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    WITH candidate AS (
        SELECT n.order_id,v.phone FROM ready_notifications n
        JOIN stall_orders o ON o.id=n.order_id JOIN checkouts c ON c.id=o.checkout_id
        JOIN visits v ON v.id=c.visit_id
        WHERE n.sent_at IS NULL AND n.attempts<5 AND n.next_attempt_at<=now() AND o.status='ready'
        ORDER BY n.next_attempt_at,n.queued_at,n.order_id
        LIMIT 1 FOR UPDATE OF n SKIP LOCKED
    )
    UPDATE ready_notifications n
    SET attempts=n.attempts+1,lease_id=gen_random_uuid(),next_attempt_at=now()+interval '1 minute'
    FROM candidate c WHERE n.order_id=c.order_id
    RETURNING n.order_id,n.stall_name,c.phone,n.lease_id,n.attempts
$$;

-- NULL means the provider did not confirm acceptance. Never store raw error text.
CREATE FUNCTION ordering.finish_pickup(ticket uuid, lease uuid, provider_ref text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    UPDATE ready_notifications n
    SET lease_id=NULL,provider_message_ref=provider_ref,
        sent_at=CASE WHEN provider_ref IS NOT NULL THEN clock_timestamp() END,
        next_attempt_at=now()+interval '30 seconds' * power(2,n.attempts-1)
    WHERE n.order_id=ticket AND n.lease_id=lease AND n.sent_at IS NULL
      AND (provider_ref IS NULL OR btrim(provider_ref)<>'');
    RETURN FOUND;
END $$;

REVOKE EXECUTE ON FUNCTION ordering.inbox(uuid), ordering.read_notification(uuid,uuid),
    ordering.claim_pickup(), ordering.finish_pickup(uuid,uuid,text) FROM PUBLIC;
COMMIT;
