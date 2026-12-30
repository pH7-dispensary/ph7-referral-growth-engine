-- Prevent future public tables created by the existing migration owner from
-- inheriting direct Data API privileges. Existing tables/data are unchanged.
-- Migrations must still explicitly enable RLS on new public tables.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated;
