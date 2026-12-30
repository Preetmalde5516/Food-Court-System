BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pickup_jobs j JOIN payments p ON p.order_id=j.pickup_reference
        JOIN payment_accounts a ON a.id=p.account_id JOIN menu_categories m ON m.stall_id=a.stall_id
        WHERE m.name='Drinks' AND j.stall_name='Original' AND j.phone='+12025550100'
          AND p.provider_payment_ref='original-payment' AND p.amount_minor=2000 AND p.status='paid'
          AND a.merchant_ref='original') THEN RAISE EXCEPTION 'Legacy data lost'; END IF;
END $$;
ROLLBACK;

BEGIN;
SET LOCAL search_path = foodcourt, pg_catalog;
SET LOCAL plpgsql.check_asserts = on;
DO $$
DECLARE
    court uuid;
    qr uuid;
    a uuid;
    b uuid;
    dosa uuid;
    drink uuid;
    guest uuid;
    other_guest uuid;
    submission uuid := gen_random_uuid();
    receipt uuid;
    first_order uuid;
    second_order uuid;
    first_pay uuid;
    second_pay uuid;
    retry_id uuid;
BEGIN
    INSERT INTO courts(name) VALUES ('Test court') RETURNING id INTO court;
    INSERT INTO qr_codes(court_id) VALUES (court) RETURNING id INTO qr;
    INSERT INTO owners(auth_subject) VALUES ('owner-a'),('owner-b');
    INSERT INTO stalls(court_id,owner_id,name,accepting_orders)
        SELECT court,id,'Chula Dosa',true FROM owners WHERE auth_subject='owner-a' RETURNING id INTO a;
    INSERT INTO stalls(court_id,owner_id,name,accepting_orders)
        SELECT court,id,'Mocktail Bar',true FROM owners WHERE auth_subject='owner-b' RETURNING id INTO b;
    INSERT INTO payment_accounts(stall_id,provider,merchant_ref,active)
        VALUES (a,'mock','dosa',true),(b,'mock','bar',true);
    PERFORM set_config('foodcourt.subject','owner-a',true);
    ASSERT ordering.save_category(a,NULL,'Hot');
    dosa := ordering.save_item(a,NULL,'Jini Roll Dosa','Hot',NULL,25000,true);
    ASSERT ordering.save_category(a,'Hot','Dosas');
    ASSERT (SELECT category='Dosas' FROM ordering.owner_menu() WHERE id=dosa);
    PERFORM set_config('foodcourt.subject','owner-b',true);
    drink := ordering.save_item(b,NULL,'Blue Lagoon','Cold',NULL,16000,true);
    ASSERT ordering.save_item(a,dosa,'Changed',NULL,NULL,1,false) IS NULL;
    ASSERT ordering.save_item(b,dosa,'Changed',NULL,NULL,1,false) IS NULL;
    ASSERT NOT ordering.save_category(a,'Dosas','Changed');
    ASSERT (SELECT count(*)=1 FROM ordering.owner_menu());
    ASSERT (SELECT name='Jini Roll Dosa' FROM menu_items WHERE id=dosa);

    guest := ordering.begin_visit(qr,'Guest one','+12025550123');
    other_guest := ordering.begin_visit(qr,'Guest two','+12025550124');
    ASSERT guest<>other_guest AND (SELECT count(*)=2 FROM ordering.menu(guest));
    PERFORM ordering.set_line(guest,dosa,1,25000,'INR');
    PERFORM ordering.set_line(guest,drink,1,16000,'INR');
    PERFORM ordering.set_line(other_guest,dosa,2,25000,'INR');
    ASSERT (SELECT count(*)=2 FROM ordering.cart(guest));
    ASSERT (SELECT quantity=2 FROM ordering.cart(other_guest));
    BEGIN
        PERFORM ordering.set_line(guest,(SELECT id FROM menu_items WHERE name='Tea'),1,2000,'INR');
        RAISE EXCEPTION 'Cross-court cart';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    UPDATE menu_items SET available=false WHERE id=drink;
    BEGIN
        PERFORM ordering.submit(guest,submission);
        RAISE EXCEPTION 'Sold-out checkout';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    ASSERT NOT EXISTS (SELECT FROM checkouts WHERE visit_id=guest);
    UPDATE menu_items SET available=true WHERE id=drink;
    receipt := ordering.submit(guest,submission);
    ASSERT ordering.submit(guest,submission)=receipt;
    ASSERT (SELECT count(*)=1 FROM checkouts WHERE visit_id=guest);
    ASSERT (SELECT count(*)=2 AND sum(total_minor)=41000 FROM ordering.history(guest));
    ASSERT NOT EXISTS (SELECT FROM ordering.history(other_guest));
    ASSERT NOT EXISTS (SELECT FROM ordering.cart(guest));
    SELECT order_id,attempt_id INTO STRICT first_order,first_pay FROM ordering.history(guest) WHERE stall_id=a;
    SELECT order_id,attempt_id INTO STRICT second_order,second_pay FROM ordering.history(guest) WHERE stall_id=b;
    ASSERT (SELECT merchant_ref='dosa' AND amount_minor=25000 FROM ordering.payment_target(first_pay));
    ASSERT (SELECT merchant_ref='bar' AND amount_minor=16000 FROM ordering.payment_target(second_pay));
    BEGIN
        UPDATE stall_orders SET status='preparing' WHERE id=second_order;
        RAISE EXCEPTION 'Unpaid order advanced';
    EXCEPTION WHEN check_violation THEN NULL; END;
    ASSERT NOT ordering.advance(second_order,'preparing');
    ASSERT ordering.retry(guest,second_pay) IS NULL;
    ASSERT NOT ordering.record_result(first_pay,'mock','bar',25000,'INR','bad','paid');
    ASSERT NOT ordering.record_result(first_pay,'mock','dosa',16000,'INR','bad','paid');
    ASSERT NOT ordering.record_result(first_pay,'mock','dosa',25000,'USD','bad','paid');
    ASSERT ordering.record_result(first_pay,'mock','dosa',25000,'INR','txn-a','paid');
    ASSERT NOT ordering.record_result(first_pay,'mock','dosa',25000,'INR','txn-a','paid');
    ASSERT NOT EXISTS (SELECT FROM ordering.payment_target(first_pay));
    ASSERT ordering.record_result(second_pay,'mock','bar',16000,'INR','txn-b','failed');
    ASSERT (SELECT sum(total_minor) FILTER (WHERE stage='paid')=25000 AND
        sum(total_minor) FILTER (WHERE stage='pending')=16000 FROM ordering.history(guest));
    ASSERT ordering.retry(guest,first_pay) IS NULL AND ordering.retry(other_guest,second_pay) IS NULL;
    retry_id := ordering.retry(guest,second_pay);
    ASSERT retry_id IS NOT NULL AND ordering.retry(guest,second_pay) IS NULL;
    ASSERT NOT ordering.advance(second_order,'preparing');
    ASSERT (SELECT count(*)=1 FROM ordering.owner_orders());
    ASSERT NOT ordering.advance(first_order,'preparing');
    PERFORM set_config('foodcourt.subject','owner-a',true);
    ASSERT ordering.advance(first_order,'preparing');
    ASSERT ordering.advance(first_order,'ready');
    ASSERT NOT ordering.advance(first_order,'ready');
    ASSERT (SELECT count(*)=1 FROM pickup_jobs WHERE pickup_reference=first_order
        AND stall_name='Chula Dosa' AND phone='+12025550123' AND delivery_state='queued');
    ASSERT (SELECT status='pending' FROM stall_orders WHERE id=second_order);
    ASSERT ordering.advance(first_order,'collected');
    ASSERT ordering.record_result(retry_id,'mock','bar',16000,'INR','txn-b2','paid');
    PERFORM set_config('foodcourt.subject','owner-b',true);
    ASSERT ordering.advance(second_order,'preparing');
    PERFORM set_config('foodcourt.subject','owner-a',true);
    ASSERT NOT ordering.advance(second_order,'ready');
    ASSERT NOT EXISTS (SELECT FROM pickup_jobs WHERE pickup_reference=second_order);
    PERFORM set_config('foodcourt.subject','owner-b',true);
    ASSERT ordering.advance(second_order,'ready');
    ASSERT (SELECT count(*)=1 FROM pickup_jobs WHERE pickup_reference=second_order AND stall_name='Mocktail Bar');

    UPDATE menu_items SET price_minor=27000, name='New Dosa' WHERE id=dosa;
    ASSERT (SELECT unit_price_minor=25000 AND item_name='Jini Roll Dosa' FROM order_items WHERE order_id=first_order);
    BEGIN
        UPDATE order_items SET quantity=3 WHERE order_id=first_order;
        RAISE EXCEPTION 'Receipt changed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
        UPDATE payment_accounts SET merchant_ref='new' WHERE stall_id=a;
        RAISE EXCEPTION 'Merchant changed';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
        PERFORM ordering.submit(other_guest,submission);
        RAISE EXCEPTION 'Stale price accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
    ASSERT (SELECT quoted_minor=25000 FROM ordering.cart(other_guest));
    PERFORM ordering.set_line(other_guest,dosa,2,27000,'INR');
    ASSERT ordering.submit(other_guest,submission)<>receipt;
    ASSERT (SELECT total_minor=54000 FROM ordering.history(other_guest));
    UPDATE visits SET expires_at=now() WHERE id=guest;
    ASSERT NOT EXISTS (SELECT FROM ordering.history(guest));
    BEGIN
        PERFORM ordering.submit(guest,submission);
        RAISE EXCEPTION 'Expired session accepted';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;

