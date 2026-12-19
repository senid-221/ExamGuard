import { randomInt } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { requireAuth, requireRoles } from './auth.js';
import { withTenant } from './db.js';

export const studentsRouter = Router();
const createStudentSchema = z.object({
  sdmsCode: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9._/-]+$/),
  fullName: z.string().trim().min(2).max(160)
});
const words = ['Mango','River','Cloud','Tiger','Maple','Lemon','Sunny','Green','Cedar','Coral','Panda','Robin'];
function generateTemporaryPassword() {
  const first = words[randomInt(words.length)];
  let second = words[randomInt(words.length)];
  while (second === first) second = words[randomInt(words.length)];
  return `${first}${second}${randomInt(1000, 10000)}`;
}

studentsRouter.post(
  '/',
  requireAuth,
  requireRoles('it_teacher'),
  async (req, res, next) => {
    try {
      const parsed = createStudentSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'INVALID_INPUT', details: parsed.error.flatten() });
      const institutionId = req.user!.institutionId!;
      const sdmsCode = parsed.data.sdmsCode.toUpperCase();
      const temporaryPassword = generateTemporaryPassword();
      const passwordHash = await bcrypt.hash(temporaryPassword, 12);
      const student = await withTenant(institutionId, async (client) => {
        const result = await client.query(
          `INSERT INTO users (institution_id, email, sdms_code, full_name, role, password_hash, must_change_password)
           VALUES ($1, NULL, $2, $3, 'student', $4, true)
           RETURNING id, sdms_code, full_name, role, institution_id, must_change_password, created_at`,
          [institutionId, sdmsCode, parsed.data.fullName, passwordHash]
        );
        await client.query(
          `INSERT INTO audit_events (institution_id, actor_id, event_type, target_type, target_id, metadata)
           VALUES ($1, $2, 'student.account.created', 'user', $3, $4::jsonb)`,
          [institutionId, req.user!.id, result.rows[0].id, JSON.stringify({ sdmsCode })]
        );
        return result.rows[0];
      });
      return res.status(201).json({
        message: 'Student account created. Copy the temporary password now; it will not be shown again.',
        student,
        credentials: { sdmsCode: student.sdms_code, temporaryPassword },
        passwordShownOnce: true
      });
    } catch (error: any) {
      if (error?.code === '23505') return res.status(409).json({ error: 'SDMS_CODE_ALREADY_EXISTS' });
      next(error);
    }
  }
);
