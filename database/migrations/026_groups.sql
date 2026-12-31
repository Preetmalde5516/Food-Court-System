BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

CREATE TABLE parties(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),host uuid NOT NULL REFERENCES visits,
 invite text UNIQUE,expires timestamptz NOT NULL,locked boolean NOT NULL DEFAULT false);
CREATE TABLE members(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),party uuid NOT NULL REFERENCES parties ON DELETE CASCADE,
 guest uuid NOT NULL UNIQUE REFERENCES visits,joined timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX party_members ON members(party);
ALTER TABLE cart_lines ADD imported uuid REFERENCES parties;
CREATE FUNCTION ordering.party(token uuid,action text,secret text,target uuid) RETURNS jsonb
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
  ELSIF action IN ('view','edit','checkout') THEN RETURN '{}'::jsonb;
  ELSE RAISE EXCEPTION 'No group' USING ERRCODE='FC424'; END IF;
  action:='view';
 END IF;
 mine:=g.host=token;
 IF action='checkout' THEN
  IF NOT mine OR NOT g.locked THEN RAISE EXCEPTION 'Host lock required' USING ERRCODE='FC424'; END IF;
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
 SELECT jsonb_build_object('host',mine,'locked',g.locked,'expires',g.expires,'members',jsonb_agg(
 jsonb_build_object('id',a.id,'self',a.guest=token,'host',a.guest=g.host,'items',coalesce((
  SELECT jsonb_agg(jsonb_build_object('name',m.name,'quantity',l.quantity,'preparation',l.preparation,'selections',l.selections))
  FROM cart_lines l JOIN menu_items m ON m.id=l.item_id WHERE l.visit_id=a.guest AND l.imported IS NULL
 ),'[]'::jsonb)) ORDER BY a.joined)) INTO result FROM members a WHERE a.party=g.id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION ordering.party(uuid,text,text,uuid) FROM PUBLIC;
CREATE FUNCTION ordering.submitted(token uuid,request uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT EXISTS(SELECT FROM checkouts WHERE visit_id=token AND request_key=request)
$$;
REVOKE ALL ON FUNCTION ordering.submitted(uuid,uuid) FROM PUBLIC;
COMMIT;
