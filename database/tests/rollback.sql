DO $$
BEGIN
    IF to_regnamespace('ordering') IS NOT NULL OR to_regclass('foodcourt.cart_lines') IS NOT NULL
        OR EXISTS (SELECT FROM information_schema.columns WHERE table_schema='foodcourt'
                   AND table_name='visits' AND column_name='expires_at')
        OR (SELECT count(*) FROM foodcourt.ready_notifications)<>1
    THEN RAISE EXCEPTION 'Rollback did not restore 001'; END IF;
END $$;
