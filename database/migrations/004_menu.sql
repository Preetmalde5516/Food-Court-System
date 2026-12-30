BEGIN;
CREATE FUNCTION ordering.menu_stalls()
RETURNS TABLE(stall_id uuid, stall_name text, currency text, accepting_orders boolean)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,c.currency,s.accepting_orders
    FROM stalls s JOIN courts c ON c.id=s.court_id
    WHERE s.id IN (SELECT ordering.my_stalls())
    ORDER BY s.name,s.id
$$;

-- The existing foreign key prevents deletion while any item still uses the label.
CREATE FUNCTION ordering.remove_category(stall uuid, label text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    DELETE FROM menu_categories WHERE stall_id=stall AND name=label
      AND stall_id IN (SELECT ordering.my_stalls());
    RETURN FOUND;
END $$;
REVOKE EXECUTE ON FUNCTION ordering.menu_stalls(), ordering.remove_category(uuid,text) FROM PUBLIC;
COMMIT;
