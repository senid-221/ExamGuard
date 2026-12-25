import { Router } from 'express';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { pool, platformPool, withTenant } from './db.js';
import { requireAuth, requireRoles } from './auth.js';

export const kioskRouter = Router();

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const admin = [requireAuth, requireRoles('platform_admin')];

type PlatformInstitution = { id?: string; institution_id?: string; name?: string; [key: string]: unknown };
type KioskDevice = { id: string; institution_id: string; device_token_hash: string };

function signLease(deviceTokenHash: string, claims: Record<string, unknown>) {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', deviceTokenHash).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

async function listPlatformInstitutions(actorId: string): Promise<PlatformInstitution[]> {
  if (!platformPool) throw new Error('PLATFORM_ADMIN_DATABASE_NOT_CONFIGURED');
  const result = await platformPool.query(
    'SELECT examguard_platform_list_institutions($1,$2) AS institutions',
    [actorId, 'active']
  );
  const value = result.rows[0]?.institutions;
  if (Array.isArray(value)) return value as PlatformInstitution[];
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed as PlatformInstitution[] : [];
    } catch {
      return [];
    }
  }
  return [];
}

function institutionIdOf(value: PlatformInstitution): string | null {
  const id = value.id ?? value.institution_id;
  return typeof id === 'string' ? id : null;
}

async function requirePlatformInstitution(actorId: string, institutionId: string) {
  const institutions = await listPlatformInstitutions(actorId);
  if (!institutions.some((institution) => institutionIdOf(institution) === institutionId)) {
    const error = new Error('INSTITUTION_NOT_AVAILABLE_TO_PLATFORM_ADMIN');
    (error as Error & { status?: number }).status = 404;
    throw error;
  }
}

async function findDeviceInstitution(actorId: string, deviceId: string): Promise<string | null> {
  const institutions = await listPlatformInstitutions(actorId);
  for (const institution of institutions) {
    const institutionId = institutionIdOf(institution);
    if (!institutionId) continue;
    const found = await withTenant(institutionId, (client) => client.query(
      'SELECT id FROM kiosk_devices WHERE id=$1 AND institution_id=$2',
      [deviceId, institutionId]
    ));
    if (found.rowCount) return institutionId;
  }
  return null;
}

async function finalizeExpiredAttempt(
  client: import('pg').PoolClient,
  institutionId: string,
  attemptId: string,
  studentId: string
) {
  const found = await client.query(
    `SELECT a.id,a.status,a.started_at,e.duration_minutes
     FROM exam_attempts a
     JOIN examinations e ON e.id=a.exam_id AND e.institution_id=a.institution_id
     WHERE a.id=$1 AND a.institution_id=$2 AND a.student_id=$3
     FOR UPDATE OF a`,
    [attemptId, institutionId, studentId]
  );
  const attempt = found.rows[0];
  if (!attempt) return { exists: false, expired: true, status: 'missing' as const };

  const deadline = new Date(
    new Date(attempt.started_at).getTime() + Number(attempt.duration_minutes) * 60_000
  );
  if (attempt.status === 'in_progress' && Date.now() >= deadline.getTime()) {
    await client.query(
      `UPDATE exam_attempts
       SET status='auto_submitted',submitted_at=now(),ended_reason='time_expired'
       WHERE id=$1 AND institution_id=$2 AND student_id=$3 AND status='in_progress'`,
      [attemptId, institutionId, studentId]
    );
    await client.query(
      `INSERT INTO audit_events(institution_id,actor_id,event_type,target_type,target_id,metadata)
       VALUES($1,$2,'exam.auto_submitted','exam_attempt',$3,
              '{"reason":"time_expired","source":"kiosk_agent"}'::jsonb)`,
      [institutionId, studentId, attemptId]
    );
    return { exists: true, expired: true, status: 'auto_submitted' as const, deadline };
  }
  return {
    exists: true,
    expired: attempt.status !== 'in_progress',
    status: attempt.status as string,
    deadline
  };
}

kioskRouter.get('/institutions', ...admin, async (req, res, next) => {
  try {
    const institutions = await listPlatformInstitutions(req.user!.id);
    res.json({ institutions });
  } catch (error) {
    next(error);
  }
});

