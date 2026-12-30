-- Supply three distinct, non-owner backend roles as psql variables.
\ir guest-grants.sql
\ir menu-grants.sql
\ir payment-grants.sql
\ir order-grants.sql
GRANT EXECUTE ON FUNCTION ordering.my_stalls() TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.record_result(uuid,text,text,bigint,text,text,text) TO :"payment_api";
