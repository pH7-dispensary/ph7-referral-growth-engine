-- Metadata-only: run after every applied migration in isolated CI/staging and
-- after production deployment. Never reads application table contents.
DO $verify$
DECLARE
  t record;
  api_role text;
  p text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role AND NOT rolsuper AND NOT rolbypassrls) THEN
      RAISE EXCEPTION 'Missing or bypass-capable API role: %',api_role;
    END IF;
  END LOOP;
  FOR t IN
    SELECT c.oid,c.relname,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p')
  LOOP
    IF NOT t.relrowsecurity THEN RAISE EXCEPTION 'RLS disabled: public.%',t.relname; END IF;
    IF t.relforcerowsecurity THEN RAISE EXCEPTION 'Unexpected FORCE RLS: public.%',t.relname; END IF;
    IF EXISTS(SELECT 1 FROM pg_policy WHERE polrelid=t.oid) THEN
      RAISE EXCEPTION 'Unexpected policy on server-only table: public.%',t.relname;
    END IF;
    IF EXISTS(SELECT 1 FROM aclexplode(t.relacl) WHERE grantee=0)
      OR EXISTS(SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
                WHERE a.attrelid=t.oid AND a.attnum>0 AND NOT a.attisdropped AND acl.grantee=0) THEN
      RAISE EXCEPTION 'Unexpected PUBLIC privilege: public.%',t.relname;
    END IF;
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF pg_has_role(api_role,t.relowner,'MEMBER') THEN
        RAISE EXCEPTION 'API role inherits ownership: % / %',api_role,t.relname;
      END IF;
      FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        IF has_table_privilege(api_role,t.oid,p) THEN RAISE EXCEPTION 'Unexpected table privilege: % / % / %',api_role,t.relname,p; END IF;
      END LOOP;
      FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
        IF has_any_column_privilege(api_role,t.oid,p) THEN RAISE EXCEPTION 'Unexpected column privilege: % / % / %',api_role,t.relname,p; END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END;
$verify$;
