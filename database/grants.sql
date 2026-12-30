-- Supply three distinct, non-owner backend roles as psql variables.
\ir guest-grants.sql
\ir menu-grants.sql
GRANT USAGE ON SCHEMA ordering TO :"payment_api";
GRANT EXECUTE ON FUNCTION ordering.my_stalls(), ordering.owner_orders(),
    ordering.advance(uuid,text) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.payment_target(uuid),
    ordering.record_result(uuid,text,text,bigint,text,text,text) TO :"payment_api";
