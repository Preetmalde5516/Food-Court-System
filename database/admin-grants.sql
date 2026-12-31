-- Scoped directory functions only. No customer, menu, order or payment access.
GRANT EXECUTE ON FUNCTION ordering.request_key_change(text,uuid,text) TO :"admin_api";
GRANT USAGE ON SCHEMA ordering TO :"admin_api";
GRANT EXECUTE ON FUNCTION ordering.court_directory(text),
    ordering.manage_court(text,text,uuid,text) TO :"admin_api";
