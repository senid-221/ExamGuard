# Provision the first ExamGuard Platform Admin

The first Platform Admin must be created directly by an authorized database owner. There is deliberately no public API for creating a `platform_admin` account.

1. Open the production PostgreSQL database in the Neon SQL editor.
2. Replace the example email, full name, and temporary password in the statement below with the administrator's details. Use a unique, strong temporary password and do not share it in chat or commit it to Git.
3. Run the statement once. The password is stored as a bcrypt hash using pgcrypto.
4. The administrator must change the temporary password at first sign-in.

```sql
INSERT INTO public.users (
  institution_id,
  email,
  full_name,
  role,
  password_hash,
  is_active,
  must_change_password
)
VALUES (
  NULL,
  lower('admin@example.com'),
  'ExamGuard Platform Administrator',
  'platform_admin',
  crypt('REPLACE-WITH-A-STRONG-ONE-TIME-PASSWORD', gen_salt('bf', 12)),
  true,
  true
);
```

The database migration that introduces institution approval creates narrowly scoped `SECURITY DEFINER` functions for platform-wide operations. The runtime database role must be a member of `examguard_app`, as required by the existing tenant-security migrations. Do not grant the web application direct cross-tenant table access or give its login role `BYPASSRLS`.

Apply database migrations in numeric order before deploying the API changes.

## Separate platform database login

The migration creates the `examguard_platform_app` group role. Create a dedicated login for it in the Neon SQL editor (choose a strong password locally):

```sql
CREATE ROLE examguard_platform_runtime LOGIN PASSWORD 'REPLACE-WITH-A-STRONG-DATABASE-PASSWORD';
GRANT examguard_platform_app TO examguard_platform_runtime;
```

Set Hostinger's `PLATFORM_DATABASE_URL` to the connection string for `examguard_platform_runtime`. Keep the existing `DATABASE_URL` on the ordinary `examguard_app`-member login. The platform runtime login receives execute-only access to approved platform functions; it does not receive direct cross-tenant table access or `BYPASSRLS`.

Apply database migrations in numeric order before deploying the API. Keep both connection strings private and never commit them to Git.
