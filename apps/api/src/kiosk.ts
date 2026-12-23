import { Router } from 'express';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { pool, platformPool, withTenant } from './db.js';
import { requireAuth, requireRoles } from './auth.js';

export const kioskRouter = Router();
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const db = () => pool;
const admin = [requireAuth, requireRoles('platform_admin')];

function signLease(deviceTokenHash: string, claims: Record<string, unknown>) {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', deviceTokenHash).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

async function finalizeExpiredAttempt(institutionId: string, attemptId: string, studentId: string) {
  return withTenant(institutionId, async client => {
    const found = await client.query(
      `SELECT a.id,a.status,a.started_at,e.duration_minutes
       FROM exam_attempts a JOIN examinations e ON e.id=a.exam_id
       WHERE a.id=$1 AND a.institution_id=$2 AND a.student_id=$3 FOR UPDATE OF a`,
      [attemptId,institutionId,studentId]
    );
    const attempt = found.rows[0];
    if (!attempt) return { exists: false, expired: true, status: 'missing' };
    const deadline = new Date(new Date(attempt.started_at).getTime() + Number(attempt.duration_minutes) * 60_000);
    if (attempt.status === 'in_progress' && Date.now() >= deadline.getTime()) {
      await client.query(
        `UPDATE exam_attempts SET status='auto_submitted',submitted_at=now(),ended_reason='time_expired' WHERE id=$1`,
        [attemptId]
      );
      await client.query(
        `INSERT INTO audit_events(institution_id,actor_id,event_type,target_type,target_id,metadata)
         VALUES($1,$2,'exam.auto_submitted','exam_attempt',$3,'{"reason":"time_expired","source":"kiosk_agent"}'::jsonb)`,
        [institutionId,studentId,attemptId]
      );
      return { exists: true, expired: true, status: 'auto_submitted', deadline };
    }
    return { exists: true, expired: attempt.status !== 'in_progress', status: attempt.status, deadline };
  });
}

kioskRouter.get('/institutions', ...admin, async (_req,res,next) => {
  try {
    if (!platformPool) return res.status(503).json({ error: 'PLATFORM_ADMIN_DATABASE_NOT_CONFIGURED' });
    const result = await platformPool.query('SELECT examguard_platform_list_institutions($1,$2) AS institutions',[_req.user!.id,'active']);
    res.json({ institutions: result.rows[0]?.institutions ?? [] });
  } catch(error) { next(error); }
});

kioskRouter.get('/devices', ...admin, async (_req, res, next) => {
  try {
    const result = await db().query(`
      SELECT d.id,d.institution_id,d.device_name,d.windows_edition,d.windows_build,d.agent_version,d.status,
             d.last_seen_at,d.enrolled_at,
             s.id AS session_id,s.status AS session_status,s.lease_expires_at,s.attempt_id
      FROM kiosk_devices d
      LEFT JOIN LATERAL (
        SELECT id,status,lease_expires_at,attempt_id FROM kiosk_sessions
        WHERE device_id=d.id AND status IN ('arming','active','release_requested')
        ORDER BY created_at DESC LIMIT 1
      ) s ON true
      WHERE d.status <> 'revoked'
      ORDER BY d.last_seen_at DESC NULLS LAST,d.enrolled_at DESC
    `);
    res.json({ devices: result.rows });
  } catch (error) { next(error); }
});

kioskRouter.post('/enrollment-tokens', ...admin, async (req, res, next) => {
  try {
    const parsed = z.object({ institutionId: z.string().uuid(), ttlMinutes: z.number().int().min(5).max(60).default(20) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_ENROLLMENT_REQUEST' });
    const token = randomBytes(32).toString('base64url');
    const inserted = await db().query(
      'INSERT INTO kiosk_enrollment_tokens(token_hash,created_by,institution_id,expires_at) VALUES($1,$2,$3,now()+($4::text || \' minutes\')::interval) RETURNING id',
      [hash(token), req.user!.id, parsed.data.institutionId, parsed.data.ttlMinutes]
    );
    await db().query(
      `INSERT INTO kiosk_audit_events (institution_id,actor_user_id,event_type,severity,description,metadata) VALUES($1,NULL,$2,'info',$3,$4::jsonb)`,
      [parsed.data.institutionId,'enrollment_token_created','Kiosk enrollment token created',JSON.stringify({ platformActorUserId: req.user!.id, ttlMinutes: parsed.data.ttlMinutes, tokenId: inserted.rows[0].id })]
    );
    res.status(201).json({ token, expiresInMinutes: parsed.data.ttlMinutes, warning: 'Shown once. Store it securely and use it only on a school-owned device.' });
  } catch (error) { next(error); }
});

const enrollmentSchema = z.object({
  token: z.string().min(20).max(200), fingerprint: z.string().min(16).max(256),
  deviceName: z.string().min(1).max(160), windowsEdition: z.string().min(1).max(100),
  windowsBuild: z.string().min(1).max(80), agentVersion: z.string().min(1).max(40)
});
kioskRouter.post('/agent/enroll', async (req, res, next) => {
  try {
    const parsed = enrollmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_ENROLLMENT_DATA' });
    const client = await db().connect();
    try {
      await client.query('BEGIN');
      const tokenRow = await client.query(
        'SELECT id,institution_id FROM kiosk_enrollment_tokens WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now() FOR UPDATE',
        [hash(parsed.data.token)]
      );
      if (!tokenRow.rowCount || !tokenRow.rows[0].institution_id) {
        await client.query('ROLLBACK'); return res.status(401).json({ error: 'ENROLLMENT_TOKEN_INVALID_OR_EXPIRED' });
      }
      const deviceToken = randomBytes(48).toString('base64url');
      const saved = await client.query(`
        INSERT INTO kiosk_devices(institution_id,device_fingerprint,device_name,windows_edition,windows_build,agent_version,device_token_hash,status,last_seen_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,'online',now())
        ON CONFLICT(device_fingerprint) DO UPDATE SET
          institution_id=EXCLUDED.institution_id,device_name=EXCLUDED.device_name,
          windows_edition=EXCLUDED.windows_edition,windows_build=EXCLUDED.windows_build,
          agent_version=EXCLUDED.agent_version,device_token_hash=EXCLUDED.device_token_hash,
          status='online',last_seen_at=now(),revoked_at=NULL
        RETURNING id
      `,[tokenRow.rows[0].institution_id,parsed.data.fingerprint,parsed.data.deviceName,parsed.data.windowsEdition,parsed.data.windowsBuild,parsed.data.agentVersion,hash(deviceToken)]);
      await client.query('UPDATE kiosk_enrollment_tokens SET consumed_at=now() WHERE id=$1',[tokenRow.rows[0].id]);
      await client.query(
        `INSERT INTO kiosk_audit_events (institution_id,device_id,event_type,severity,description,metadata)
         VALUES($1,$2,$3,'info',$4,$5::jsonb)`,
        [tokenRow.rows[0].institution_id,saved.rows[0].id,'device_enrolled','Kiosk device enrolled',
         JSON.stringify({ deviceName: parsed.data.deviceName, windowsEdition: parsed.data.windowsEdition, agentVersion: parsed.data.agentVersion })]
      );
      await client.query('COMMIT');
      res.status(201).json({ deviceId: saved.rows[0].id, deviceToken, heartbeatSeconds: 15 });
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  } catch (error) { next(error); }
});

async function authenticateAgent(req: any, res: any, next: any) {
  try {
    const bearer = String(req.header('authorization') || '');
    if (!bearer.startsWith('Bearer ')) return res.status(401).json({ error: 'DEVICE_UNAUTHENTICATED' });
    const tokenHash = hash(bearer.slice(7));
    const result = await db().query(
      'SELECT id,institution_id,device_token_hash FROM kiosk_devices WHERE device_token_hash=$1 AND status <> \'revoked\' LIMIT 1',
      [tokenHash]
    );
    const device = result.rows[0];
    if (!device) return res.status(401).json({ error: 'DEVICE_UNAUTHENTICATED' });
    req.kioskDevice = device;
    next();
  } catch (error) { next(error); }
}

kioskRouter.post('/sessions/start', requireAuth, requireRoles('student'), async (req,res,next) => {
  try {
    const parsed = z.object({ attemptId: z.string().uuid(), deviceId: z.string().uuid(), challenge: z.string().regex(/^[a-f0-9]{64}$/), challengeSignature: z.string().min(20).max(100) }).safeParse(req.body);
    if (!parsed.success || !req.user!.institutionId) return res.status(400).json({ error: 'INVALID_SESSION_START' });
    const attemptResult = await withTenant(req.user!.institutionId, async client => {
      const result = await client.query(
        `SELECT a.id,a.status,a.started_at,e.duration_minutes,
          (SELECT status FROM student_identity_match_reviews r WHERE r.attempt_id=a.id AND r.student_id=a.student_id AND r.institution_id=a.institution_id LIMIT 1) AS identity_status
         FROM exam_attempts a JOIN examinations e ON e.id=a.exam_id
         WHERE a.id=$1 AND a.student_id=$2 AND a.institution_id=$3`,
        [parsed.data.attemptId,req.user!.id,req.user!.institutionId]
      );
      return result.rows[0] ?? null;
    });
    if (!attemptResult) return res.status(404).json({ error: 'ATTEMPT_NOT_FOUND' });
    if (attemptResult.identity_status !== 'approved') return res.status(423).json({ error: 'IDENTITY_APPROVAL_REQUIRED' });
    if (attemptResult.status !== 'in_progress') return res.status(409).json({ error: 'ATTEMPT_NOT_ACTIVE' });
    const deadline = new Date(new Date(attemptResult.started_at).getTime() + Number(attemptResult.duration_minutes) * 60_000);
    if (deadline.getTime() <= Date.now()) {
      await finalizeExpiredAttempt(req.user!.institutionId,parsed.data.attemptId,req.user!.id);
      return res.status(409).json({ error: 'ATTEMPT_EXPIRED' });
    }
    const device = await db().query(
      `SELECT id,device_token_hash FROM kiosk_devices WHERE id=$1 AND institution_id=$2 AND status='online'
       AND last_seen_at > now()-interval '45 seconds'`,
      [parsed.data.deviceId,req.user!.institutionId]
    );
    if (!device.rowCount) return res.status(409).json({ error: 'KIOSK_DEVICE_NOT_ONLINE_OR_WRONG_INSTITUTION' });
    const expectedSignature = createHmac('sha256',device.rows[0].device_token_hash).update(parsed.data.challenge).digest();
    let suppliedSignature: Buffer;
    try { suppliedSignature = Buffer.from(parsed.data.challengeSignature.replace(/-/g,'+').replace(/_/g,'/'),'base64'); }
    catch { return res.status(401).json({ error: 'KIOSK_DEVICE_PROOF_INVALID' }); }
    if (suppliedSignature.length !== expectedSignature.length || !timingSafeEqual(suppliedSignature,expectedSignature)) {
      return res.status(401).json({ error: 'KIOSK_DEVICE_PROOF_INVALID' });
    }
    const existing = await db().query(
      `SELECT id,device_id,status,lease_expires_at FROM kiosk_sessions
       WHERE attempt_id=$1 AND status IN ('arming','active','release_requested') LIMIT 1`,
      [parsed.data.attemptId]
    );
    if (existing.rowCount) {
      if (existing.rows[0].device_id !== parsed.data.deviceId) return res.status(409).json({ error: 'ATTEMPT_ALREADY_BOUND_TO_ANOTHER_DEVICE' });
      if (existing.rows[0].status === 'release_requested') return res.status(409).json({ error: 'KIOSK_RELEASE_ALREADY_REQUESTED' });
      return res.json({ session: existing.rows[0], reused: true });
    }
    const inserted = await db().query(
      `INSERT INTO kiosk_sessions(device_id,attempt_id,status,lease_expires_at)
       VALUES($1,$2,'arming',$3) RETURNING id,status,lease_expires_at`,
      [parsed.data.deviceId,parsed.data.attemptId,deadline]
    );
    await db().query(
      `INSERT INTO kiosk_audit_events (institution_id,actor_user_id,device_id,session_id,event_type,severity,description,metadata) VALUES($1,$2,$3,$4,$5,'info',$6,$7::jsonb)`,
      [req.user!.institutionId,req.user!.id,parsed.data.deviceId,inserted.rows[0].id,'kiosk_session_arming','Kiosk session start queued',JSON.stringify({ attemptId: parsed.data.attemptId, deadline: deadline.toISOString() })]
    );
    res.status(201).json({ session: inserted.rows[0], message: 'Kiosk start authorization queued for the enrolled device.' });
  } catch(error) { next(error); }
});

kioskRouter.post('/agent/heartbeat', authenticateAgent, async (req: any, res, next) => {
  try {
    const state = z.object({ agentState: z.enum(['idle','arming','active','releasing','error']), sessionId: z.string().uuid().optional(), detail: z.string().max(300).optional() }).safeParse(req.body);
    if (!state.success) return res.status(400).json({ error: 'INVALID_HEARTBEAT' });
    await db().query(`UPDATE kiosk_devices SET status='online',last_seen_at=now(),last_ip=$2,metadata=metadata || $3::jsonb WHERE id=$1`,
      [req.kioskDevice.id, req.ip, JSON.stringify({ agentState: state.data.agentState, detail: state.data.detail ?? null })]);
    const sessions = await db().query(`
      SELECT s.id,s.status,s.lease_expires_at,s.release_reason,s.attempt_id,a.student_id,a.status AS attempt_status,a.started_at,a.exam_id,e.duration_minutes
      FROM kiosk_sessions s JOIN exam_attempts a ON a.id=s.attempt_id
      JOIN examinations e ON e.id=a.exam_id
      WHERE s.device_id=$1 AND s.status IN ('arming','active','release_requested')
      ORDER BY s.created_at DESC LIMIT 1
    `,[req.kioskDevice.id]);
    const session = sessions.rows[0] ?? null;
    if (!session) return res.json({ serverTime: new Date().toISOString(), command: 'none' });
    const attemptState = await finalizeExpiredAttempt(req.kioskDevice.institution_id,session.attempt_id,session.student_id);
    const deadline = new Date(new Date(session.started_at).getTime() + Number(session.duration_minutes) * 60_000);
    const shouldRelease = session.status === 'release_requested' || attemptState.expired || deadline.getTime() <= Date.now();
    if (shouldRelease) {
      await db().query(
        `UPDATE kiosk_sessions SET status='release_requested',release_requested_at=COALESCE(release_requested_at,now()),
         release_reason=COALESCE(release_reason,$2) WHERE id=$1`,
        [session.id,deadline.getTime() <= Date.now() ? 'exam_deadline_reached' : 'attempt_finished']
      );
      return res.json({ serverTime: new Date().toISOString(), command: 'release', session: { id: session.id, leaseExpiresAt: deadline.toISOString(), reason: session.release_reason || 'exam_finished' } });
    }
    const lease = signLease(req.kioskDevice.device_token_hash,{
      v:1,sessionId:session.id,deviceId:req.kioskDevice.id,attemptId:session.attempt_id,
      institutionId:req.kioskDevice.institution_id,examId:session.exam_id,issuedAt:Date.now(),deadline:deadline.getTime()
    });
    res.json({ serverTime: new Date().toISOString(), command: 'start', session: { id: session.id, status: session.status, lease, leaseExpiresAt: deadline.toISOString(), attemptId: session.attempt_id, examId: session.exam_id } });
  } catch (error) { next(error); }
});

kioskRouter.post('/agent/started', authenticateAgent, async (req:any,res,next) => {
  try {
    const parsed = z.object({ sessionId:z.string().uuid(), processId:z.number().int().positive() }).safeParse(req.body);
    if(!parsed.success) return res.status(400).json({error:'INVALID_START_ACK'});
    const result = await db().query(
      `UPDATE kiosk_sessions SET status='active',agent_started_at=COALESCE(agent_started_at,now()),agent_process_id=$3
       WHERE id=$1 AND device_id=$2 AND status IN ('arming','active') AND lease_expires_at>now() RETURNING id`,
      [parsed.data.sessionId,req.kioskDevice.id,parsed.data.processId]
    );
    if(!result.rowCount) return res.status(409).json({error:'SESSION_NOT_STARTABLE'});
    await db().query(
      `INSERT INTO kiosk_audit_events (institution_id,device_id,session_id,event_type,severity,description,metadata)
       VALUES($1,$2,$3,$4,'info',$5,$6::jsonb)`,
      [req.kioskDevice.institution_id,req.kioskDevice.id,parsed.data.sessionId,'kiosk_session_started',
       'Kiosk agent confirmed session start',JSON.stringify({ processId: parsed.data.processId })]
    );
    res.json({started:true});
  } catch(error){next(error);}
});

kioskRouter.post('/devices/:deviceId/release', ...admin, async (req, res, next) => {
  try {
    const deviceId = z.string().uuid().safeParse(req.params.deviceId);
    if (!deviceId.success) return res.status(400).json({ error: 'INVALID_DEVICE_ID' });
    const device = await db().query('SELECT institution_id FROM kiosk_devices WHERE id=$1',[deviceId.data]);
    if (!device.rowCount) return res.status(404).json({ error: 'KIOSK_DEVICE_NOT_FOUND' });
    const result = await db().query(`
      UPDATE kiosk_sessions SET status='release_requested',release_requested_at=now(),
        release_reason='platform_admin_emergency_release'
      WHERE device_id=$1 AND status IN ('arming','active','release_requested')
      RETURNING id
    `,[deviceId.data]);
    await db().query(
      `INSERT INTO kiosk_audit_events (institution_id,device_id,event_type,severity,description,metadata)
       VALUES($1,$2,$3,'warning',$4,$5::jsonb)`,
      [device.rows[0].institution_id,deviceId.data,'emergency_release_requested',
       'Platform Admin requested emergency kiosk release',
       JSON.stringify({ platformActorUserId: req.user!.id, activeSessions: result.rowCount ?? 0 })]
    );
    res.json({ requested: (result.rowCount ?? 0) > 0, sessionsAffected: result.rowCount ?? 0, message: 'Release request queued. The device must check in to receive it.' });
  } catch (error) { next(error); }
});

kioskRouter.post('/agent/released', authenticateAgent, async (req: any, res, next) => {
  try {
    const parsed = z.object({ sessionId: z.string().uuid(), reason: z.string().max(100).default('agent_released') }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_RELEASE_ACK' });
    const sessionInfo = await db().query(
      `SELECT s.attempt_id,s.status AS session_status,s.lease_expires_at,s.release_reason,
              a.student_id,a.status AS attempt_status,d.institution_id
       FROM kiosk_sessions s JOIN exam_attempts a ON a.id=s.attempt_id
       JOIN kiosk_devices d ON d.id=s.device_id
       WHERE s.id=$1 AND s.device_id=$2`,
      [parsed.data.sessionId,req.kioskDevice.id]
    );
    if (!sessionInfo.rowCount) return res.status(404).json({ error: 'KIOSK_SESSION_NOT_FOUND' });
    const info = sessionInfo.rows[0];
    const emergencyRequested = info.session_status === 'release_requested' && info.release_reason === 'platform_admin_emergency_release';
    const serverReleaseRequested = info.session_status === 'release_requested';
    const attemptFinished = info.attempt_status !== 'in_progress';
    const deadlineReached = new Date(info.lease_expires_at).getTime() <= Date.now();
    if (!emergencyRequested && !serverReleaseRequested && !attemptFinished && !deadlineReached) {
      return res.status(409).json({ error: 'RELEASE_NOT_AUTHORIZED_YET' });
    }
    const effectiveReason = emergencyRequested ? 'platform_admin_emergency_release' :
      (info.release_reason || (deadlineReached ? 'lease_deadline_reached' : (attemptFinished ? 'attempt_finished' : 'server_release_requested')));
    if (emergencyRequested) {
      await withTenant(info.institution_id,async client=>{
        await client.query(
          `UPDATE exam_attempts SET status='voided',submitted_at=now(),ended_reason='platform_admin_emergency_release'
           WHERE id=$1 AND student_id=$2 AND status='in_progress'`,
          [info.attempt_id,info.student_id]
        );
        await client.query(
          `INSERT INTO audit_events(institution_id,actor_id,event_type,target_type,target_id,metadata)
           VALUES($1,$2,'exam.kiosk_emergency_release','exam_attempt',$3,'{"source":"platform_admin"}'::jsonb)`,
          [info.institution_id,info.student_id,info.attempt_id]
        );
      });
    } else if (deadlineReached) {
      await finalizeExpiredAttempt(info.institution_id,info.attempt_id,info.student_id);
    }
    const result = await db().query(
      `UPDATE kiosk_sessions SET status='released',released_at=now(),release_reason=$3
       WHERE id=$1 AND device_id=$2 AND status IN ('release_requested','active','arming')
       RETURNING id`,
      [parsed.data.sessionId,req.kioskDevice.id,effectiveReason]
    );
    await db().query(
      `INSERT INTO kiosk_audit_events (institution_id,device_id,session_id,event_type,severity,description,metadata) VALUES($1,$2,$3,$4,'info',$5,$6::jsonb)`,
      [req.kioskDevice.institution_id,req.kioskDevice.id,parsed.data.sessionId,'agent_release_acknowledged','Kiosk agent confirmed release',JSON.stringify({ reason: effectiveReason })]
    );
    res.json({ released: (result.rowCount ?? 0) > 0 });
  } catch (error) { next(error); }
});
