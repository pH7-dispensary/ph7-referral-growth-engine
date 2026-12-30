# Referral database access boundary

The referral service uses a server-only PostgreSQL connection. Its application sessions and signed hand-offs enforce access; browser/API roles are not intended to access database tables directly.

Migrations 0007 and 0008 enforce RLS with no client policies, revoke direct and independent column grants for PUBLIC, anon and authenticated, and remove the postgres migration owner's public-table default grants to those roles. The existing trusted owner and service role are preserved. Do not enable FORCE RLS for the current server role without first testing a redesigned database role model.

## Release gate

- Use an isolated disposable PostgreSQL environment with synthetic data. Never point tests at production.
- Run the RLS regression workflow and existing domain/database checks before merging migrations.
- For each new public table, enable RLS in the migration itself, avoid unapproved policies/grants, and run the catalog guard after applying the migration. Add explicit tests for any new authorisation surface.
- Run `npx tsx scripts/verify-referral-rls.ts` with the existing approved database configuration only when the intended database has been confirmed. The new verifier reads catalog metadata only.
- Do not replay historic migrations on a live database. Apply pending files in order; verify their ledger/deployment history first. These two migrations are forward-only hardening. Never turn off RLS or restore public grants to recover from a runtime issue; fix the trusted server role or application authorisation path instead.
- Re-run the Supabase Security Advisor after deployment and review remaining findings.

The synthetic test harness uses PGlite. No patient records, production credentials or external application calls are required. The GitHub workflow may be made a required branch check by the repository administrator.
