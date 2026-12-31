BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;
CREATE OR REPLACE FUNCTION ordering.party(token uuid,action text,secret text,target uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE court uuid:=ordering.lock_visit(token); g parties%ROWTYPE; mine boolean; result jsonb;
BEGIN
 SELECT p.* INTO g FROM parties p JOIN members a ON a.party=p.id WHERE a.guest=token FOR UPDATE OF p;
 IF g.id IS NOT NULL AND (g.expires<=now() OR NOT EXISTS(SELECT FROM visits WHERE id=g.host AND expires_at>now())) THEN
  DELETE FROM cart_lines WHERE imported=g.id;
  DELETE FROM parties WHERE id=g.id;
  g.id:=NULL;
 END IF;
 IF g.id IS NULL THEN
  IF action='create' THEN
   INSERT INTO parties(host,invite,expires) SELECT token,secret,least(expires_at,now()+interval '1 hour') FROM visits WHERE id=token RETURNING * INTO g;
   INSERT INTO members(party,guest) VALUES(g.id,token);
  ELSIF action='join' THEN
   SELECT p.* INTO g FROM parties p JOIN visits v ON v.id=p.host WHERE p.invite=secret AND NOT p.locked
    AND v.court_id=court AND v.expires_at>now() AND p.expires>now() FOR UPDATE OF p;
   IF NOT FOUND OR (SELECT count(*) FROM members WHERE party=g.id)>=20 THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='FC424'; END IF;
   INSERT INTO members(party,guest) VALUES(g.id,token);
  ELSIF action IN ('view','edit') OR (action='checkout' AND target IS NULL) THEN RETURN '{}'::jsonb;
  ELSE RAISE EXCEPTION 'No group' USING ERRCODE='FC424'; END IF;
  action:='view';
 END IF;
 mine:=g.host=token;
 IF action='checkout' THEN
  IF target IS DISTINCT FROM g.id OR NOT mine OR NOT g.locked THEN RAISE EXCEPTION 'Host lock required' USING ERRCODE='FC424'; END IF;
  DELETE FROM cart_lines WHERE visit_id IN(SELECT guest FROM members WHERE party=g.id AND guest<>token);
  UPDATE cart_lines SET imported=NULL WHERE imported=g.id;
  DELETE FROM parties WHERE id=g.id;
  RETURN '{}'::jsonb;
 ELSIF action='edit' AND NOT g.locked THEN RETURN '{}'::jsonb;
 ELSIF action='cancel' AND mine THEN
  DELETE FROM cart_lines WHERE imported=g.id;
  DELETE FROM parties WHERE id=g.id;
  RETURN '{}'::jsonb;
 ELSIF action='leave' AND NOT mine AND NOT g.locked THEN
  DELETE FROM members WHERE guest=token;
  RETURN '{}'::jsonb;
 ELSIF action='remove' AND mine AND NOT g.locked THEN
  DELETE FROM members WHERE party=g.id AND id=target AND guest<>token;
  UPDATE parties SET invite=NULL WHERE id=g.id;
 ELSIF action='revoke' AND mine THEN UPDATE parties SET invite=NULL WHERE id=g.id;
 ELSIF action='lock' AND mine AND NOT g.locked THEN
  UPDATE parties SET locked=true,invite=NULL WHERE id=g.id;
  g.locked:=true;
  INSERT INTO cart_lines(visit_id,court_id,stall_id,item_id,quantity,quoted_minor,currency,preparation,selections,note,imported)
   SELECT token,l.court_id,l.stall_id,l.item_id,l.quantity,l.quoted_minor,l.currency,l.preparation,l.selections,l.note,g.id
   FROM cart_lines l JOIN members a ON a.guest=l.visit_id JOIN visits v ON v.id=a.guest
   WHERE a.party=g.id AND a.guest<>token AND v.expires_at>now() AND l.imported IS NULL;
 ELSIF action<>'view' THEN RAISE EXCEPTION 'Forbidden group operation' USING ERRCODE='FC424';
 END IF;
 SELECT jsonb_build_object('group_id',g.id,'host',mine,'locked',g.locked,'expires',g.expires,'members',jsonb_agg(
 jsonb_build_object('id',a.id,'self',a.guest=token,'host',a.guest=g.host,'items',coalesce((
  SELECT jsonb_agg(jsonb_build_object('name',m.name,'quantity',l.quantity,'preparation',l.preparation,'selections',l.selections))
  FROM cart_lines l JOIN menu_items m ON m.id=l.item_id WHERE l.visit_id=a.guest AND l.imported IS NULL
 ),'[]'::jsonb)) ORDER BY a.joined)) INTO result FROM members a JOIN visits v ON v.id=a.guest WHERE a.party=g.id AND (g.locked OR v.expires_at>now());
 RETURN result;
END $$;

CREATE FUNCTION ordering.scoped_diet(stall uuid,token uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT c.diet FROM courts c JOIN stalls s ON s.court_id=c.id WHERE s.id=stall AND (
 (token IS NULL AND s.id IN(SELECT ordering.my_stalls())) OR
 (s.accepting_orders AND EXISTS(SELECT FROM visits v WHERE v.id=token AND v.court_id=c.id AND v.expires_at>now())))
$$;
REVOKE ALL ON FUNCTION ordering.scoped_diet(uuid,uuid) FROM PUBLIC;
CREATE FUNCTION minimum_price(m menu_items) RETURNS bigint LANGUAGE plpgsql STABLE SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE total bigint:=m.price_minor; g jsonb; n int; extra bigint;
BEGIN
 SELECT total+coalesce(min(value::int),0) INTO total FROM jsonb_each(m.preparations);
 FOR g IN SELECT * FROM jsonb_array_elements(m.extras) LOOP
  SELECT count(*),sum(cost) INTO n,extra FROM (SELECT (value->>'price')::int AS cost FROM jsonb_array_elements(g->'options')
    WHERE (value->>'available')::boolean ORDER BY cost LIMIT (g->>'min')::int) eligible;
  IF n<(g->>'min')::int THEN RETURN NULL; END IF;
  total:=total+coalesce(extra,0);
 END LOOP;
 RETURN total;
END $$;
CREATE OR REPLACE FUNCTION ordering.storefronts(token uuid)
RETURNS TABLE(stall_id uuid,stall_name text,logo text,starting_minor bigint,currency text,service text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,s.logo,prices.minimum,c.currency,p.service
    FROM visits v JOIN courts c ON c.id=v.court_id JOIN stalls s ON s.court_id=c.id
    JOIN LATERAL (SELECT min(minimum_price(m)) AS minimum FROM menu_items m
        WHERE m.stall_id=s.id AND m.available) prices ON prices.minimum IS NOT NULL
    LEFT JOIN visit_service p ON p.visit_id=v.id AND p.stall_id=s.id
    WHERE v.id=token AND v.expires_at>clock_timestamp() AND s.accepting_orders
    ORDER BY s.name,s.id
$$;


COMMIT;
