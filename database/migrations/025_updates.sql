BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

-- Only an internal comparison value; never exposed as a public lookup key.
CREATE FUNCTION ordering.revision(token uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT jsonb_build_array(
 (SELECT jsonb_agg(jsonb_build_array(o.id,o.status,p.id,p.status,n.read_at,n.queued_at) ORDER BY o.id,p.id)
 FROM checkouts c JOIN stall_orders o ON o.checkout_id=c.id JOIN payments p ON p.order_id=o.id
 LEFT JOIN ready_notifications n ON n.order_id=o.id WHERE c.visit_id=v.id),
 (SELECT jsonb_agg(jsonb_build_array(s.id,s.kitchen,service_hours(s.kitchen),w.work) ORDER BY s.id)
 FROM stalls s JOIN ordering.waits(token) w ON w.id=s.id WHERE s.court_id=v.court_id AND s.accepting_orders)
 )::text FROM visits v WHERE v.id=token AND v.expires_at>clock_timestamp()
$$;
REVOKE ALL ON FUNCTION ordering.revision(uuid) FROM PUBLIC;
COMMIT;