kioskRouter.get('/devices', ...admin, async (req, res, next) => {
  try {
    const requestedInstitutionId = z.string().uuid().optional().safeParse(req.query.institutionId);
    if (!requestedInstitutionId.success) {
      return res.status(400).json({ error: 'INVALID_INSTITUTION_ID' });
    }

    const institutions = requestedInstitutionId.data
      ? (await requirePlatformInstitution(req.user!.id, requestedInstitutionId.data),
         [{ id: requestedInstitutionId.data }])
      : await listPlatformInstitutions(req.user!.id);

    const devices = [];
    for (const institution of institutions) {
      const institutionId = institutionIdOf(institution);
      if (!institutionId) continue;
      const result = await withTenant(institutionId, (client) => client.query(`
        SELECT d.id,d.institution_id,d.device_name,d.device_fingerprint,
               d.operating_system,
               d.device_status,
               CASE
                 WHEN d.device_status='active' AND d.last_seen_at > now()-interval '45 seconds' THEN 'online'
                 WHEN d.device_status='active' THEN 'offline'
                 ELSE d.device_status
               END AS status,
               d.last_seen_at,d.enrolled_at,
               s.id AS session_id,s.status AS session_status,
               s.expires_at AS lease_expires_at,s.attempt_id
        FROM kiosk_devices d
        LEFT JOIN LATERAL (
          SELECT id,status,expires_at,attempt_id
          FROM kiosk_sessions
          WHERE device_id=d.id AND institution_id=d.institution_id
            AND status='active'
          ORDER BY created_at DESC LIMIT 1
        ) s ON true
        WHERE d.institution_id=$1 AND d.device_status <> 'revoked'
        ORDER BY d.last_seen_at DESC NULLS LAST,d.enrolled_at DESC
      `, [institutionId]));
      devices.push(...result.rows);
    }
    res.json({ devices });
  } catch (error) {
    next(error);
  }
});

