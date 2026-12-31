BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

ALTER TABLE stalls ADD prefix bigint GENERATED ALWAYS AS IDENTITY UNIQUE;
CREATE TABLE daily_tokens(stall_id uuid REFERENCES stalls,day date,seq bigint NOT NULL,PRIMARY KEY(stall_id,day));
ALTER TABLE stall_orders ADD business_day date, ADD display_token text, ADD UNIQUE(stall_id,business_day,display_token);
CREATE FUNCTION stamp_token() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
DECLARE n bigint; label text:=''; serial text;
BEGIN
 NEW.business_day:=(NEW.created_at AT TIME ZONE 'Asia/Kolkata')::date;
 SELECT prefix INTO STRICT n FROM stalls WHERE id=NEW.stall_id;
 WHILE n>0 LOOP
  label:=chr(65+((n-1)%26)::int)||label;
  n:=(n-1)/26;
 END LOOP;
 INSERT INTO daily_tokens VALUES(NEW.stall_id,NEW.business_day,1)
 ON CONFLICT(stall_id,day) DO UPDATE SET seq=daily_tokens.seq+1 RETURNING seq::text INTO serial;
 NEW.display_token:=label||'-'||lpad(serial,greatest(3,length(serial)),'0');
 RETURN NEW;
END $$;
CREATE TRIGGER stamp_token BEFORE INSERT ON stall_orders FOR EACH ROW EXECUTE FUNCTION stamp_token();
CREATE FUNCTION ordering.display_token(ticket uuid,token uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT o.display_token FROM stall_orders o JOIN checkouts c ON c.id=o.checkout_id JOIN visits v ON v.id=c.visit_id
 WHERE o.id=ticket AND ((v.id=token AND v.expires_at>now()) OR (token IS NULL AND o.stall_id IN(SELECT ordering.my_stalls())))
$$;
CREATE FUNCTION ordering.delivery_token(ticket uuid,lease uuid) RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT display_token FROM stall_orders o JOIN ready_notifications n ON o.id=n.order_id WHERE o.id=ticket AND n.lease_id=lease
$$;
REVOKE ALL ON FUNCTION stamp_token(),ordering.display_token(uuid,uuid),ordering.delivery_token(uuid,uuid) FROM PUBLIC;
COMMIT;
