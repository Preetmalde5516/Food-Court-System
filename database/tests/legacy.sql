SET search_path = foodcourt, pg_catalog;
INSERT INTO courts(name,currency) VALUES ('Legacy','INR') RETURNING id AS court \gset
INSERT INTO qr_codes(court_id) VALUES (:'court') RETURNING id AS qr \gset
INSERT INTO visits(court_id,qr_id,customer_name,phone)
VALUES (:'court',:'qr','Legacy guest','+12025550100') RETURNING id AS visit \gset
INSERT INTO owners(auth_subject) VALUES ('legacy') RETURNING id AS owner \gset
INSERT INTO stalls(court_id,owner_id,name) VALUES (:'court',:'owner','Original') RETURNING id AS stall \gset
INSERT INTO menu_items(stall_id,name,category,price_minor)
VALUES (:'stall','Tea','Drinks',2000) RETURNING id AS item \gset
INSERT INTO payment_accounts(stall_id,provider,merchant_ref)
VALUES (:'stall','mock','original') RETURNING id AS account \gset
INSERT INTO checkouts(visit_id,court_id) VALUES (:'visit',:'court') RETURNING id AS checkout \gset
INSERT INTO stall_orders(checkout_id,court_id,stall_id,account_id,currency,status)
VALUES (:'checkout',:'court',:'stall',:'account','INR','preparing') RETURNING id AS ticket \gset
INSERT INTO order_items VALUES (:'ticket',:'stall',:'item','Tea',2000,1);
INSERT INTO payments(order_id,account_id,provider_payment_ref,amount_minor,status)
VALUES (:'ticket',:'account','original-payment',2000,'paid');
SELECT mark_ready(:'ticket','legacy');
