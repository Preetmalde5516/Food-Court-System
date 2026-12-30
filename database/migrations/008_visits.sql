BEGIN;

-- Public QR lookup contains no visit or customer data.
CREATE FUNCTION ordering.qr_context(qr uuid)
RETURNS TABLE(court_name text, location_label text, currency text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT c.name,q.location_label,c.currency FROM qr_codes q JOIN courts c ON c.id=q.court_id
    WHERE q.id=qr AND q.active
$$;

CREATE FUNCTION ordering.current_visit(token uuid)
RETURNS TABLE(customer_name text, phone_suffix text, court_name text, location_label text,
              currency text, created_at timestamptz, expires_at timestamptz)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT v.customer_name,right(v.phone,4),c.name,q.location_label,c.currency,v.created_at,v.expires_at
    FROM visits v JOIN courts c ON c.id=v.court_id JOIN qr_codes q ON q.id=v.qr_id
    WHERE v.id=token AND v.expires_at>clock_timestamp()
$$;

-- Serialize with cart and checkout operations. Keep purchase and pickup records intact.
CREATE FUNCTION ordering.end_visit(token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    UPDATE visits SET expires_at=clock_timestamp() WHERE id=token AND expires_at>clock_timestamp();
    DELETE FROM cart_lines WHERE visit_id=token;
END $$;

REVOKE EXECUTE ON FUNCTION ordering.qr_context(uuid),ordering.current_visit(uuid),
    ordering.end_visit(uuid) FROM PUBLIC;
COMMIT;
