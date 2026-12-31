GRANT USAGE ON SCHEMA ordering TO :"worker_api";
GRANT EXECUTE ON FUNCTION ordering.claim_pickup(), ordering.finish_pickup(uuid,uuid,text) TO :"worker_api";
GRANT EXECUTE ON FUNCTION ordering.delivery_token(uuid,uuid) TO :"worker_api";
