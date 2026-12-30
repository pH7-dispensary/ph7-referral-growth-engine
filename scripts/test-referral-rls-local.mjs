// Synthetic, in-memory PostgreSQL only (PGlite). No production credentials,
// network requests or patient data. Run from the repository root with
// @electric-sql/pglite@0.6.4 installed locally or in a temporary test harness.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFile, readdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const root = process.argv[2] ?? process.cwd();
const read = (p) => readFile(root + '/' + p, 'utf8');
const db = await PGlite.create({ extensions: { pgcrypto } });
let checks = 0;
const pass = (label) => { checks++; console.log('PASS ' + label); };
const migration = await read('db/migrations/0007_referral_rls_hardening.sql');
const verify = await read('scripts/verify-referral-rls.sql');
const deny = async (sql) => {
  await assert.rejects(db.exec(sql), (err) => err.code === '42501');
};
try {
  await db.exec(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE referral_test_owner NOLOGIN; CREATE ROLE inherited_api NOLOGIN;
    CREATE EXTENSION pgcrypto; GRANT USAGE, CREATE ON SCHEMA public TO referral_test_owner;
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    SET ROLE referral_test_owner;`);
  for (const file of (await readdir(root+'/db/migrations')).sort()) {
    if (/^000[1-6]_.*\.sql$/.test(file)) await db.exec(await read('db/migrations/'+file));
  }
  await db.exec(`GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public TO anon, authenticated;
    GRANT SELECT ON public.referral_users TO PUBLIC;
    GRANT SELECT (email_hash), UPDATE (email_hash) ON public.referral_users TO anon;
    INSERT INTO public.referral_users(patient_reference,email_hash) VALUES ('test-rls-a','synthetic-hash-a'),('test-rls-b','synthetic-hash-b');`);
  await db.exec('RESET ROLE; GRANT inherited_api TO anon; SET ROLE referral_test_owner; GRANT SELECT ON referral_users TO inherited_api;');
  await assert.rejects(db.exec(migration), /Residual table privilege/);
  const before = await db.query("SELECT relrowsecurity FROM pg_class WHERE oid='public.referral_users'::regclass");
  assert.equal(before.rows[0].relrowsecurity,false);
  pass('inherited grant rejects atomically without partial DDL');
  await db.exec('REVOKE SELECT ON referral_users FROM inherited_api;');
  await db.exec('CREATE TABLE unexpected_public_table(id int);');
  await assert.rejects(db.exec(migration), /Unexpected public table inventory/);
  await db.exec('DROP TABLE unexpected_public_table;');
  pass('unknown table blocks scope expansion');
  await db.exec(migration);
  await db.exec(migration);
  await db.exec(verify);
  pass('17 tables hardened; repeated migration and metadata guard succeed');
  const catalog = await db.query("SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p') ORDER BY relname");
  assert.equal(catalog.rows.length,17);
  await db.exec('RESET ROLE;');
  for (const role of ['anon','authenticated']) {
    await db.exec('SET ROLE '+role);
    for (const {relname} of catalog.rows) {
      const table = 'public.'+relname;
      await deny('SELECT * FROM '+table+' LIMIT 0');
      await deny('INSERT INTO '+table+' DEFAULT VALUES');
      await deny('DELETE FROM '+table+' WHERE false');
    }
    await deny("UPDATE public.referral_users SET email_hash='bad' WHERE false");
    await deny('SELECT email_hash FROM public.referral_users');
    await db.exec('RESET ROLE;');
    pass(role+' direct SELECT, INSERT, UPDATE, DELETE denied; all table/column privileges checked');
  }
  await db.exec('SET ROLE referral_test_owner;');
  const data = await db.query("SELECT count(*)::int AS count FROM referral_users WHERE patient_reference LIKE 'test-rls-%'");
  assert.equal(data.rows[0].count,2);
  await db.exec("UPDATE referral_users SET email_hash='updated-synthetic-hash' WHERE patient_reference='test-rls-a';");
  pass('non-superuser table-owner backend reads/writes preserved, existing rows retained');
  // Defence in depth: simulate a future accidental CRUD grant, then verify RLS
  // rejects direct access even with ACLs. These grants are local-only and revoked.
  await db.exec('GRANT SELECT, INSERT, UPDATE, DELETE ON referral_users TO authenticated; RESET ROLE; SET ROLE authenticated;');
  const visible = await db.query('SELECT count(*)::int AS count FROM referral_users');
  assert.equal(visible.rows[0].count,0);
  await deny("INSERT INTO referral_users(patient_reference) VALUES ('test-rls-forbidden')");
  const u = await db.query("UPDATE referral_users SET email_hash='forbidden' RETURNING id");
  const d = await db.query('DELETE FROM referral_users RETURNING id');
  assert.equal(u.rows.length,0); assert.equal(d.rows.length,0);
  await db.exec('RESET ROLE; SET ROLE referral_test_owner;');
  await assert.rejects(db.exec(verify), /Unexpected table privilege/);
  await db.exec('REVOKE ALL ON referral_users FROM authenticated;');
  pass('RLS independently denies all rows and writes even if ACL mistakenly granted; guard detects grant');
  await db.exec('CREATE TABLE future_unprotected_table(id int);');
  await assert.rejects(db.exec(verify), /RLS disabled/);
  await db.exec('DROP TABLE future_unprotected_table;');
  pass('future unprotected table fails guard');
  await db.exec(await read('scripts/postgres-integration.sql'));
  pass('existing rollback-only integrity suite: attribution, lifecycle, event, ledger, payout');
  await db.exec(verify);
  pass('final metadata guard');
  await db.exec('RESET ROLE;');
  await db.exec('CREATE ROLE service_role NOLOGIN; ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon, authenticated, service_role;');
  await db.exec(await read('db/migrations/0008_referral_default_table_privileges.sql'));
  await db.exec('CREATE TABLE public.future_acl_test(id int); ALTER TABLE public.future_acl_test ENABLE ROW LEVEL SECURITY;');
  for (const role of ['anon','authenticated','service_role','postgres']) {
    const r = await db.query("SELECT has_table_privilege($1,'public.future_acl_test','SELECT') AS allowed", [role]);
    assert.equal(r.rows[0].allowed, ['service_role','postgres'].includes(role));
  }
  await db.exec('DROP TABLE public.future_acl_test;');
  pass('future postgres-owned tables deny API roles while preserving service/owner defaults');
  for (const file of (await readdir(root+'/db/migrations')).sort()) {
    if (/^\d{4}_.*\.sql$/.test(file) && Number(file.slice(0,4)) > 8) {
      await db.exec(await read('db/migrations/'+file));
      await db.exec(verify);
    }
  }
  pass('subsequent migrations must pass the RLS catalog guard');
  console.log('TOTAL '+checks+' test groups passed; local synthetic only');
} finally { await db.close(); }
