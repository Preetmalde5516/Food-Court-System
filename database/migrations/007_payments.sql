BEGIN;
CREATE FUNCTION ordering.visit_payments(token uuid, attempt uuid DEFAULT NULL)
RETURNS TABLE(attempt_id uuid, order_id uuid, checkout_id uuid, stall_id uuid, stall_name text,
    amount_minor bigint, currency text, status text, created_at timestamptz, verified_at timestamptz,
    retry_of uuid, can_retry boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT p.id,o.id,c.id,s.id,s.name,p.amount_minor,o.currency,p.status,p.created_at,p.verified_at,
           p.retry_of,p.status='failed' AND p.verified_at IS NOT NULL AND o.status='pending'
           AND NOT EXISTS (SELECT FROM payments x WHERE x.retry_of=p.id)
    FROM visits v JOIN checkouts c ON c.visit_id=v.id JOIN stall_orders o ON o.checkout_id=c.id
    JOIN stalls s ON s.id=o.stall_id JOIN payments p ON p.order_id=o.id
    WHERE v.id=token AND v.expires_at>clock_timestamp() AND (attempt IS NULL OR p.id=attempt)
    ORDER BY p.created_at DESC,p.id
$$;

-- Distinguish identical callbacks (including after pickup) from conflicting results.
CREATE FUNCTION ordering.confirm_payment(attempt uuid, gateway text, merchant text, amount bigint,
    iso text, provider_ref text, result text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    IF ordering.record_result(attempt,gateway,merchant,amount,iso,provider_ref,result) THEN
        RETURN 'recorded';
    END IF;
    IF EXISTS (SELECT FROM payments p JOIN payment_accounts a ON a.id=p.account_id
        JOIN stall_orders o ON o.id=p.order_id
        WHERE p.id=attempt AND p.verified_at IS NOT NULL AND p.status=result
          AND p.provider_payment_ref=provider_ref AND p.amount_minor=amount AND o.currency=iso
          AND a.provider=gateway AND a.merchant_ref=merchant) THEN
        RETURN 'duplicate';
    END IF;
    RETURN 'conflict';
END $$;
REVOKE EXECUTE ON FUNCTION ordering.visit_payments(uuid,uuid),
    ordering.confirm_payment(uuid,text,text,bigint,text,text,text) FROM PUBLIC;
COMMIT;