-- Temporary roles and grants vanish at rollback, even on a failed assertion.
SELECT 'guest_'||pg_backend_pid() AS guest_api, 'owner_'||pg_backend_pid() AS owner_api,
       'payment_'||pg_backend_pid() AS payment_api \gset
CREATE ROLE :"guest_api" NOLOGIN;
CREATE ROLE :"owner_api" NOLOGIN;
CREATE ROLE :"payment_api" NOLOGIN;
\ir ../grants.sql
SET LOCAL ROLE :"owner_api";
SET LOCAL foodcourt.subject = 'owner-a';
DO $$
BEGIN
    ASSERT (SELECT count(*)=2 FROM ordering.owner_orders());
    ASSERT (SELECT count(*)=1 FROM ordering.owner_menu());
    BEGIN
        PERFORM * FROM foodcourt.visits;
        RAISE EXCEPTION 'Owner can read customer details';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN
        PERFORM ordering.record_result(NULL,NULL,NULL,NULL,NULL,NULL,NULL);
        RAISE EXCEPTION 'Owner can confirm payments';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE :"guest_api";
DO $$
BEGIN
    ASSERT NOT EXISTS (SELECT FROM ordering.history(gen_random_uuid()));
    BEGIN
        PERFORM * FROM ordering.owner_orders();
        RAISE EXCEPTION 'Guest can read owner tickets';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
