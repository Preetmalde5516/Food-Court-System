BEGIN;
SET LOCAL search_path=foodcourt,pg_catalog,pg_temp;

ALTER TABLE menu_items ADD translations jsonb NOT NULL DEFAULT '{}';
CREATE FUNCTION ordering.translate_item(item uuid,labels jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 UPDATE menu_items SET translations=labels WHERE id=item AND stall_id IN(SELECT ordering.my_stalls())
$$;
CREATE FUNCTION ordering.translations(token uuid) RETURNS TABLE(id uuid,translations jsonb)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,foodcourt,pg_temp AS $$
 SELECT m.id,m.translations FROM ordering.menu(token) a JOIN menu_items m ON m.id=a.item_id
$$;
REVOKE ALL ON FUNCTION ordering.translate_item(uuid,jsonb),ordering.translations(uuid) FROM PUBLIC;
COMMIT;
