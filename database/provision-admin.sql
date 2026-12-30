-- Run in a private psql session as the database operator, not an application login.
-- Example: \set court_id '...'
--          \i database/provision-admin.sql
\set ON_ERROR_STOP on
WITH credential AS MATERIALIZED (
    SELECT 'admin_' || translate(rtrim(encode(uuid_send(gen_random_uuid()) ||
        uuid_send(gen_random_uuid()), 'base64'), '='), '+/', '-_') AS secret
), issued AS (
    INSERT INTO foodcourt.court_admins(key_hash,court_id)
    SELECT encode(sha256(convert_to(secret,'UTF8')),'hex'), :'court_id'::uuid
    FROM credential RETURNING court_id
)
SELECT issued.court_id, credential.secret AS save_this_admin_key
FROM credential CROSS JOIN issued;
