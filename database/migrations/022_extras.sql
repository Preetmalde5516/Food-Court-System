BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

ALTER TABLE menu_items ADD extras jsonb NOT NULL DEFAULT '[]';
ALTER TABLE cart_lines DROP CONSTRAINT cart_lines_pkey, ADD line_id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
 ADD selections jsonb NOT NULL DEFAULT '[]', ADD note text NOT NULL DEFAULT '' CHECK(length(note)<=160);
CREATE INDEX basket_items ON cart_lines(visit_id,item_id);
ALTER TABLE order_items DROP CONSTRAINT order_items_pkey, ADD line_id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
 ADD selections jsonb NOT NULL DEFAULT '[]', ADD note text NOT NULL DEFAULT '';
CREATE INDEX receipt_items ON order_items(order_id);
CREATE FUNCTION ordering.extras(item uuid,groups jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 UPDATE menu_items SET extras=groups WHERE id=item AND stall_id IN(SELECT ordering.my_stalls())
$$;
CREATE FUNCTION ordering.addons(token uuid) RETURNS TABLE(id uuid,extras jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT m.id,m.extras FROM ordering.menu(token) a JOIN menu_items m ON m.id=a.item_id
$$;
-- Match the full selected tuple including quoted surcharge; no substitutions on rename or price edits.
CREATE FUNCTION configured_price(m menu_items,p text,picks jsonb) RETURNS bigint LANGUAGE plpgsql STABLE SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE total bigint:=variant_price(m,p); g jsonb; opt jsonb; n int; matched int:=0;
BEGIN
 FOR g IN SELECT * FROM jsonb_array_elements(m.extras) LOOP
  n:=0;
  FOR opt IN SELECT * FROM jsonb_array_elements(g->'options') LOOP
   IF (opt->>'available')::boolean AND picks @> jsonb_build_array(jsonb_build_object('group',g->'name','name',opt->'name','price',opt->'price')) THEN
    n:=n+1; total:=total+(opt->>'price')::int;
   END IF;
  END LOOP;
  IF n<(g->>'min')::int OR n>(g->>'max')::int THEN RETURN NULL; END IF;
  matched:=matched+n;
 END LOOP;
 IF matched=jsonb_array_length(picks) THEN RETURN total; END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION ordering.configure(token uuid,item uuid,units int,price bigint,cur text,p text,picks jsonb,instructions text,target uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE court uuid:=ordering.lock_visit(token); previous uuid;
BEGIN
 IF target IS NOT NULL THEN
  DELETE FROM cart_lines WHERE visit_id=token AND item_id=item AND line_id=target;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing line' USING ERRCODE='22023'; END IF;
 END IF;
 SELECT line_id INTO previous FROM cart_lines WHERE visit_id=token AND item_id=item AND preparation=p AND selections=picks AND note=instructions;
 IF previous IS NOT NULL THEN
  IF target IS NOT NULL AND units>0 THEN SELECT units+quantity INTO units FROM cart_lines WHERE line_id=previous; END IF;
  IF target IS NULL OR units>0 THEN DELETE FROM cart_lines WHERE line_id=previous; END IF;
 END IF;
 IF units=0 THEN RETURN; END IF;
 INSERT INTO cart_lines
 SELECT token,court,a.stall_id,item,units,price,cur,p,coalesce(target,previous,gen_random_uuid()),picks,instructions
 FROM ordering.menu(token) a JOIN menu_items m ON m.id=a.item_id
 WHERE m.id=item AND configured_price(m,p,picks)=price AND a.currency=cur;
 IF NOT FOUND THEN RAISE EXCEPTION 'Review options' USING ERRCODE='22023'; END IF;
END $$;
CREATE OR REPLACE FUNCTION ordering.variant(token uuid,item uuid,units integer,price bigint,cur text,p text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT ordering.configure(token,item,units,price,cur,p,'[]','',NULL)
$$;
CREATE FUNCTION ordering.basket(token uuid)
RETURNS TABLE(stall_id uuid, stall_name text, item_id uuid, item_name text,
    quantity integer, quoted_minor bigint, currency text, current_minor bigint, available boolean, preparation text,line_id uuid,selections jsonb,note text,extras jsonb,preparations jsonb,base_minor bigint)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,m.id,m.name,l.quantity,l.quoted_minor,l.currency,configured_price(m,l.preparation,l.selections),
           s.accepting_orders AND service_hours(s.kitchen)->>'status' IN ('Open','Busy') AND m.available AND configured_price(m,l.preparation,l.selections) IS NOT NULL,l.preparation,l.line_id,l.selections,l.note,m.extras,m.preparations,m.price_minor
    FROM cart_lines l JOIN visits v ON v.id=l.visit_id
    JOIN stalls s ON s.id=l.stall_id JOIN menu_items m ON m.id=l.item_id
    WHERE v.id=token AND v.expires_at>clock_timestamp()
    ORDER BY s.name,s.id,m.name,m.id
$$;


CREATE OR REPLACE FUNCTION ordering.submit(token uuid, submission uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE
    court uuid := ordering.lock_visit(token);
    receipt uuid;
    line record;
    ticket uuid;
BEGIN
    IF submission IS NULL THEN RAISE EXCEPTION 'Submission key required'; END IF;
    SELECT id INTO receipt FROM checkouts WHERE visit_id=token AND request_key=submission;
    IF FOUND THEN RETURN receipt; END IF;
    INSERT INTO checkouts (visit_id,court_id,request_key) VALUES (token,court,submission) RETURNING id INTO receipt;
    FOR line IN
        SELECT l.*,m.name,configured_price(m,l.preparation,l.selections) AS price_minor,m.price_minor AS base_minor,m.available,s.accepting_orders,c.currency AS current_currency
        FROM cart_lines l JOIN menu_items m ON m.id=l.item_id JOIN stalls s ON s.id=l.stall_id
        JOIN courts c ON c.id=l.court_id WHERE l.visit_id=token
        ORDER BY l.stall_id,l.item_id FOR SHARE OF m,s,c
    LOOP
        IF NOT line.available OR NOT line.accepting_orders OR line.price_minor IS DISTINCT FROM line.quoted_minor
           OR line.currency<>line.current_currency THEN
            RAISE EXCEPTION 'Review item availability and price' USING ERRCODE='22023';
        END IF;
        SELECT id INTO ticket FROM stall_orders WHERE checkout_id=receipt AND stall_id=line.stall_id;
        IF NOT FOUND THEN
            INSERT INTO stall_orders (checkout_id,court_id,stall_id,account_id,currency)
            SELECT receipt,court,line.stall_id,id,line.currency FROM payment_accounts
            WHERE stall_id=line.stall_id AND active FOR SHARE
            RETURNING id INTO STRICT ticket;
        END IF;
        INSERT INTO order_items VALUES (ticket,line.stall_id,line.item_id,line.name,line.price_minor,line.quantity,line.preparation,line.price_minor-line.base_minor,line.line_id,line.selections,line.note);
    END LOOP;
    IF NOT FOUND THEN RAISE EXCEPTION 'Empty cart' USING ERRCODE='22023'; END IF;
    INSERT INTO payments (order_id,account_id,amount_minor)
    SELECT o.id,o.account_id,t.total_minor FROM stall_orders o JOIN order_totals t ON t.order_id=o.id
    WHERE o.checkout_id=receipt;
    DELETE FROM cart_lines WHERE visit_id=token;
    RETURN receipt;
END $$;
CREATE OR REPLACE VIEW ticket_summary AS
SELECT o.id AS order_id,o.checkout_id,o.stall_id,o.currency,t.total_minor,
       CASE WHEN o.status='pending' AND p.status='paid' THEN 'paid' ELSE o.status END AS stage,
       o.ready_at, p.id AS attempt_id,p.status AS payment_status,
       (SELECT jsonb_agg(jsonb_build_object('name',i.item_name,'quantity',i.quantity,
                    'unit_price_minor',i.unit_price_minor) || jsonb_build_object('line_id',i.line_id,'selections',i.selections,'note',i.note) || CASE WHEN i.preparation='' THEN '{}'::jsonb ELSE jsonb_build_object('preparation',i.preparation,'extra_minor',i.extra_minor::text) END ORDER BY i.menu_item_id)
        FROM order_items i WHERE i.order_id=o.id) AS items
FROM stall_orders o JOIN order_totals t ON t.order_id=o.id
LEFT JOIN LATERAL (
    SELECT id,status FROM payments WHERE order_id=o.id
    ORDER BY (status IN ('paid','pending')) DESC, verified_at DESC NULLS LAST,created_at DESC,id LIMIT 1
) p ON true;

REVOKE ALL ON FUNCTION ordering.extras(uuid,jsonb),ordering.addons(uuid),ordering.basket(uuid),ordering.configure(uuid,uuid,int,bigint,text,text,jsonb,text,uuid) FROM PUBLIC;
COMMIT;
