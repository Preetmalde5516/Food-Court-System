BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog, pg_temp;

-- The customer's choice is distinct from what the cashier actually received.
ALTER TABLE stall_orders ADD COLUMN pay_at_stall boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN counter_method text CHECK (counter_method IN ('cash','upi')),
    ADD COLUMN confirmed_by uuid REFERENCES owners,
    ADD CHECK ((counter_method IS NULL)=(confirmed_by IS NULL)),
    ADD CHECK (counter_method IS NULL OR (status='paid' AND verified_at IS NOT NULL));

CREATE FUNCTION ordering.checkout_methods(token uuid, submission uuid, guest_name text,
    mobile text, methods jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
DECLARE receipt uuid;
BEGIN
    PERFORM ordering.lock_visit(token);
    SELECT id INTO receipt FROM checkouts WHERE visit_id=token AND request_key=submission;
    IF FOUND THEN RETURN receipt; END IF;
    IF jsonb_typeof(methods) IS DISTINCT FROM 'object' OR EXISTS (
        SELECT FROM jsonb_each_text(methods) m
        WHERE m.value IS NULL OR m.value NOT IN ('cash','online') OR NOT EXISTS (
            SELECT FROM cart_lines l WHERE l.visit_id=token AND l.stall_id::text=m.key)
    ) OR EXISTS (
        SELECT FROM cart_lines l WHERE l.visit_id=token AND NOT (methods ? l.stall_id::text)
    ) THEN RAISE EXCEPTION 'Choose a payment method per stall' USING ERRCODE='FC400'; END IF;
    receipt := ordering.checkout_contact(token,submission,guest_name,mobile);
    UPDATE stall_orders SET pay_at_stall=true
    WHERE checkout_id=receipt AND methods->>stall_id::text='cash';
    RETURN receipt;
END $$;

-- Gateway creation and callbacks must never process a counter ticket.
CREATE OR REPLACE FUNCTION ordering.payment_target(attempt uuid)
RETURNS TABLE(provider text,merchant_ref text,amount_minor bigint,currency text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
    SELECT a.provider,a.merchant_ref,p.amount_minor,o.currency
    FROM payments p JOIN stall_orders o ON o.id=p.order_id
    JOIN payment_accounts a ON a.id=p.account_id JOIN checkouts c ON c.id=o.checkout_id
    WHERE p.id=attempt AND p.status='pending' AND o.status='pending'
      AND c.request_key IS NOT NULL AND NOT o.pay_at_stall
$$;

CREATE OR REPLACE FUNCTION ordering.record_result(attempt uuid, gateway text, merchant text, amount bigint,
    iso text, provider_ref text, result text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
BEGIN
    UPDATE payments p SET status=result,verified_at=clock_timestamp(),provider_payment_ref=provider_ref
    FROM stall_orders o JOIN payment_accounts a ON a.id=o.account_id
    JOIN checkouts c ON c.id=o.checkout_id
    WHERE p.id=attempt AND p.order_id=o.id AND c.request_key IS NOT NULL AND NOT o.pay_at_stall
      AND p.status='pending' AND o.status='pending' AND p.amount_minor=amount AND o.currency=iso
      AND a.provider=gateway AND a.merchant_ref=merchant AND result IN ('paid','failed')
      AND nullif(btrim(provider_ref),'') IS NOT NULL;
    RETURN FOUND;
END $$;

CREATE FUNCTION ordering.collect_counter(ticket uuid, method text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
DECLARE cashier uuid; counter boolean;
BEGIN
    SELECT s.owner_id,o.pay_at_stall INTO cashier,counter
    FROM stall_orders o JOIN stalls s ON s.id=o.stall_id JOIN owners a ON a.id=s.owner_id
    WHERE o.id=ticket AND a.auth_subject=current_setting('foodcourt.subject',true)
    FOR UPDATE OF o FOR SHARE OF s;
    IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE='FC404'; END IF;
    IF NOT counter OR method IS NULL OR method NOT IN ('cash','upi') THEN RETURN false; END IF;
    UPDATE payments p SET status='paid', verified_at=clock_timestamp(),
        provider_payment_ref='counter:'||p.id, counter_method=method, confirmed_by=cashier
    FROM stall_orders o WHERE p.order_id=ticket AND o.id=ticket AND o.status='pending' AND p.status='pending';
    -- Repeated identical confirmation succeeds without altering the receipt or time.
    RETURN EXISTS (SELECT FROM payments WHERE order_id=ticket AND status='paid' AND counter_method=method);
END $$;

CREATE FUNCTION ordering.order_method(ticket uuid, token uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
    SELECT CASE WHEN o.pay_at_stall THEN coalesce(p.counter_method,'cash') ELSE 'online' END
    FROM stall_orders o JOIN checkouts c ON c.id=o.checkout_id
    LEFT JOIN payments p ON p.order_id=o.id AND p.status='paid'
    WHERE o.id=ticket AND (
      (token IS NULL AND o.stall_id IN (SELECT ordering.my_stalls())) OR
      EXISTS (SELECT FROM visits v WHERE v.id=token AND v.id=c.visit_id AND v.expires_at>now()))
$$;
REVOKE EXECUTE ON FUNCTION ordering.checkout_methods(uuid,uuid,text,text,jsonb),
    ordering.collect_counter(uuid,text),ordering.order_method(uuid,uuid) FROM PUBLIC;
COMMIT;
