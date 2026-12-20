import { randomBytes, randomInt } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool, platformPool } from './db.js';
import { requireAuth, requireRoles } from './auth.js';

export const institutionsRouter = Router();

const registrationSchema = z.object({
  institutionName: z.string().trim().min(2).max(180),
  contactName: z.string().trim().min(2).max(160),
  contactEmail: z.string().trim().email().max(254),
  contactPhone: z.string().trim().min(7).max(30),
  address: z.string().trim().min(3).max(240)
});

const institutionIdSchema = z.string().uuid();

const approvalSchema = z.object({
  adminFullName: z.string().trim().min(2).max(160),
  adminEmail: z.string().trim().email().max(254)
});

const rejectionSchema = z.object({
  reviewNote: z.string().trim().min(5).max(1000)
});

function createTemporaryPassword() {
  return randomBytes(12).toString('base64url');
}
function createSlug(name: string) {
  const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'institution';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

// Public application: an institution is never activated by self-registration.
institutionsRouter.post('/register', async (req, res, next) => {
  try {
    const parsed = registrationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_INPUT', details: parsed.error.flatten() });
    const data = parsed.data;
    const result = await pool.query(
      'SELECT examguard_register_institution($1,$2,$3,$4,$5,$6) AS institution',
      [data.institutionName, createSlug(data.institutionName), data.contactName, data.contactEmail, data.contactPhone, data.address]
    );
    return res.status(201).json({
      message: 'Registration received. Your institution will be reviewed by the ExamGuard administrator.',
      institution: result.rows[0].institution
    });
  } catch (error: any) {
    if (error?.code === '23505') return res.status(409).json({ error: 'INSTITUTION_ALREADY_REGISTERED' });
    next(error);
  }
});

// All platform-wide reads and decisions require a signed-in Platform Admin.
institutionsRouter.get('/admin', requireAuth, requireRoles('platform_admin'), async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : null;
    const allowed = ['pending', 'active', 'suspended', 'rejected'];
    if (status && !allowed.includes(status)) return res.status(400).json({ error: 'INVALID_STATUS_FILTER' });
    if (!platformPool) return res.status(503).json({ error: 'PLATFORM_ADMIN_DATABASE_NOT_CONFIGURED' });
    const result = await platformPool.query(
      'SELECT examguard_platform_list_institutions($1,$2) AS institutions',
      [req.user!.id, status]
    );
    return res.json({ institutions: result.rows[0].institutions });
  } catch (error) { next(error); }
});

institutionsRouter.post('/admin/:institutionId/approve', requireAuth, requireRoles('platform_admin'), async (req, res, next) => {
  try {
    const institutionId = institutionIdSchema.safeParse(req.params.institutionId);
    if (!institutionId.success) return res.status(400).json({ error: 'INVALID_INSTITUTION_ID' });
    const parsed = approvalSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_INPUT', details: parsed.error.flatten() });
    if (!platformPool) return res.status(503).json({ error: 'PLATFORM_ADMIN_DATABASE_NOT_CONFIGURED' });
    const temporaryPassword = createTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    const result = await platformPool.query(
      'SELECT examguard_platform_approve_institution($1,$2,$3,$4,$5) AS approval',
      [req.user!.id, institutionId.data, parsed.data.adminFullName, parsed.data.adminEmail.toLowerCase(), passwordHash]
    );
    return res.json({
      message: 'Institution approved and Institution Admin account created.',
      approval: result.rows[0].approval,
      credentials: { temporaryPassword },
      passwordShownOnce: true
    });
  } catch (error: any) {
    if (error?.code === '23505') return res.status(409).json({ error: 'ADMIN_EMAIL_ALREADY_IN_USE' });
    if (error?.code === 'P0002') return res.status(404).json({ error: 'INSTITUTION_NOT_FOUND' });
    if (error?.code === '22023') return res.status(409).json({ error: 'INSTITUTION_NOT_PENDING' });
    if (error?.code === '42501') return res.status(403).json({ error: 'PLATFORM_ADMIN_REQUIRED' });
    next(error);
  }
});

institutionsRouter.post('/admin/:institutionId/reject', requireAuth, requireRoles('platform_admin'), async (req, res, next) => {
  try {
    const institutionId = institutionIdSchema.safeParse(req.params.institutionId);
    if (!institutionId.success) return res.status(400).json({ error: 'INVALID_INSTITUTION_ID' });
    const parsed = rejectionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_INPUT', details: parsed.error.flatten() });
    if (!platformPool) return res.status(503).json({ error: 'PLATFORM_ADMIN_DATABASE_NOT_CONFIGURED' });
    const result = await platformPool.query(
      'SELECT examguard_platform_reject_institution($1,$2,$3) AS institution',
      [req.user!.id, institutionId.data, parsed.data.reviewNote]
    );
    return res.json({ message: 'Institution registration rejected.', institution: result.rows[0].institution });
  } catch (error: any) {
    if (error?.code === 'P0002') return res.status(404).json({ error: 'INSTITUTION_NOT_FOUND_OR_NOT_PENDING' });
    if (error?.code === '42501') return res.status(403).json({ error: 'PLATFORM_ADMIN_REQUIRED' });
    next(error);
  }
});
