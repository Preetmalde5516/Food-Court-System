BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

ALTER TABLE courts ADD diet text CHECK(diet IN ('veg','mixed'));
ALTER TABLE menu_items ADD preparations jsonb NOT NULL DEFAULT '{}';
ALTER TABLE cart_lines DROP CONSTRAINT cart_lines_pkey,
 ADD preparation text NOT NULL DEFAULT '', ADD PRIMARY KEY(visit_id,item_id,preparation);
ALTER TABLE order_items DROP CONSTRAINT order_items_pkey,
 ADD preparation text NOT NULL DEFAULT '', ADD extra_minor bigint NOT NULL DEFAULT 0,
 ADD PRIMARY KEY(order_id,menu_item_id,preparation);

CREATE OR REPLACE FUNCTION ordering.court_directory(credential text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT jsonb_build_object('diet',c.diet,'name',c.name,'stalls',coalesce((
        SELECT jsonb_agg(jsonb_build_object(
            'id',s.id,'name',s.name,'open',s.accepting_orders,
            'access',CASE WHEN s.archived_at IS NOT NULL THEN 'removed'
                WHEN s.owner_id IS NOT NULL THEN 'assigned'
                WHEN s.suspended_owner_id IS NOT NULL THEN 'suspended'
                WHEN s.invite_until>now() THEN 'invited' ELSE 'vacant' END
        ) ORDER BY s.name,s.id)
        FROM stalls s WHERE s.court_id=c.id
    ),'[]'::jsonb))
    FROM court_admins a JOIN courts c ON c.id=a.court_id WHERE a.key_hash=credential
$$;
CREATE OR REPLACE FUNCTION ordering.manage_court(credential text, action text, slot uuid, value text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE court uuid; target stalls%ROWTYPE;
BEGIN
    SELECT court_id INTO court FROM court_admins WHERE key_hash=credential FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE='FC401'; END IF;
    IF action='diet' THEN
        PERFORM 1 FROM courts WHERE id=court FOR UPDATE;
        IF value NOT IN ('veg','mixed') OR value IS NULL OR EXISTS (
          SELECT FROM menu_items m JOIN stalls s ON s.id=m.stall_id
          WHERE s.court_id=court AND (m.preparations='{}' OR
            (value='veg' AND m.preparations ? 'Non-Veg'))
        ) THEN RAISE EXCEPTION 'Classify all items first' USING ERRCODE='FC422'; END IF;
        UPDATE courts SET diet=value WHERE id=court;
        RETURN;
    ELSIF action='rename' THEN
        UPDATE courts SET name=value WHERE id=court;
        RETURN;
    ELSIF action='create' THEN
        INSERT INTO stalls(court_id,name) VALUES(court,value);
        RETURN;
    END IF;
    SELECT * INTO target FROM stalls WHERE id=slot AND court_id=court FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown stall' USING ERRCODE='FC404'; END IF;
    IF action='restore' AND target.archived_at IS NOT NULL THEN
        UPDATE stalls SET archived_at=NULL WHERE id=slot;
    ELSIF target.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'Removed stall' USING ERRCODE='FC409';
    ELSIF action='invite' AND target.owner_id IS NULL AND target.suspended_owner_id IS NULL THEN
        UPDATE stalls SET invite_hash=value,invite_until=clock_timestamp()+interval '24 hours' WHERE id=slot;
    ELSIF action='cancel' AND target.invite_hash IS NOT NULL THEN
        UPDATE stalls SET invite_hash=NULL,invite_until=NULL WHERE id=slot;
    ELSIF action='remove' OR (action='suspend' AND target.owner_id IS NOT NULL) THEN
        UPDATE stalls SET accepting_orders=false,suspended_owner_id=coalesce(owner_id,suspended_owner_id),
            owner_id=NULL,invite_hash=NULL,invite_until=NULL,
            archived_at=CASE WHEN action='remove' THEN clock_timestamp() END WHERE id=slot;
    ELSIF action='resume' AND target.suspended_owner_id IS NOT NULL THEN
        UPDATE stalls SET owner_id=suspended_owner_id,suspended_owner_id=NULL WHERE id=slot;
    ELSIF action='close' THEN
        UPDATE stalls SET accepting_orders=false WHERE id=slot;
    ELSIF action='open' AND target.owner_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT FROM payment_accounts WHERE stall_id=slot AND active) THEN
            RAISE EXCEPTION 'Merchant setup required' USING ERRCODE='FC412';
        END IF;
        UPDATE stalls SET accepting_orders=true WHERE id=slot;
    ELSE
        RAISE EXCEPTION 'Invalid action' USING ERRCODE='FC409';
    END IF;
END $$;

-- Only the separate owner login role may redeem a live invitation.

CREATE FUNCTION ordering.diet(stall uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT diet FROM courts c JOIN stalls s ON s.court_id=c.id WHERE s.id=stall
$$;
CREATE FUNCTION ordering.classify(item uuid, choices jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE mode text;
BEGIN
 SELECT c.diet INTO STRICT mode FROM menu_items m JOIN stalls s ON m.stall_id=s.id
 JOIN courts c ON c.id=s.court_id WHERE m.id=item AND s.id IN (SELECT ordering.my_stalls()) FOR SHARE OF c;
 IF jsonb_typeof(choices) IS DISTINCT FROM 'object' OR choices='{}'
 OR (choices ? 'Non-Veg' AND (mode='veg' OR choices-'Non-Veg'<>'{}'))
 OR EXISTS (SELECT FROM jsonb_each(choices) WHERE key NOT IN ('Regular','Jain','Swaminarayan','Non-Veg')
 OR value::text !~ '^[0-9]{1,9}$') THEN RAISE EXCEPTION 'Invalid preparation' USING ERRCODE='FC422'; END IF;
 UPDATE menu_items SET preparations=choices WHERE id=item;
END $$;
CREATE FUNCTION require_classification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
BEGIN
 PERFORM 1 FROM courts c JOIN stalls s ON c.id=s.court_id WHERE s.id=NEW.stall_id FOR SHARE OF c;
 IF ordering.diet(NEW.stall_id) IS NOT NULL AND EXISTS(SELECT FROM menu_items WHERE id=NEW.id AND preparations='{}')
 THEN RAISE EXCEPTION 'Missing preparation' USING ERRCODE='FC422'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER classified AFTER INSERT ON menu_items DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION require_classification();

CREATE FUNCTION ordering.options(token uuid) RETURNS TABLE(id uuid,preparations jsonb) LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT m.id,m.preparations FROM ordering.menu(token) a JOIN menu_items m ON m.id=a.item_id
$$;
CREATE FUNCTION variant_price(m menu_items,p text) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
 SELECT m.price_minor+CASE WHEN m.preparations='{}' AND p='' THEN 0 ELSE (m.preparations->>p)::bigint END
$$;
CREATE FUNCTION ordering.variant(token uuid,item uuid,units integer,price bigint,cur text,p text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE court uuid:=ordering.lock_visit(token);
BEGIN
 IF units=0 THEN DELETE FROM cart_lines WHERE visit_id=token AND item_id=item AND preparation=p; RETURN; END IF;
 INSERT INTO cart_lines
 SELECT token,court,a.stall_id,item,units,price,cur,p FROM ordering.menu(token) a JOIN menu_items m ON m.id=a.item_id
 WHERE m.id=item AND variant_price(m,p)=price AND a.currency=cur
 ON CONFLICT(visit_id,item_id,preparation) DO UPDATE SET quantity=units,quoted_minor=price,currency=cur;
 IF NOT FOUND THEN RAISE EXCEPTION 'Review preparation' USING ERRCODE='22023'; END IF;
END $$;
CREATE OR REPLACE FUNCTION ordering.set_line(token uuid,item uuid,units integer,confirmed_minor bigint,confirmed_currency text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT ordering.variant(token,item,units,confirmed_minor,confirmed_currency,'')
$$;
CREATE FUNCTION ordering.variants(token uuid)
RETURNS TABLE(stall_id uuid, stall_name text, item_id uuid, item_name text,
    quantity integer, quoted_minor bigint, currency text, current_minor bigint, available boolean, preparation text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,m.id,m.name,l.quantity,l.quoted_minor,l.currency,variant_price(m,l.preparation),
           s.accepting_orders AND m.available AND variant_price(m,l.preparation) IS NOT NULL,l.preparation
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
        SELECT l.*,m.name,variant_price(m,l.preparation) AS price_minor,m.price_minor AS base_minor,m.available,s.accepting_orders,c.currency AS current_currency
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
        INSERT INTO order_items VALUES (ticket,line.stall_id,line.item_id,line.name,line.price_minor,line.quantity,line.preparation,line.price_minor-line.base_minor);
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
                    'unit_price_minor',i.unit_price_minor) || CASE WHEN i.preparation='' THEN '{}'::jsonb ELSE jsonb_build_object('preparation',i.preparation,'extra_minor',i.extra_minor::text) END ORDER BY i.menu_item_id)
        FROM order_items i WHERE i.order_id=o.id) AS items
FROM stall_orders o JOIN order_totals t ON t.order_id=o.id
LEFT JOIN LATERAL (
    SELECT id,status FROM payments WHERE order_id=o.id
    ORDER BY (status IN ('paid','pending')) DESC, verified_at DESC NULLS LAST,created_at DESC,id LIMIT 1
) p ON true;
REVOKE ALL ON FUNCTION ordering.variant(uuid,uuid,integer,bigint,text,text),ordering.variants(uuid),ordering.options(uuid),ordering.diet(uuid),ordering.classify(uuid,jsonb),require_classification() FROM PUBLIC;
COMMIT;