kioskRouter.post('/enrollment-tokens', ...admin, async (req, res, next) => {
  try {
    const parsed = z.object({
      institutionId: z.string().uuid(),
      ttlMinutes: z.number().int().min(5).max(60).default(20)
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_ENROLLMENT_REQUEST' });

    await requirePlatformInstitution(req.user!.id, parsed.data.institutionId);
    const token = randomBytes(32).toString('base64url');
    const inserted = await withTenant(parsed.data.institutionId, async (client) => {
      const result = await client.query(
        `INSERT INTO kiosk_enrollment_tokens(
           institution_id,token_hash,created_by,expires_at
         ) VALUES($1,$2,$3,now()+($4::text || ' minutes')::interval)
         RETURNING id,expires_at`,
        [parsed.data.institutionId, hash(token), req.user!.id, parsed.data.ttlMinutes]
      );
      await client.query(
        `INSERT INTO kiosk_audit_events(
           institution_id,actor_user_id,event_type,severity,description,metadata
         ) VALUES($1,NULL,'enrollment_token_created','info',
                  'Kiosk enrollment token created',$2::jsonb)`,
        [parsed.data.institutionId, JSON.stringify({
          platformActorUserId: req.user!.id,
          ttlMinutes: parsed.data.ttlMinutes,
          tokenId: result.rows[0].id
        })]
      );
      return result.rows[0];
    });

    res.status(201).json({
      token,
      expiresAt: inserted.expires_at,
      expiresInMinutes: parsed.data.ttlMinutes,
      warning: 'Shown once. Store it securely and use it only on a school-owned device.'
    });
  } catch (error) {
    next(error);
  }
});

const enrollmentSchema = z.object({
  token: z.string().min(20).max(200),
  fingerprint: z.string().min(16).max(256),
  deviceName: z.string().min(1).max(160),
  operatingSystem: z.string().min(1).max(120).optional(),
  windowsEdition: z.string().min(1).max(100).optional(),
  windowsBuild: z.string().min(1).max(80).optional(),
  agentVersion: z.string().min(1).max(40).optional()
}).refine(
  (value) => Boolean(value.operatingSystem || value.windowsEdition),
  { message: 'Operating system or Windows edition is required.' }
);

kioskRouter.post('/agent/enroll', async (req, res, next) => {
  try {
    const parsed = enrollmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_ENROLLMENT_DATA' });

    const deviceToken = randomBytes(48).toString('base64url');
    const operatingSystem = parsed.data.operatingSystem
      ?? [
        parsed.data.windowsEdition,
        parsed.data.windowsBuild ? `Build ${parsed.data.windowsBuild}` : null,
        parsed.data.agentVersion ? `Agent ${parsed.data.agentVersion}` : null
      ].filter(Boolean).join(' · ');
    const enrolled = await pool.query(
      `SELECT * FROM examguard_kiosk_enroll_device($1,$2,$3,$4,$5)`,
      [
        hash(parsed.data.token),
        parsed.data.fingerprint,
        parsed.data.deviceName,
        operatingSystem,
        hash(deviceToken)
      ]
    );
    const row = enrolled.rows[0];
    if (!row) return res.status(401).json({ error: 'ENROLLMENT_TOKEN_INVALID_OR_EXPIRED' });

    res.status(201).json({
      deviceId: row.device_id,
      deviceToken,
      heartbeatSeconds: 15
    });
  } catch (error) {
    if (String((error as Error).message).includes('KIOSK_ENROLLMENT_TOKEN_INVALID_OR_EXPIRED')) {
      return res.status(401).json({ error: 'ENROLLMENT_TOKEN_INVALID_OR_EXPIRED' });
    }
    if ((error as { code?: string }).code === '23505') {
      return res.status(409).json({ error: 'DEVICE_ALREADY_ENROLLED' });
    }
    next(error);
  }
});

async function authenticateAgent(req: any, res: any, next: any) {
  try {
    const bearer = String(req.header('authorization') || '');
    if (!bearer.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'DEVICE_UNAUTHENTICATED' });
    }
    const tokenHash = hash(bearer.slice(7));
    const result = await pool.query(
      'SELECT * FROM examguard_kiosk_device_by_token($1)',
      [tokenHash]
    );
    const device = result.rows[0] as KioskDevice | undefined;
    if (!device) return res.status(401).json({ error: 'DEVICE_UNAUTHENTICATED' });
    req.kioskDevice = device;
    next();
  } catch (error: unknown) {
    next(error);
  }
}


