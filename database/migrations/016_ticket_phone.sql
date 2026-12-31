BEGIN;
-- Keep the number tied to the purchase, not the latest contact on the visit.
CREATE FUNCTION ordering.ticket_phone(ticket uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
    SELECT c.pickup_phone
    FROM stall_orders o JOIN checkouts c ON c.id=o.checkout_id
    WHERE o.id=ticket AND o.status IN ('pending','preparing','ready')
      AND o.stall_id IN (SELECT ordering.my_stalls())
$$;
REVOKE EXECUTE ON FUNCTION ordering.ticket_phone(uuid) FROM PUBLIC;
COMMIT;
