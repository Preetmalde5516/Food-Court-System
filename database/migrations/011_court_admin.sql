BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog, pg_temp;

-- Administrator credentials are provisioned out of band. One key serves one court.
CREATE TABLE court_admins (
    key_hash text PRIMARY KEY CHECK (key_hash ~ '^[0-9a-f]{64}$'),
    court_id uuid NOT NULL REFERENCES courts,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Archived/suspended owners are deliberately absent from all existing owner joins,
-- including mark_ready. They may be restored but never replaced on the same stall.
ALTER TABLE stalls ALTER COLUMN owner_id DROP NOT NULL,
    ADD COLUMN suspended_owner_id uuid REFERENCES owners,
    ADD COLUMN archived_at timestamptz,
    ADD COLUMN invite_hash text UNIQUE,
    ADD COLUMN invite_until timestamptz,
    ADD CHECK (num_nonnulls(owner_id,suspended_owner_id,invite_hash)<=1),
    ADD CHECK ((invite_hash IS NULL)=(invite_until IS NULL)),
    ADD CHECK (NOT accepting_orders OR owner_id IS NOT NULL),
    ADD CHECK (archived_at IS NULL OR (owner_id IS NULL AND invite_hash IS NULL));

CREATE FUNCTION ordering.court_directory(credential text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT jsonb_build_object('name',c.name,'stalls',coalesce((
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

CREATE FUNCTION ordering.manage_court(credential text, action text, slot uuid, value text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE court uuid; target stalls%ROWTYPE;
BEGIN
    SELECT court_id INTO court FROM court_admins WHERE key_hash=credential FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE='FC401'; END IF;
    IF action='rename' THEN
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
CREATE FUNCTION ordering.claim_slot(invitation text, owner_hash text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
DECLARE slot uuid; new_owner uuid; label text;
BEGIN
    SELECT id,name INTO slot,label FROM stalls WHERE invite_hash=invitation
      AND invite_until>clock_timestamp() AND owner_id IS NULL AND suspended_owner_id IS NULL
      AND archived_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    INSERT INTO owners(auth_subject) VALUES ('slot:'||owner_hash) RETURNING id INTO new_owner;
    UPDATE stalls SET owner_id=new_owner,invite_hash=NULL,invite_until=NULL WHERE id=slot;
    RETURN label;
END $$;
REVOKE EXECUTE ON FUNCTION ordering.court_directory(text),ordering.manage_court(text,text,uuid,text),
    ordering.claim_slot(text,text) FROM PUBLIC;
COMMIT;
