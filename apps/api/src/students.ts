import { randomInt, createCipheriv, createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { requireAuth, requireRoles } from './auth.js';
import { withTenant } from './db.js';

export const studentsRouter = Router();
const createStudentSchema = z.object({
  classId: z.string().uuid(),
  sdmsCode: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9._/-]+$/),
  fullName: z.string().trim().min(2).max(160),
  identityPhotoDataUrl: z.string().max(2_000_000),
  identityConsent: z.literal(true)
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
      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(parsed.data.identityPhotoDataUrl);
      if (!match) return res.status(400).json({ error: 'INVALID_IDENTITY_PHOTO', message: 'Upload a JPEG, PNG or WebP student photo.' });
      const photo = Buffer.from(match[2], 'base64');
      if (photo.length < 1_000 || photo.length > 1_400_000) return res.status(413).json({ error: 'IDENTITY_PHOTO_SIZE_INVALID' });
      const encryptionKey = process.env.IDENTITY_ENCRYPTION_KEY;
      if (!encryptionKey || !/^[a-fA-F0-9]{64}$/.test(encryptionKey)) throw new Error('IDENTITY_ENCRYPTION_KEY must be configured as 64 hexadecimal characters.');
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', Buffer.from(encryptionKey, 'hex'), iv);
      const encryptedPhoto = Buffer.concat([cipher.update(photo), cipher.final()]);
      const authTag = cipher.getAuthTag();
      const photoSha256 = createHash('sha256').update(photo).digest('hex');
      const sdmsCode = parsed.data.sdmsCode.toUpperCase();
      const temporaryPassword = generateTemporaryPassword();
      const passwordHash = await bcrypt.hash(temporaryPassword, 12);
      const student = await withTenant(institutionId, async (client) => {
        const classResult = await client.query('SELECT id FROM institution_classes WHERE id = $1 AND institution_id = $2 AND parent_id IS NOT NULL', [parsed.data.classId, institutionId]);
        if (!classResult.rowCount) throw Object.assign(new Error('Choose a valid Sub-class.'), { status: 400 });
        const result = await client.query(
          `INSERT INTO users (institution_id, email, sdms_code, full_name, role, password_hash, must_change_password, class_id)
           VALUES ($1, NULL, $2, $3, 'student', $4, true, $5)
           RETURNING id, sdms_code, full_name, role, institution_id, must_change_password, created_at`,
          [institutionId, sdmsCode, parsed.data.fullName, passwordHash, parsed.data.classId]
        );
        await client.query(
          `INSERT INTO student_identity_photos (student_id, institution_id, encrypted_photo, iv, auth_tag, mime_type, photo_sha256, consent_recorded_at)\n           VALUES ($1,$2,$3,$4,$5,$6,$7,now())`,
          [result.rows[0].id, institutionId, encryptedPhoto, iv, authTag, match[1], photoSha256]
        );
        await client.query(
          `INSERT INTO audit_events (institution_id, actor_id, event_type, target_type, target_id, metadata)
           VALUES ($1, $2, 'student.account.created', 'user', $3, $4::jsonb)`,
          [institutionId, req.user!.id, result.rows[0].id, JSON.stringify({ sdmsCode, identityPhotoCaptured: true, photoSha256 })]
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
      if (error?.status === 400) return res.status(400).json({ error: 'INVALID_CLASS', message: error.message });
      if (error?.code === '23505') return res.status(409).json({ error: 'SDMS_CODE_ALREADY_EXISTS' });
      next(error);
    }
  }
);
