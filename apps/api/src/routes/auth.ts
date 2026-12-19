import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth, signAccessToken, type AuthUser } from '../auth.js';

export const authRouter = Router();
const loginSchema = z.object({
  identifier: z.string().trim().min(2).max(254),
  password: z.string().min(1).max(200)
});
authRouter.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_INPUT' });
    const result = await pool.query(
      `SELECT id, email, full_name, role, institution_id, password_hash, is_active, must_change_password
       FROM examguard_auth_user_by_email($1)`, [parsed.data.identifier]
    );
    const row = result.rows[0];
    const valid = row?.password_hash ? await bcrypt.compare(parsed.data.password, row.password_hash) : false;
    if (!row || !valid || !row.is_active) return res.status(401).json({ error: 'INVALID_CREDENTIALS' });
    const user: AuthUser = {
      id: row.id, email: row.email, fullName: row.full_name, role: row.role,
      institutionId: row.institution_id
    };
    const accessToken = signAccessToken(user);
    return res.json({
      accessToken, tokenType: 'Bearer', expiresIn: process.env.JWT_EXPIRES_IN ?? '8h',
      mustChangePassword: Boolean(row.must_change_password), user
    });
  } catch (error) { next(error); }
});
authRouter.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));
