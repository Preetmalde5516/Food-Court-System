GRANT USAGE ON SCHEMA ordering TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.change_owner_key(text,text) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.claim_slot(text,text), ordering.owner_logo(uuid), ordering.save_logo(uuid,text) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.menu_stalls(), ordering.owner_menu(), ordering.categories(),
    ordering.save_category(uuid,text,text), ordering.remove_category(uuid,text),
    ordering.save_item(uuid,uuid,text,text,text,bigint,boolean) TO :"owner_api";

GRANT EXECUTE ON FUNCTION ordering.scoped_diet(uuid,uuid),ordering.classify(uuid,jsonb) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.kitchen(uuid,jsonb),ordering.item_time(uuid,int) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.extras(uuid,jsonb) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.feedback(),ordering.respond(uuid,text) TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.translate_item(uuid,jsonb) TO :"owner_api";
REVOKE EXECUTE ON FUNCTION ordering.diet(uuid) FROM :"owner_api";