kioskRouter.post('/agent/acknowledgement-key', authenticateAgent, async (req: any, res, next) => {
  try {
    const parsed = z.object({
      publicKeyPem: z.string().min(64).max(8192)
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_ACKNOWLEDGEMENT_PUBLIC_KEY' });

    const { normalizeAcknowledgementPublicKey } = await import('./kiosk-device-key.js');
    let enrolledKey: ReturnType<typeof normalizeAcknowledgementPublicKey>;
    try {
      enrolledKey = normalizeAcknowledgementPublicKey(parsed.data.publicKeyPem);
    } catch {
      return res.status(400).json({ error: 'INVALID_ACKNOWLEDGEMENT_PUBLIC_KEY' });
    }

    const device = req.kioskDevice as KioskDevice;
    const registration = await withTenant(device.institution_id, async (client) => {
      const current = await client.query(
        `SELECT ack_public_key_fingerprint,ack_public_key_registered_at
         FROM kiosk_devices
         WHERE id=$1 AND institution_id=$2 AND device_status='active'
         FOR UPDATE`,
        [device.id, device.institution_id]
      );
      if (!current.rowCount) return { kind: 'missing' as const };
      const existing = current.rows[0];
      if (existing.ack_public_key_fingerprint) {
        return existing.ack_public_key_fingerprint === enrolledKey.fingerprint
          ? { kind: 'same' as const, registeredAt: existing.ack_public_key_registered_at }
          : { kind: 'conflict' as const };
      }
      const saved = await client.query(
        `UPDATE kiosk_devices
         SET ack_public_key_pem=$3,ack_public_key_fingerprint=$4,
             ack_public_key_registered_at=now(),updated_at=now()
         WHERE id=$1 AND institution_id=$2
           AND ack_public_key_fingerprint IS NULL
         RETURNING ack_public_key_registered_at`,
        [device.id, device.institution_id, enrolledKey.publicKeyPem, enrolledKey.fingerprint]
      );
      if (!saved.rowCount) return { kind: 'conflict' as const };
      await client.query(
        `INSERT INTO kiosk_audit_events(
           institution_id,device_id,event_type,severity,description,metadata
         ) VALUES($1,$2,'acknowledgement_key_registered','info',
                  'Device acknowledgement public key registered',$3::jsonb)`,
        [device.institution_id, device.id, JSON.stringify({
          fingerprint: enrolledKey.fingerprint,
          algorithm: 'RSA-PSS-SHA256',
          modulusLength: enrolledKey.modulusLength
        })]
      );
      return { kind: 'created' as const, registeredAt: saved.rows[0].ack_public_key_registered_at };
    });

    if (registration.kind === 'missing') return res.status(404).json({ error: 'KIOSK_DEVICE_NOT_FOUND' });
    if (registration.kind === 'conflict') {
      return res.status(409).json({ error: 'ACKNOWLEDGEMENT_KEY_ALREADY_REGISTERED', message: 'Key replacement requires an authorized administrator re-enrollment.' });
    }
    return res.status(registration.kind === 'created' ? 201 : 200).json({
      registered: true,
      alreadyRegistered: registration.kind === 'same',
      fingerprint: enrolledKey.fingerprint,
      registeredAt: registration.registeredAt
    });
  } catch (error) {
    next(error);
  }
});

kioskRouter.post('/sessions/start', requireAuth, requireRoles('student'), async (req, res) => {
  const parsed = z.object({
    attemptId: z.string().uuid(),
    deviceId: z.string().uuid(),
    challenge: z.string().regex(/^[a-f0-9]{64}$/),
    challengeSignature: z.string().min(20).max(100)
  }).safeParse(req.body);

  if (!parsed.success || !req.user!.institutionId) {
    return res.status(400).json({ error: 'INVALID_SESSION_START' });
  }

  // Fail closed until the signed PrepareSession -> protected Windows baseline
  // -> device-bound API acknowledgement handshake is implemented and verified.
  // A database kiosk_sessions row alone must never authorize Windows lockdown.
  return res.status(503).json({ error: 'PROTECTED_RECOVERY_PREPARATION_REQUIRED' });
});

kioskRouter.post('/agent/heartbeat', authenticateAgent, async (req: any, res, next) => {
  try {
    const parsed = z.object({
      agentState: z.enum(['idle', 'arming', 'active', 'releasing', 'error']),
      sessionId: z.string().uuid().optional(),
      detail: z.string().max(300).optional()
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_HEARTBEAT' });

    const device = req.kioskDevice as KioskDevice;
    const response = await withTenant(device.institution_id, async (client) => {
      await client.query(
        `UPDATE kiosk_devices
         SET last_seen_at=now(),updated_at=now()
         WHERE id=$1 AND institution_id=$2 AND device_status='active'`,
        [device.id, device.institution_id]
      );

      const found = await client.query(
        `SELECT s.id,s.status,s.expires_at,s.release_reason,s.attempt_id,s.student_id,
                a.status AS attempt_status,a.started_at,a.exam_id,e.duration_minutes
         FROM kiosk_sessions s
         JOIN exam_attempts a ON a.id=s.attempt_id AND a.institution_id=s.institution_id
         JOIN examinations e ON e.id=a.exam_id AND e.institution_id=a.institution_id
         WHERE s.device_id=$1 AND s.institution_id=$2
           AND (
             s.status='active'
             OR (
               s.status IN ('completed','released','expired','revoked')
               AND NOT EXISTS (
                 SELECT 1 FROM kiosk_audit_events acknowledged
                 WHERE acknowledged.session_id=s.id
                   AND acknowledged.institution_id=s.institution_id
                   AND acknowledged.event_type='kiosk_agent_released'
               )
             )
           )
         ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE OF s`,
        [device.id, device.institution_id]
      );
      const session = found.rows[0];
      if (!session) return { command: 'none' as const, serverTime: new Date().toISOString() };
      if (session.status !== 'active') {
        return {
          command: 'release' as const,
          serverTime: new Date().toISOString(),
          session: { id: session.id, expiresAt: session.expires_at, reason: session.release_reason || session.status }
        };
      }

      const attemptState = await finalizeExpiredAttempt(
        client, device.institution_id, session.attempt_id, session.student_id
      );
      const deadline = new Date(
        new Date(session.started_at).getTime() + Number(session.duration_minutes) * 60_000
      );
      const deadlineReached = deadline.getTime() <= Date.now()
        || new Date(session.expires_at).getTime() <= Date.now()
        || attemptState.status === 'auto_submitted';
      const attemptFinished = attemptState.status !== 'in_progress';

      if (deadlineReached || attemptFinished) {
        const nextStatus = deadlineReached ? 'expired' : 'completed';
        const reason = deadlineReached ? 'exam_deadline_reached' : 'attempt_finished';
        await client.query(
          `UPDATE kiosk_sessions
           SET status=$3,ended_at=COALESCE(ended_at,now()),release_reason=COALESCE(release_reason,$4)
           WHERE id=$1 AND institution_id=$2 AND status='active'`,
          [session.id, device.institution_id, nextStatus, reason]
        );
        await client.query(
          `INSERT INTO kiosk_audit_events(
             institution_id,device_id,session_id,event_type,severity,description,metadata
           ) VALUES($1,$2,$3,'kiosk_session_release_requested','warning',
                    'Kiosk session must be released',$4::jsonb)`,
          [device.institution_id, device.id, session.id, JSON.stringify({ reason, status: nextStatus })]
        );
        return {
          command: 'release' as const,
          serverTime: new Date().toISOString(),
          session: { id: session.id, expiresAt: session.expires_at, reason }
        };
      }

      const lease = signLease(device.device_token_hash, {
        v: 1,
        sessionId: session.id,
        deviceId: device.id,
        attemptId: session.attempt_id,
        institutionId: device.institution_id,
        examId: session.exam_id,
        issuedAt: Date.now(),
        deadline: new Date(session.expires_at).getTime()
      });
      return {
        command: 'start' as const,
        serverTime: new Date().toISOString(),
        session: {
          id: session.id,
          status: session.status,
          lease,
          leaseExpiresAt: new Date(session.expires_at).toISOString(),
          attemptId: session.attempt_id,
          examId: session.exam_id
        }
      };
    });

    res.json(response);
  } catch (error) {
    next(error);
  }
});

kioskRouter.post('/agent/started', authenticateAgent, async (req: any, res, next) => {
  try {
    const parsed = z.object({
      sessionId: z.string().uuid(),
      processId: z.number().int().positive().optional()
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_START_ACK' });

    const device = req.kioskDevice as KioskDevice;
    const result = await withTenant(device.institution_id, async (client) => {
      const session = await client.query(
        `SELECT id FROM kiosk_sessions
         WHERE id=$1 AND device_id=$2 AND institution_id=$3
           AND status='active' AND expires_at>now()`,
        [parsed.data.sessionId, device.id, device.institution_id]
      );
      if (!session.rowCount) return false;
      await client.query(
        `INSERT INTO kiosk_audit_events(
           institution_id,device_id,session_id,event_type,severity,description,metadata
         ) VALUES($1,$2,$3,'kiosk_agent_started','info',
                  'Kiosk agent confirmed session start',$4::jsonb)`,
        [device.institution_id, device.id, parsed.data.sessionId,
         JSON.stringify({ processId: parsed.data.processId ?? null })]
      );
      return true;
    });
    if (!result) return res.status(409).json({ error: 'SESSION_NOT_STARTABLE' });
    res.json({ started: true });
  } catch (error) {
    next(error);
  }
});

kioskRouter.post('/devices/:deviceId/release', ...admin, async (req, res, next) => {
  try {
    const parsedDeviceId = z.string().uuid().safeParse(req.params.deviceId);
    if (!parsedDeviceId.success) return res.status(400).json({ error: 'INVALID_DEVICE_ID' });

    const body = z.object({ institutionId: z.string().uuid().optional() }).safeParse(req.body ?? {});
    if (!body.success) return res.status(400).json({ error: 'INVALID_INSTITUTION_ID' });
    const institutionId = body.data.institutionId
      ? (await requirePlatformInstitution(req.user!.id, body.data.institutionId), body.data.institutionId)
      : await findDeviceInstitution(req.user!.id, parsedDeviceId.data);
    if (!institutionId) return res.status(404).json({ error: 'KIOSK_DEVICE_NOT_FOUND' });

    const result = await withTenant(institutionId, async (client) => {
      const device = await client.query(
        'SELECT id FROM kiosk_devices WHERE id=$1 AND institution_id=$2',
        [parsedDeviceId.data, institutionId]
      );
      if (!device.rowCount) return null;

      const sessions = await client.query(
        `UPDATE kiosk_sessions
         SET status='released',ended_at=COALESCE(ended_at,now()),
             release_reason='platform_admin_emergency_release',
             released_by=$3,emergency_release=true
         WHERE device_id=$1 AND institution_id=$2 AND status='active'
         RETURNING id`,
        [parsedDeviceId.data, institutionId, req.user!.id]
      );
      await client.query(
        `INSERT INTO kiosk_audit_events(
           institution_id,device_id,actor_user_id,event_type,severity,description,metadata
         ) VALUES($1,$2,NULL,'emergency_release_requested','critical',
                  'Platform Admin requested emergency kiosk release',$3::jsonb)`,
        [institutionId, parsedDeviceId.data, JSON.stringify({
          platformActorUserId: req.user!.id,
          sessionsAffected: sessions.rowCount ?? 0
        })]
      );
      return sessions.rowCount ?? 0;
    });

    if (result === null) return res.status(404).json({ error: 'KIOSK_DEVICE_NOT_FOUND' });
    res.json({
      requested: result > 0,
      sessionsAffected: result,
      message: 'Emergency release recorded. The device will restore normal use on its next heartbeat.'
    });
  } catch (error) {
    next(error);
  }
});

kioskRouter.post('/agent/released', authenticateAgent, async (req: any, res, next) => {
  try {
    const parsed = z.object({
      sessionId: z.string().uuid(),
      reason: z.string().max(100).default('agent_released')
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_RELEASE_ACK' });

    const device = req.kioskDevice as KioskDevice;
    const result = await withTenant(device.institution_id, async (client) => {
      const session = await client.query(
        `SELECT id,status,expires_at
         FROM kiosk_sessions
         WHERE id=$1 AND device_id=$2 AND institution_id=$3`,
        [parsed.data.sessionId, device.id, device.institution_id]
      );
      if (!session.rowCount) return 'missing' as const;

      const current = session.rows[0];
      if (current.status === 'active' && new Date(current.expires_at).getTime() > Date.now()) {
        return 'not_authorized' as const;
      }
      if (current.status === 'active') {
        await client.query(
          `UPDATE kiosk_sessions
           SET status='expired',ended_at=COALESCE(ended_at,now()),
               release_reason='lease_deadline_reached'
           WHERE id=$1 AND institution_id=$2`,
          [parsed.data.sessionId, device.institution_id]
        );
      }
      await client.query(
        `INSERT INTO kiosk_audit_events(
           institution_id,device_id,session_id,event_type,severity,description,metadata
         ) VALUES($1,$2,$3,'kiosk_agent_released','info',
                  'Kiosk agent confirmed device release',$4::jsonb)`,
        [device.institution_id, device.id, parsed.data.sessionId,
         JSON.stringify({ reason: parsed.data.reason, previousStatus: current.status })]
      );
      return 'released' as const;
    });

    if (result === 'missing') return res.status(404).json({ error: 'KIOSK_SESSION_NOT_FOUND' });
    if (result === 'not_authorized') return res.status(409).json({ error: 'RELEASE_NOT_AUTHORIZED_YET' });
    res.json({ released: true });
  } catch (error) {
    next(error);
  }
});
