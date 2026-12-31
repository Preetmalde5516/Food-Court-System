BEGIN;
-- Resolve one ready ticket on demand. Never grant table access or return a visit history.
CREATE FUNCTION ordering.pickup_contact(ticket uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
    SELECT c.pickup_phone
    FROM stall_orders o JOIN checkouts c ON c.id=o.checkout_id
    WHERE o.id=ticket AND o.status='ready'
      AND o.stall_id IN (SELECT ordering.my_stalls())
$$;
REVOKE EXECUTE ON FUNCTION ordering.pickup_contact(uuid) FROM PUBLIC;
COMMIT;
