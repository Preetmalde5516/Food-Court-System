GRANT USAGE ON SCHEMA ordering TO :"payment_api";
GRANT EXECUTE ON FUNCTION ordering.payment_target(uuid),
    ordering.confirm_payment(uuid,text,text,bigint,text,text,text) TO :"payment_api";
