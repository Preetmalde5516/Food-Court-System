BEGIN;

-- Serialize the HTTP request (including the response snapshot) with submit/set_line.
CREATE FUNCTION ordering.cart_currency(token uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE court uuid := ordering.lock_visit(token);
BEGIN
    RETURN (SELECT currency FROM courts WHERE id=court);
END $$;

-- Keep unavailable lines visible so a customer can remove them.
CREATE FUNCTION ordering.cart_details(token uuid)
RETURNS TABLE(stall_id uuid, stall_name text, item_id uuid, item_name text,
    quantity integer, quoted_minor bigint, currency text, current_minor bigint, available boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,m.id,m.name,l.quantity,l.quoted_minor,l.currency,m.price_minor,
           s.accepting_orders AND m.available
    FROM cart_lines l JOIN visits v ON v.id=l.visit_id
    JOIN stalls s ON s.id=l.stall_id JOIN menu_items m ON m.id=l.item_id
    WHERE v.id=token AND v.expires_at>clock_timestamp()
    ORDER BY s.name,s.id,m.name,m.id
$$;

CREATE FUNCTION ordering.clear_cart(token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    PERFORM ordering.lock_visit(token);
    DELETE FROM cart_lines WHERE visit_id=token;
END $$;
REVOKE EXECUTE ON FUNCTION ordering.cart_currency(uuid), ordering.cart_details(uuid),
    ordering.clear_cart(uuid) FROM PUBLIC;
COMMIT;
