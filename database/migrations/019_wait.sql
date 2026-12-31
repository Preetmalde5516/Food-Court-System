BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

ALTER TABLE stalls ADD kitchen jsonb NOT NULL DEFAULT '{"minutes":10,"capacity":2,"delay":0}';
ALTER TABLE menu_items ADD minutes int CHECK(minutes BETWEEN 1 AND 240);
CREATE FUNCTION ordering.kitchen(stall uuid, config jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
BEGIN
 IF stall NOT IN(SELECT ordering.my_stalls()) THEN RAISE EXCEPTION 'Unknown' USING ERRCODE='FC404'; END IF;
 IF config IS NOT NULL THEN
  IF NOT coalesce((config->>'minutes')::int BETWEEN 1 AND 240 AND (config->>'capacity')::int BETWEEN 1 AND 100
     AND (config->>'delay')::int BETWEEN 0 AND 240,false) THEN RAISE EXCEPTION 'Invalid settings' USING ERRCODE='22023'; END IF;
  UPDATE stalls SET kitchen=config WHERE id=stall;
 END IF;
 RETURN (SELECT kitchen FROM stalls WHERE id=stall);
END $$;
CREATE FUNCTION ordering.item_time(item uuid, duration int) RETURNS void LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 UPDATE menu_items SET minutes=duration WHERE id=item AND stall_id IN(SELECT ordering.my_stalls())
$$;
CREATE FUNCTION ordering.waits(token uuid) RETURNS TABLE(id uuid,minutes int,delay int,capacity int,work numeric,logo text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT s.id,(s.kitchen->>'minutes')::int,(s.kitchen->>'delay')::int,(s.kitchen->>'capacity')::int,
 coalesce((SELECT sum(i.quantity::numeric*coalesce(m.minutes,(s.kitchen->>'minutes')::int))
 FROM stall_orders o JOIN order_items i ON i.order_id=o.id JOIN menu_items m ON m.id=i.menu_item_id
 WHERE o.stall_id=s.id AND o.status IN ('pending','preparing')
 AND EXISTS(SELECT FROM payments p WHERE p.order_id=o.id AND p.status='paid')),0),s.logo
 FROM stalls s JOIN visits v ON v.court_id=s.court_id WHERE v.id=token AND v.expires_at>now()
$$;
CREATE FUNCTION ordering.durations(token uuid) RETURNS TABLE(id uuid,minutes int)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT m.id,m.minutes FROM ordering.menu(token) a JOIN menu_items m ON m.id=a.item_id
$$;
REVOKE ALL ON FUNCTION ordering.kitchen(uuid,jsonb),ordering.item_time(uuid,int),ordering.waits(uuid),ordering.durations(uuid) FROM PUBLIC;
COMMIT;
