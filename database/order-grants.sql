GRANT USAGE ON SCHEMA ordering TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.owner_service(uuid), ordering.owner_orders(), ordering.advance(uuid,text),
    ordering.stall_tickets(uuid,uuid,text[],integer,integer) TO :"owner_api";
