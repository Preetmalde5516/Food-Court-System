GRANT USAGE ON SCHEMA ordering TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.pickup_contact(uuid), ordering.ticket_phone(uuid) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.stall_sales(uuid,date) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.collect_counter(uuid,text), ordering.order_method(uuid,uuid) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.owner_service(uuid), ordering.owner_orders(), ordering.advance(uuid,text),
    ordering.stall_tickets(uuid,uuid,text[],integer,integer) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.display_token(uuid,uuid) TO :"owner_api";
