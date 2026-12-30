BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog, pg_temp;

ALTER TABLE stalls ADD COLUMN logo text CHECK (
    logo ~ '^/logos/[a-z0-9-]+[.]svg$' OR
    (length(logo)<=175000 AND logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$')
);
CREATE TABLE visit_service (
    visit_id uuid NOT NULL REFERENCES visits,
    stall_id uuid NOT NULL REFERENCES stalls,
    service text NOT NULL CHECK(service IN ('dine_in','take_away')),
    PRIMARY KEY(visit_id,stall_id)
);
ALTER TABLE stall_orders ADD COLUMN service text CHECK(service IN ('dine_in','take_away'));

CREATE FUNCTION ordering.storefronts(token uuid)
RETURNS TABLE(stall_id uuid,stall_name text,logo text,starting_minor bigint,currency text,service text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT s.id,s.name,s.logo,prices.minimum,c.currency,p.service
    FROM visits v JOIN courts c ON c.id=v.court_id JOIN stalls s ON s.court_id=c.id
    JOIN LATERAL (SELECT min(m.price_minor) AS minimum FROM menu_items m
        WHERE m.stall_id=s.id AND m.available) prices ON prices.minimum IS NOT NULL
    LEFT JOIN visit_service p ON p.visit_id=v.id AND p.stall_id=s.id
    WHERE v.id=token AND v.expires_at>clock_timestamp() AND s.accepting_orders
    ORDER BY s.name,s.id
$$;

CREATE FUNCTION ordering.choose_service(token uuid, stall uuid, choice text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    PERFORM ordering.lock_visit(token);
    INSERT INTO visit_service SELECT token,stall,choice FROM ordering.storefronts(token) WHERE stall_id=stall
    ON CONFLICT(visit_id,stall_id) DO UPDATE SET service=excluded.service;
    RETURN FOUND;
END $$;

CREATE FUNCTION capture_service() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    SELECT p.service INTO NEW.service FROM checkouts c JOIN visit_service p ON p.visit_id=c.visit_id
    WHERE c.id=NEW.checkout_id AND p.stall_id=NEW.stall_id;
    RETURN NEW;
END $$;
CREATE TRIGGER order_service BEFORE INSERT ON stall_orders FOR EACH ROW EXECUTE FUNCTION capture_service();
CREATE TRIGGER fixed_service BEFORE UPDATE OF service ON stall_orders FOR EACH ROW EXECUTE FUNCTION reject_change();

CREATE FUNCTION ordering.owner_service(ticket uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT service FROM stall_orders WHERE id=ticket AND stall_id IN (SELECT ordering.my_stalls())
$$;
CREATE FUNCTION ordering.guest_service(token uuid,ticket uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT o.service FROM stall_orders o JOIN checkouts c ON c.id=o.checkout_id JOIN visits v ON v.id=c.visit_id
    WHERE o.id=ticket AND c.visit_id=token AND v.expires_at>now()
$$;
CREATE FUNCTION ordering.owner_logo(stall uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
    SELECT logo FROM stalls WHERE id=stall AND id IN (SELECT ordering.my_stalls())
$$;
CREATE FUNCTION ordering.save_logo(stall uuid,image text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, foodcourt, pg_temp AS $$
BEGIN
    UPDATE stalls SET logo=image WHERE id=stall AND id IN (SELECT ordering.my_stalls());
    RETURN FOUND;
END $$;
REVOKE EXECUTE ON FUNCTION ordering.storefronts(uuid),ordering.choose_service(uuid,uuid,text),
    ordering.owner_service(uuid),ordering.guest_service(uuid,uuid),ordering.owner_logo(uuid),
    ordering.save_logo(uuid,text) FROM PUBLIC;
COMMIT;
