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
