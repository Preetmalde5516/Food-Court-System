BEGIN;
-- A scan can show the storefronts before a visit exists, but not customer data.
CREATE FUNCTION ordering.qr_stalls(qr uuid)
RETURNS TABLE(stall_id uuid, stall_name text, item_count integer)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,count(*)::integer
    FROM qr_codes q JOIN stalls s ON s.court_id=q.court_id
    JOIN menu_items m ON m.stall_id=s.id
    WHERE q.id=qr AND q.active AND s.accepting_orders AND m.available
    GROUP BY s.id,s.name ORDER BY s.name,s.id
$$;
REVOKE EXECUTE ON FUNCTION ordering.qr_stalls(uuid) FROM PUBLIC;
COMMIT;
