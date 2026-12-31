BEGIN;
ALTER TABLE foodcourt.stalls ADD COLUMN key_change_hash text UNIQUE,
    ADD COLUMN key_change_until timestamptz;

CREATE FUNCTION foodcourt.invalidate_key_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW.key_change_hash := NULL;
    NEW.key_change_until := NULL;
    RETURN NEW;
END $$;
CREATE TRIGGER invalidate_key_change BEFORE UPDATE OF owner_id,archived_at ON foodcourt.stalls
FOR EACH ROW EXECUTE FUNCTION foodcourt.invalidate_key_change();

CREATE FUNCTION ordering.request_key_change(credential text, slot uuid, code_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
DECLARE court uuid;
BEGIN
    SELECT court_id INTO court FROM court_admins WHERE key_hash=credential FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE='FC401'; END IF;
    UPDATE stalls s SET key_change_hash=code_hash,
        key_change_until=CASE WHEN code_hash IS NOT NULL THEN clock_timestamp()+interval '30 minutes' END
    FROM owners o WHERE s.id=slot AND s.court_id=court AND s.owner_id=o.id
        AND s.archived_at IS NULL AND o.auth_subject LIKE 'slot:%'
        AND NOT EXISTS (SELECT FROM stalls x WHERE x.id<>s.id
            AND o.id IN (x.owner_id,x.suspended_owner_id));
    IF NOT FOUND THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='FC409'; END IF;
END $$;

CREATE FUNCTION ordering.change_owner_key(code_hash text, new_hash text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog,foodcourt,pg_temp AS $$
DECLARE target stalls%ROWTYPE;
BEGIN
    SELECT * INTO target FROM stalls WHERE key_change_hash=code_hash
        AND key_change_until>clock_timestamp() AND archived_at IS NULL
        AND owner_id IS NOT NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE owners SET auth_subject='slot:'||new_hash
    WHERE id=target.owner_id AND auth_subject LIKE 'slot:%'
        AND NOT EXISTS (SELECT FROM stalls x WHERE x.id<>target.id
            AND target.owner_id IN (x.owner_id,x.suspended_owner_id));
    IF NOT FOUND THEN RETURN NULL; END IF;
    UPDATE stalls SET key_change_hash=NULL,key_change_until=NULL WHERE id=target.id;
    RETURN target.name;
END $$;
REVOKE EXECUTE ON FUNCTION ordering.request_key_change(text,uuid,text),
    ordering.change_owner_key(text,text) FROM PUBLIC;
COMMIT;
