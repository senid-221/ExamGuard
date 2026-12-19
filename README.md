# ExamGuard
Multi-school online examination platform starter.

## Stack
- Web: React + TypeScript + Vite
- API: Node.js + Express + TypeScript
- Database: PostgreSQL (`database/schema.sql`)
- Exam security: Safe Exam Browser (SEB) integration foundation

## Run locally
Requires Node.js 20+ and PostgreSQL.

```bash
npm install
npm run dev
```

Web: http://localhost:5173
API health: http://localhost:4000/api/health

## Important
SEB is a secure exam client, not a guarantee that cheating is impossible. Exam access, timing, answer storage, scoring, and SEB verification must be enforced server-side. This starter is the initial foundation, not a production-ready examination service.

## Authentication and tenant isolation (implementation branch)

The API now includes email/password login, signed bearer access tokens, a `/api/auth/me` endpoint, role middleware, PostgreSQL connection pooling, and a tenant transaction helper.

Before running the API:
1. Copy `apps/api/.env.example` to `apps/api/.env` and set `DATABASE_URL`, `JWT_SECRET` (32+ random characters), and `WEB_ORIGIN`.
2. Apply `database/schema.sql`, then `database/migrations/002_tenant_row_level_security.sql` using a database administrator.
3. Grant your database login role membership in `examguard_app`; use that role in `DATABASE_URL`. The migration's auth lookup function is owned by a dedicated BYPASSRLS role and exposes only a single email lookup to the app role.
4. Create institution and user records through a trusted provisioning process, storing passwords with bcrypt. There is deliberately no public self-registration endpoint yet.

Tenant-scoped data access must run inside `withTenant(institutionId, ...)`. Obtain the institution ID only from the verified token, never from client-supplied query/body values. Platform-wide administration requires a separately audited privileged workflow and is not exposed by this initial auth slice.

This is an implementation branch, not a production security certification. Add automated tests, rate limiting, password reset/MFA, session revocation, provisioning, and a full authorization review before production.

### Student account workflow
- IT Teachers with the `it_teacher` role can create student accounts through `POST /api/students` using `sdmsCode` and `fullName`.
- SDMS codes are unique within each institution; students can use the SDMS code as their login identifier.
- A memorable temporary password is generated once and returned only in the creation response. Store it securely and hand it directly to the student.
- Students must change the temporary password before accessing protected endpoints using `POST /api/auth/change-password`.
- Apply `database/migrations/003_student_accounts.sql` after migration 002, then apply `database/migrations/004_unambiguous_student_login.sql`. SDMS codes are unique per institution; if the same code exists in multiple institutions, login is deliberately rejected rather than risking access to the wrong student's account. Provision IT Teacher accounts through a trusted administrator process.

### Exam timing and integrity controls
Apply `database/migrations/005_exam_timing_integrity_lockout.sql` after migrations 002–004.
- Exam duration is calculated from the server-recorded `exam_attempts.started_at` plus `examinations.duration_minutes`; the browser countdown is only a display.
- Student clients can report `tab_hidden`, `window_blur`, and `fullscreen_exit` to `POST /api/exam-security/attempts/:attemptId/violations`. The first event warns; the second voids the attempt and locks the student account for 60 minutes.
- `POST /api/exam-security/attempts/:attemptId/submit` submits an attempt. If the server deadline has passed, it records `auto_submitted` and applies the 60-minute lockout. Existing student bearer sessions are also denied while the lock is active.
- `apps/web/src/components/ExamGuardMonitor.tsx` provides a reusable timer and browser focus monitor for the exam-taking screen. It must be mounted by the exam attempt page with the server-issued attempt ID, start time, duration, and access token.
- Browser focus events are signals, not proof of cheating; they cannot reliably detect a student looking sideways or talking to another person. SEB or supervised webcam proctoring is needed for stronger controls.
