BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

-- Read the selected stall once rather than joining multiple full-court menu responses.
CREATE FUNCTION ordering.catalog(token uuid, stall uuid)
RETURNS TABLE(stall_id uuid,stall_name text,item_id uuid,category text,item_name text,description text,
 price_minor bigint,currency text,translations jsonb,extras jsonb,minutes int,preparations jsonb,diet text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT s.id,s.name,m.id,m.category,m.name,m.description,m.price_minor,c.currency,
 m.translations,m.extras,m.minutes,m.preparations,c.diet
 FROM visits v JOIN courts c ON c.id=v.court_id JOIN stalls s ON s.court_id=c.id
 JOIN menu_items m ON m.stall_id=s.id
 WHERE v.id=token AND v.expires_at>now() AND s.accepting_orders AND m.available
 AND (stall IS NULL OR s.id=stall) AND minimum_price(m) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION ordering.catalog(uuid,uuid) FROM PUBLIC;
CREATE INDEX review_ticket ON reviews(ticket);
CREATE INDEX active_stall_work ON stall_orders(stall_id,created_at,id) WHERE status IN ('pending','preparing');

COMMIT;
