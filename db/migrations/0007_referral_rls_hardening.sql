-- Referral Engine only. Do not deploy until live Advisor, catalog, runtime
-- role, project reference and isolated staging have been verified.
-- This single DO block is atomic. No data, constraints or triggers change.
-- The app uses a trusted direct PostgreSQL connection, not Supabase client
-- identities. No patient/clinician/admin database policy is appropriate for
-- API roles: application sessions and signed service endpoints enforce access.
DO $migration$
DECLARE
  expected constant text[] := ARRAY[
    'admin_audit_log','admin_users','campaigns','fraud_flags',
    'invitation_request_nonces','payout_accounts','payout_requests',
    'programme_settings','referral_attributions','referral_auth_sessions',
    'referral_codes','referral_events','referral_handoff_nonces','referral_users',
    'referrals','reward_ledger','webhook_events'
  ];
  actual text[];
  tbl text;
  cols text;
  api_role text;
  privilege_name text;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '60s', true);
  SELECT array_agg(c.relname::text ORDER BY c.relname::text) INTO actual
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p');
  IF actual IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'Unexpected public table inventory; reconcile live schema before applying';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY(expected)
  ) THEN
    RAISE EXCEPTION 'Unexpected existing RLS policies; review dependencies before applying';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname=ANY(expected) AND c.relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'Unexpected FORCE RLS; review runtime authorization before applying';
  END IF;
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=api_role AND NOT rolsuper AND NOT rolbypassrls) THEN
      RAISE EXCEPTION 'Missing or privileged API role: %', api_role;
    END IF;
  END LOOP;

  FOREACH tbl IN ARRAY expected LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated', tbl);

    -- Table-level revocation does not remove independently granted column ACLs.
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO cols
      FROM pg_attribute a WHERE a.attrelid=to_regclass(format('public.%I',tbl))
      AND a.attnum>0 AND NOT a.attisdropped;
    IF cols IS NOT NULL THEN
      EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated', cols, tbl);
    END IF;

    -- Refuse to commit if an API role inherits access indirectly.
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
      IF pg_has_role(api_role, (
        SELECT relowner FROM pg_class WHERE oid=to_regclass(format('public.%I',tbl))
      ), 'MEMBER') THEN
        RAISE EXCEPTION 'API role inherits table ownership: % / %', api_role, tbl;
      END IF;
      FOREACH privilege_name IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
        IF has_table_privilege(api_role, format('public.%I',tbl), privilege_name) THEN
          RAISE EXCEPTION 'Residual table privilege: % / % / %', api_role,tbl,privilege_name;
        END IF;
      END LOOP;
      FOREACH privilege_name IN ARRAY ARRAY['SELECT','INSERT','UPDATE','REFERENCES'] LOOP
        IF has_any_column_privilege(api_role, format('public.%I',tbl), privilege_name) THEN
          RAISE EXCEPTION 'Residual column privilege: % / % / %', api_role,tbl,privilege_name;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END;
$migration$;
