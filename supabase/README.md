# BOTO Election Platform — Supabase Setup Guide

## 1. Apply Database Migration
Run `supabase/migrations/20261204_001_boto_schema.sql` in your Supabase SQL Editor or via CLI:
```bash
supabase db push
```

## 2. Deploy Edge Functions & Set Server Secrets
Deploy both functions and set `BOTO_JWT_SECRET` (copied from **Project Settings → JWT Keys → Legacy JWT Secret**) plus `BOTO_KEY_PEPPER` (Supabase automatically injects `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`):
```bash
supabase functions deploy voter-auth --no-verify-jwt
supabase functions deploy provision-keys
supabase secrets set BOTO_JWT_SECRET="your-project-jwt-secret" BOTO_KEY_PEPPER="your-random-server-pepper"
```
> Note: `voter-auth` accepts unauthenticated QR/manual key requests (`--no-verify-jwt`) and issues a signed voter JWT on success. You can also create and deploy both functions directly in **Supabase Dashboard → Edge Functions → Deploy a new function → Via Editor**.

## 3. Assign Admin Role Claim
In Supabase SQL Editor, grant `app_metadata.role = 'admin'` to your administrator account created in Supabase Auth:
```sql
UPDATE auth.users
SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
WHERE email = 'admin@example.edu';
```

## 4. Client Credentials Boundary
- **Safe for `.env` / Secrets panel (Android) & `web-admin/.env`:**
  - `SUPABASE_URL` / `VITE_SUPABASE_URL`
  - `SUPABASE_ANON_KEY` / `VITE_SUPABASE_ANON_KEY`
- **Strictly Private (Supabase Edge Function Secrets ONLY):**
  - `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `BOTO_KEY_PEPPER`, and Postgres DB password.
