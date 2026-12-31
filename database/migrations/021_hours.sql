BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

CREATE FUNCTION service_hours(k jsonb, instant timestamptz DEFAULT now()) RETURNS jsonb LANGUAGE plpgsql STABLE
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE local_now timestamp:=instant AT TIME ZONE 'Asia/Kolkata'; resume timestamp:=(k->>'until')::timestamp;
 target timestamp:=greatest(local_now,resume); opening timestamp; state text;
BEGIN
 IF k->>'mode'='Closed' THEN RETURN '{"status":"Closed"}'; END IF;
 IF jsonb_array_length(k->'week')>0 THEN
  SELECT min(greatest(start_at,target)) INTO opening FROM (
   SELECT d::date+(w->>'from')::time AS start_at,
    d::date+(w->>'to')::time+CASE WHEN w->>'to'<w->>'from' THEN interval '1 day' ELSE interval '0' END AS end_at
   FROM generate_series(target::date-1,target::date+7,interval '1 day') d
   JOIN jsonb_array_elements(k->'week') w ON extract(dow from d)=(w->>'day')::int
  ) x WHERE end_at>target;
 ELSE opening:=target; END IF;
 state:=CASE WHEN resume>local_now THEN 'Temporarily Closed' WHEN opening>local_now OR opening IS NULL THEN 'Closed'
  WHEN k->>'mode'='Busy' THEN 'Busy' ELSE 'Open' END;
 RETURN jsonb_build_object('status',state,'next',CASE WHEN opening>local_now THEN to_char(opening,'Dy DD Mon HH24:MI')||' IST' END);
END $$;
CREATE FUNCTION ordering.hours(token uuid) RETURNS TABLE(id uuid,hours jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT s.id,service_hours(s.kitchen) FROM stalls s JOIN visits v ON v.court_id=s.court_id
 WHERE v.id=token AND v.expires_at>now() AND s.accepting_orders
$$;
REVOKE ALL ON FUNCTION ordering.hours(uuid) FROM PUBLIC;
CREATE FUNCTION check_hours() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM stalls WHERE id=NEW.stall_id AND accepting_orders AND service_hours(kitchen)->>'status' IN ('Open','Busy') FOR SHARE)
 THEN RAISE EXCEPTION 'Stall closed' USING ERRCODE='FC423'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_hours BEFORE INSERT ON stall_orders FOR EACH ROW EXECUTE FUNCTION check_hours();
REVOKE ALL ON FUNCTION check_hours() FROM PUBLIC;
CREATE OR REPLACE FUNCTION ordering.variants(token uuid)
RETURNS TABLE(stall_id uuid, stall_name text, item_id uuid, item_name text,
    quantity integer, quoted_minor bigint, currency text, current_minor bigint, available boolean, preparation text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,m.id,m.name,l.quantity,l.quoted_minor,l.currency,variant_price(m,l.preparation),
           s.accepting_orders AND service_hours(s.kitchen)->>'status' IN ('Open','Busy') AND m.available AND variant_price(m,l.preparation) IS NOT NULL,l.preparation
    FROM cart_lines l JOIN visits v ON v.id=l.visit_id
    JOIN stalls s ON s.id=l.stall_id JOIN menu_items m ON m.id=l.item_id
    WHERE v.id=token AND v.expires_at>clock_timestamp()
    ORDER BY s.name,s.id,m.name,m.id
$$;


COMMIT;
