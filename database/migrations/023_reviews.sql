BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

CREATE TABLE reviews(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),ticket uuid NOT NULL REFERENCES stall_orders,
 item uuid REFERENCES menu_items,stars int NOT NULL CHECK(stars BETWEEN 1 AND 5),comment text NOT NULL CHECK(length(comment)<=400),
 reply text CHECK(length(reply)<=400),posted timestamptz NOT NULL DEFAULT now(), UNIQUE NULLS NOT DISTINCT(ticket,item));
CREATE INDEX recent_reviews ON reviews(item,posted DESC);
CREATE FUNCTION ordering.review(token uuid,target uuid,dish uuid,rating int,body text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE saved uuid;
BEGIN
 IF NOT EXISTS(SELECT FROM ordering.visit_orders(token,target) WHERE stage='ready' AND payment_status='paid')
 OR (dish IS NOT NULL AND NOT EXISTS(SELECT FROM order_items WHERE order_id=target AND menu_item_id=dish))
 THEN RAISE EXCEPTION 'Ineligible' USING ERRCODE='FC404'; END IF;
 INSERT INTO reviews(ticket,item,stars,comment) VALUES(target,dish,rating,body)
 ON CONFLICT(ticket,item) DO UPDATE SET stars=excluded.stars,comment=excluded.comment RETURNING id INTO saved;
 RETURN saved;
END $$;
CREATE FUNCTION ordering.ratings(token uuid) RETURNS TABLE(stall uuid,dish uuid,average numeric,count bigint,recent jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT stall_id,item,round(avg(stars),1),count(*),jsonb_agg(jsonb_build_object('stars',stars,'comment',comment,'reply',reply) ORDER BY posted DESC) FILTER(WHERE pos<=5)
 FROM (SELECT o.stall_id,r.*,row_number() OVER(PARTITION BY o.stall_id,item ORDER BY posted DESC) pos
 FROM reviews r JOIN stall_orders o ON o.id=r.ticket JOIN visits v ON v.court_id=o.court_id WHERE v.id=token AND v.expires_at>now()) q
 GROUP BY stall_id,item
$$;
CREATE FUNCTION ordering.feedback() RETURNS TABLE(id uuid,name text,stars int,comment text,reply text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT r.id,coalesce(m.name,'Stall'),r.stars,r.comment,r.reply FROM reviews r JOIN stall_orders o ON o.id=r.ticket
 LEFT JOIN menu_items m ON m.id=r.item WHERE o.stall_id IN(SELECT ordering.my_stalls()) ORDER BY posted DESC LIMIT 100
$$;
CREATE FUNCTION ordering.respond(target uuid,body text) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 UPDATE reviews r SET reply=body FROM stall_orders o WHERE o.id=r.ticket AND o.stall_id IN(SELECT ordering.my_stalls()) AND r.id=target RETURNING r.id
$$;
REVOKE ALL ON FUNCTION ordering.review(uuid,uuid,uuid,int,text),ordering.ratings(uuid),ordering.feedback(),ordering.respond(uuid,text) FROM PUBLIC;
CREATE OR REPLACE VIEW ticket_summary AS
SELECT o.id AS order_id,o.checkout_id,o.stall_id,o.currency,t.total_minor,
       CASE WHEN o.status='pending' AND p.status='paid' THEN 'paid' ELSE o.status END AS stage,
       o.ready_at, p.id AS attempt_id,p.status AS payment_status,
       (SELECT jsonb_agg(jsonb_build_object('name',i.item_name,'quantity',i.quantity,
                    'unit_price_minor',i.unit_price_minor) || jsonb_build_object('item_id',i.menu_item_id,'line_id',i.line_id,'selections',i.selections,'note',i.note) || CASE WHEN i.preparation='' THEN '{}'::jsonb ELSE jsonb_build_object('preparation',i.preparation,'extra_minor',i.extra_minor::text) END ORDER BY i.menu_item_id)
        FROM order_items i WHERE i.order_id=o.id) AS items
FROM stall_orders o JOIN order_totals t ON t.order_id=o.id
LEFT JOIN LATERAL (
    SELECT id,status FROM payments WHERE order_id=o.id
    ORDER BY (status IN ('paid','pending')) DESC, verified_at DESC NULLS LAST,created_at DESC,id LIMIT 1
) p ON true;


COMMIT;
