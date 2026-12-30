GRANT USAGE ON SCHEMA ordering TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.owner_orders(), ordering.advance(uuid,text) TO :"owner_api";
