BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;
CREATE OR REPLACE FUNCTION ordering.kitchen(stall uuid, config jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
BEGIN
 IF stall NOT IN(SELECT ordering.my_stalls()) THEN RAISE EXCEPTION 'Unknown' USING ERRCODE='FC404'; END IF;
 IF config IS NOT NULL THEN
  IF NOT coalesce((config->>'minutes')::int BETWEEN 1 AND 240 AND (config->>'capacity')::int BETWEEN 1 AND 100
     AND (config->>'delay')::int BETWEEN 0 AND 240,false) THEN RAISE EXCEPTION 'Invalid settings' USING ERRCODE='22023'; END IF;
  PERFORM service_hours(config);
  UPDATE stalls SET kitchen=config WHERE id=stall;
 END IF;
 RETURN (SELECT kitchen FROM stalls WHERE id=stall);
END $$;

-- Only include paid work ahead of the ticket, plus its own dishes. One aggregation per court.
CREATE FUNCTION ordering.ticket_wait(token uuid) RETURNS TABLE(ticket uuid,estimate numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 WITH jobs AS (
 SELECT o.id,o.stall_id,o.created_at,c.visit_id,s.kitchen,
 sum(i.quantity::numeric*coalesce(m.minutes,(s.kitchen->>'minutes')::int)) AS work,
 max(coalesce(m.minutes,(s.kitchen->>'minutes')::int)) AS longest,
 EXISTS(SELECT FROM payments p WHERE p.order_id=o.id AND p.status='paid') AS paid
 FROM visits v JOIN stall_orders o ON o.court_id=v.court_id JOIN checkouts c ON c.id=o.checkout_id
 JOIN stalls s ON s.id=o.stall_id JOIN order_items i ON i.order_id=o.id JOIN menu_items m ON m.id=i.menu_item_id
 WHERE v.id=token AND v.expires_at>now() AND o.status IN ('pending','preparing')
 GROUP BY o.id,c.visit_id,s.kitchen
 ), queue AS (
 SELECT *,sum(work) FILTER(WHERE paid) OVER(PARTITION BY stall_id ORDER BY created_at,id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS ahead FROM jobs
 )
 SELECT id,(kitchen->>'delay')::numeric+greatest(longest,(coalesce(ahead,0)+work)/(kitchen->>'capacity')::numeric)
 FROM queue WHERE visit_id=token
$$;
REVOKE ALL ON FUNCTION ordering.ticket_wait(uuid) FROM PUBLIC;
COMMIT;
