import { Router } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { platformPool } from './db.js';
import { requireAuth, requireRoles } from './auth.js';

export const kioskRouter = Router();
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const safeEqual = (a: string, b: string) => {
  const left = Buffer.from(a, 'hex'); const right = Buffer.from(b, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
};
const db = () => {
  if (!platformPool) throw Object.assign(new Error('PLATFORM_DATABASE_UNAVAILABLE'), { statusCode: 503 });
  return platformPool;
};
const admin = [requireAuth, requireRoles('platform_admin')];

kioskRouter.get('/devices', ...admin, async (_req, res, next) => {
  try {
    const result = await db().query(`
      SELECT d.id,d.device_name,d.windows_edition,d.windows_build,d.agent_version,d.status,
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
    const ttlMinutes = Math.min(60, Math.max(5, Number(req.body?.ttlMinutes) || 20));
    const token = randomBytes(32).toString('base64url');
    await db().query(
      'INSERT INTO kiosk_enrollment_tokens(token_hash,created_by,expires_at) VALUES($1,$2,now()+($3::text || \' minutes\')::interval)',
      [hash(token), req.user!.id, ttlMinutes]
    );
    await db().query(
      'INSERT INTO kiosk_audit_events(actor_id,event_type,details) VALUES($1,$2,$3)',
      [req.user!.id,'enrollment_token_created',{ ttlMinutes }]
    );
    res.status(201).json({ token, expiresInMinutes: ttlMinutes, warning: 'Shown once. Store it securely and use it only on a school-owned device.' });
  } catch (error) { next(error); }
});

const enrollmentSchema = z.object({
  token: z.string().min(20).max(200),
  fingerprint: z.string().min(16).max(256),
  deviceName: z.string().min(1).max(160),
  windowsEdition: z.string().min(1).max(100),
  windowsBuild: z.string().min(1).max(80),
  agentVersion: z.string().min(1).max(40)
});
kioskRouter.post('/agent/enroll', async (req, res, next) => {
  try {
    const parsed = enrollmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_ENROLLMENT_DATA' });
    const client = await db().connect();
    try {
      await client.query('BEGIN');
      const tokenRow = await client.query(
        'SELECT id FROM kiosk_enrollment_tokens WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now() FOR UPDATE',
        [hash(parsed.data.token)]
      );
      if (!tokenRow.rowCount) { await client.query('ROLLBACK'); return res.status(401).json({ error: 'ENROLLMENT_TOKEN_INVALID_OR_EXPIRED' }); }
      const deviceToken = randomBytes(48).toString('base64url');
      const saved = await client.query(`
        INSERT INTO kiosk_devices(device_fingerprint,device_name,windows_edition,windows_build,agent_version,device_token_hash,status,last_seen_at)
        VALUES($1,$2,$3,$4,$5,$6,'online',now())
        ON CONFLICT(device_fingerprint) DO UPDATE SET
          device_name=EXCLUDED.device_name,windows_edition=EXCLUDED.windows_edition,
          windows_build=EXCLUDED.windows_build,agent_version=EXCLUDED.agent_version,
          device_token_hash=EXCLUDED.device_token_hash,status='online',last_seen_at=now(),revoked_at=NULL
        RETURNING id
      `,[parsed.data.fingerprint,parsed.data.deviceName,parsed.data.windowsEdition,parsed.data.windowsBuild,parsed.data.agentVersion,hash(deviceToken)]);
      await client.query('UPDATE kiosk_enrollment_tokens SET consumed_at=now() WHERE id=$1',[tokenRow.rows[0].id]);
      await client.query('INSERT INTO kiosk_audit_events(device_id,event_type,details) VALUES($1,$2,$3)',[saved.rows[0].id,'device_enrolled',{ deviceName: parsed.data.deviceName, windowsEdition: parsed.data.windowsEdition, agentVersion: parsed.data.agentVersion }]);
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
    const result = await db().query('SELECT id,device_token_hash FROM kiosk_devices WHERE status <> \'revoked\'');
    const device = result.rows.find((row: any) => safeEqual(row.device_token_hash, tokenHash));
    if (!device) return res.status(401).json({ error: 'DEVICE_UNAUTHENTICATED' });
    req.kioskDevice = device;
    next();
  } catch (error) { next(error); }
}

kioskRouter.post('/agent/heartbeat', authenticateAgent, async (req: any, res, next) => {
  try {
    const state = z.object({ agentState: z.enum(['idle','arming','active','releasing','error']), sessionId: z.string().uuid().optional(), detail: z.string().max(300).optional() }).safeParse(req.body);
    if (!state.success) return res.status(400).json({ error: 'INVALID_HEARTBEAT' });
    await db().query(`UPDATE kiosk_devices SET status='online',last_seen_at=now(),last_ip=$2,metadata=metadata || $3::jsonb WHERE id=$1`,
      [req.kioskDevice.id, req.ip, JSON.stringify({ agentState: state.data.agentState, detail: state.data.detail ?? null })]);
    const sessions = await db().query(`
      SELECT id,status,lease_expires_at,release_reason
      FROM kiosk_sessions WHERE device_id=$1 AND status IN ('arming','active','release_requested')
      ORDER BY created_at DESC LIMIT 1
    `,[req.kioskDevice.id]);
    const session = sessions.rows[0] ?? null;
    const expired = session && new Date(session.lease_expires_at).getTime() <= Date.now();
    if (expired && session.status !== 'release_requested') {
      await db().query(`UPDATE kiosk_sessions SET status='release_requested',release_requested_at=now(),release_reason='lease_expired' WHERE id=$1`,[session.id]);
      session.status='release_requested'; session.release_reason='lease_expired';
    }
    res.json({ serverTime: new Date().toISOString(), command: session?.status === 'release_requested' ? 'release' : 'none', session });
  } catch (error) { next(error); }
});

kioskRouter.post('/devices/:deviceId/release', ...admin, async (req, res, next) => {
  try {
    const deviceId = z.string().uuid().safeParse(req.params.deviceId);
    if (!deviceId.success) return res.status(400).json({ error: 'INVALID_DEVICE_ID' });
    const result = await db().query(`
      UPDATE kiosk_sessions SET status='release_requested',release_requested_at=now(),
        release_reason='platform_admin_emergency_release'
      WHERE device_id=$1 AND status IN ('arming','active','release_requested')
      RETURNING id
    `,[deviceId.data]);
    await db().query('INSERT INTO kiosk_audit_events(actor_id,device_id,event_type,details) VALUES($1,$2,$3,$4)',
      [req.user!.id,deviceId.data,'emergency_release_requested',{ activeSessions: result.rowCount ?? 0 }]);
    res.json({ requested: (result.rowCount ?? 0) > 0, sessionsAffected: result.rowCount ?? 0, message: 'Release command queued. The device must check in to receive it.' });
  } catch (error) { next(error); }
});

kioskRouter.post('/agent/released', authenticateAgent, async (req: any, res, next) => {
  try {
    const parsed = z.object({ sessionId: z.string().uuid(), reason: z.string().max(100).default('agent_released') }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_RELEASE_ACK' });
    const result = await db().query(`
      UPDATE kiosk_sessions SET status='released',released_at=now(),release_reason=$3
      WHERE id=$1 AND device_id=$2 AND status IN ('release_requested','active','arming')
      RETURNING id
    `,[parsed.data.sessionId,req.kioskDevice.id,parsed.data.reason]);
    await db().query('INSERT INTO kiosk_audit_events(device_id,session_id,event_type,details) VALUES($1,$2,$3,$4)',
      [req.kioskDevice.id,parsed.data.sessionId,'agent_release_acknowledged',{ reason: parsed.data.reason }]);
    res.json({ released: (result.rowCount ?? 0) > 0 });
  } catch (error) { next(error); }
});
