GRANT USAGE ON SCHEMA ordering TO :"owner_api";
GRANT EXECUTE ON FUNCTION ordering.menu_stalls(), ordering.owner_menu(), ordering.categories(),
    ordering.save_category(uuid,text,text), ordering.remove_category(uuid,text),
    ordering.save_item(uuid,uuid,text,text,text,bigint,boolean) TO :"owner_api";
