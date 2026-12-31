GRANT USAGE ON SCHEMA ordering TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.checkout_methods(uuid,uuid,text,text,jsonb),
    ordering.order_method(uuid,uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.begin_visit(uuid,text,text), ordering.menu(uuid),
    ordering.cart(uuid), ordering.set_line(uuid,uuid,integer,bigint,text),
    ordering.submit(uuid,uuid), ordering.history(uuid), ordering.retry(uuid,uuid),
    ordering.cart_currency(uuid), ordering.cart_details(uuid), ordering.clear_cart(uuid),
    ordering.inbox(uuid), ordering.read_notification(uuid,uuid), ordering.visit_orders(uuid,uuid,uuid),
    ordering.visit_payments(uuid,uuid), ordering.qr_context(uuid),
    ordering.current_visit(uuid), ordering.end_visit(uuid), ordering.qr_stalls(uuid),
    ordering.checkout_contact(uuid,uuid,text,text), ordering.storefronts(uuid),
    ordering.choose_service(uuid,uuid,text), ordering.guest_service(uuid,uuid)
    TO :"guest_api";

GRANT EXECUTE ON FUNCTION ordering.variant(uuid,uuid,integer,bigint,text,text),ordering.variants(uuid),ordering.options(uuid),ordering.scoped_diet(uuid,uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.waits(uuid),ordering.durations(uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.display_token(uuid,uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.hours(uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.addons(uuid),ordering.basket(uuid),ordering.configure(uuid,uuid,int,bigint,text,text,jsonb,text,uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.review(uuid,uuid,uuid,int,text),ordering.ratings(uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.translations(uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.revision(uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.party(uuid,text,text,uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.submitted(uuid,uuid) TO :"guest_api";
REVOKE EXECUTE ON FUNCTION ordering.diet(uuid) FROM :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.ticket_wait(uuid) TO :"guest_api";
GRANT EXECUTE ON FUNCTION ordering.catalog(uuid,uuid) TO :"guest_api";
