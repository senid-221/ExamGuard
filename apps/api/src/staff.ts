import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { requireAuth, requireRoles } from './auth.js';
import { withTenant } from './db.js';

export const staffRouter = Router();
const staffSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254)
});

staffRouter.get('/', requireAuth, requireRoles('institution_admin', 'it_teacher'), async (req, res, next) => {
  try {
    const institutionId = req.user!.institutionId!;
    const visibleRole = req.user!.role === 'institution_admin' ? 'it_teacher' : 'teacher';
    const result = await withTenant(institutionId, client => client.query(
      `SELECT id, full_name AS "fullName", email, role, is_active AS "isActive", created_at AS "createdAt"
       FROM users WHERE institution_id = $1 AND role::text = $2 ORDER BY full_name`,
      [institutionId, visibleRole]
    ));
    const counts = await withTenant(institutionId, client => client.query(
      `SELECT role::text AS role, count(*)::int AS count FROM users
       WHERE institution_id = $1 GROUP BY role`, [institutionId]
    ));
    return res.json({ staff: result.rows, counts: Object.fromEntries(counts.rows.map(row => [row.role, row.count])) });
  } catch (error) { next(error); }
});

staffRouter.post('/', requireAuth, requireRoles('institution_admin', 'it_teacher'), async (req, res, next) => {
  try {
    const parsed = staffSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_INPUT', details: parsed.error.flatten() });
    const institutionId = req.user!.institutionId!;
    const role = req.user!.role === 'institution_admin' ? 'it_teacher' : 'teacher';
    const temporaryPassword = randomBytes(9).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const created = await withTenant(institutionId, async client => {
      const result = await client.query(
        `INSERT INTO users (institution_id, email, full_name, role, password_hash, is_active, must_change_password)
         VALUES ($1, $2, $3, $4, $5, true, true)
         RETURNING id, full_name AS "fullName", email, role, must_change_password AS "mustChangePassword", created_at AS "createdAt"`,
        [institutionId, parsed.data.email.toLowerCase(), parsed.data.fullName, role, passwordHash]
      );
      await client.query(
        `INSERT INTO audit_events (institution_id, actor_id, event_type, target_type, target_id, metadata)
         VALUES ($1, $2, $3, 'user', $4, $5::jsonb)`,
        [institutionId, req.user!.id, role + '.account.created', result.rows[0].id, JSON.stringify({ email: parsed.data.email.toLowerCase(), role })]
      );
      return result.rows[0];
    });
    return res.status(201).json({
      message: 'Account created. Copy the temporary password now; it will not be shown again.',
      staff: created, credentials: { email: created.email, temporaryPassword }, passwordShownOnce: true
    });
  } catch (error: any) {
    if (error?.code === '23505') return res.status(409).json({ error: 'EMAIL_ALREADY_IN_USE', message: 'This email address is already in use.' });
    next(error);
  }
});
