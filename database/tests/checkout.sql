BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog;
DO $$
DECLARE
    court uuid := gen_random_uuid();
    qr uuid := gen_random_uuid();
    visit uuid := gen_random_uuid();
    cart uuid := gen_random_uuid();
    owner_key uuid;
    stall uuid;
    account uuid;
    item uuid;
    ticket uuid;
    first_ticket uuid;
    first_account uuid;
BEGIN
    INSERT INTO courts VALUES (court, 'Test court', 'INR');
    INSERT INTO qr_codes (id,court_id) VALUES (qr,court);
    INSERT INTO visits (id,court_id,qr_id,customer_name,phone)
        VALUES (visit,court,qr,'Test','+12025550123');
    INSERT INTO checkouts (id,visit_id,court_id) VALUES (cart,visit,court);
    FOR i IN 1..2 LOOP
        INSERT INTO owners (auth_subject) VALUES ('test-' || i) RETURNING id INTO owner_key;
        INSERT INTO stalls (court_id,owner_id,name,accepting_orders)
            VALUES (court,owner_key,'Stall ' || i,true) RETURNING id INTO stall;
        INSERT INTO payment_accounts (stall_id,provider,merchant_ref,active)
            VALUES (stall,'mock','merchant-' || i,true) RETURNING id INTO account;
        INSERT INTO menu_items (stall_id,name,price_minor)
            VALUES (stall,'Snack',1000*i) RETURNING id INTO item;
        INSERT INTO stall_orders (checkout_id,court_id,stall_id,account_id,currency,status)
            VALUES (cart,court,stall,account,'INR','preparing') RETURNING id INTO ticket;
        INSERT INTO order_items VALUES (ticket,stall,item,'Snack',1000*i,2);
        IF mark_ready(ticket,'test-' || i) THEN RAISE EXCEPTION 'Unpaid order accepted'; END IF;
        INSERT INTO payments (order_id,account_id,amount_minor,status,provider_payment_ref)
            VALUES (ticket,account,2000*i,'paid','txn-' || i);
        IF i = 1 THEN
            first_ticket := ticket;
            first_account := account;
        ELSE
            BEGIN
                UPDATE stall_orders SET account_id = first_account WHERE id = ticket;
                RAISE EXCEPTION 'Wrong merchant allowed';
            EXCEPTION WHEN foreign_key_violation THEN NULL; END;
            BEGIN
                INSERT INTO order_items VALUES (first_ticket,stall,item,'Snack',2000,1);
                RAISE EXCEPTION 'Wrong menu allowed';
            EXCEPTION WHEN foreign_key_violation THEN NULL; END;
        END IF;
    END LOOP;
    IF mark_ready(first_ticket,'test-2') THEN RAISE EXCEPTION 'Wrong owner accepted'; END IF;
    IF NOT mark_ready(first_ticket,'test-1') THEN RAISE EXCEPTION 'Ready failed'; END IF;
    IF mark_ready(first_ticket,'test-1') THEN RAISE EXCEPTION 'Duplicate ready'; END IF;
    IF (SELECT status FROM stall_orders WHERE id=ticket) <> 'preparing'
        THEN RAISE EXCEPTION 'Other stall changed'; END IF;
    IF NOT mark_ready(ticket,'test-2') THEN RAISE EXCEPTION 'Second ready failed'; END IF;
    IF (SELECT count(*) FROM ready_notifications WHERE order_id IN (first_ticket,ticket)) <> 2
        THEN RAISE EXCEPTION 'Missing notifications'; END IF;
END $$;
ROLLBACK;
