import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRoles } from './auth.js';
import { withTenant } from './db.js';

export const teacherExamsRouter = Router();
const uuid = z.string().uuid();
const questionSchema = z.object({
  type: z.enum(['single_choice','multiple_choice','true_false','short_answer','essay','fill_blank','matching','checkbox']),
  prompt: z.string().trim().min(3).max(5000),
  options: z.array(z.union([z.string().trim().max(1000), z.object({left:z.string().max(1000),right:z.string().max(1000)})])).max(40).default([]),
  answerKey: z.unknown().optional().nullable(),
  points: z.number().min(0.25).max(1000)
});
const createSchema = z.object({
  subjectId: uuid,
  title: z.string().trim().min(3).max(180),
  instructions: z.string().max(5000).default(''),
  durationMinutes: z.number().int().min(1).max(600),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  studentIds: z.array(uuid).min(1).max(1000),
  questions: z.array(questionSchema).min(1).max(200),
  publish: z.boolean().default(false)
});

const draftSaveSchema = z.object({
  draftId: uuid,
  payload: z.record(z.unknown())
});

teacherExamsRouter.get('/drafts', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const rows = await withTenant(req.user!.institutionId!, client => client.query(
      `SELECT DISTINCT ON (draft_id) draft_id AS "draftId", version,
              payload, created_at AS "updatedAt"
       FROM exam_builder_drafts
       WHERE institution_id=$1 AND teacher_id=$2
         AND coalesce(payload->>'resourceType', '') = ''
       ORDER BY draft_id, version DESC
       LIMIT 50`,
      [req.user!.institutionId, req.user!.id]
    ));
    res.json({ drafts: rows.rows });
  } catch (error) { next(error); }
});

teacherExamsRouter.get('/drafts/:draftId/versions', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsedId = uuid.safeParse(req.params.draftId);
    if (!parsedId.success) return res.status(400).json({ error: 'INVALID_DRAFT_ID' });
    const rows = await withTenant(req.user!.institutionId!, client => client.query(
      `SELECT draft_id AS "draftId", version, payload, created_at AS "createdAt"
       FROM exam_builder_drafts
       WHERE institution_id=$1 AND teacher_id=$2 AND draft_id=$3
         AND coalesce(payload->>'resourceType', '') = ''
       ORDER BY version DESC LIMIT 30`,
      [req.user!.institutionId, req.user!.id, parsedId.data]
    ));
    res.json({ versions: rows.rows });
  } catch (error) { next(error); }
});

teacherExamsRouter.post('/drafts', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsed = draftSaveSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_DRAFT', details: parsed.error.flatten() });
    const payloadText = JSON.stringify(parsed.data.payload);
    if (Buffer.byteLength(payloadText, 'utf8') > 900_000) {
      return res.status(413).json({ error: 'DRAFT_TOO_LARGE' });
    }
    const saved = await withTenant(req.user!.institutionId!, async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [parsed.data.draftId]);
      const latest = await client.query(
        `SELECT version, payload FROM exam_builder_drafts
         WHERE institution_id=$1 AND teacher_id=$2 AND draft_id=$3
           AND coalesce(payload->>'resourceType', '') = ''
         ORDER BY version DESC LIMIT 1`,
        [req.user!.institutionId, req.user!.id, parsed.data.draftId]
      );
      const previous = latest.rows[0];
      if (previous && JSON.stringify(previous.payload) === payloadText) {
        return { version: previous.version, unchanged: true };
      }
      const version = Number(previous?.version ?? 0) + 1;
      await client.query(
        `INSERT INTO exam_builder_drafts
          (institution_id, teacher_id, draft_id, version, payload)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [req.user!.institutionId, req.user!.id, parsed.data.draftId, version, payloadText]
      );
      return { version, unchanged: false };
    });
    res.status(200).json({ ok: true, ...saved });
  } catch (error) { next(error); }
});

teacherExamsRouter.get('/', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const exams = await withTenant(req.user!.institutionId!, client => client.query(
      `SELECT e.id, e.title, e.status, e.duration_minutes AS "durationMinutes",
              e.scheduled_date AS "scheduledDate", e.actual_started_at AS "actualStartedAt", e.actual_stopped_at AS "actualStoppedAt",
              e.total_points AS "totalPoints",
              count(DISTINCT ea.student_id)::int AS "assignedStudents",
              count(DISTINCT a.student_id)::int AS "attemptedStudents",
              count(DISTINCT a.student_id) FILTER (WHERE a.status IN ('submitted','auto_submitted'))::int AS "submittedStudents",
              count(DISTINCT eq.question_id)::int AS "questionCount"
       FROM examinations e
       LEFT JOIN exam_assignments ea ON ea.exam_id=e.id AND ea.institution_id=e.institution_id
       LEFT JOIN exam_attempts a ON a.exam_id=e.id AND a.student_id=ea.student_id AND a.institution_id=e.institution_id
       LEFT JOIN exam_questions eq ON eq.exam_id=e.id
       WHERE e.institution_id=$1 AND e.created_by=$2
       GROUP BY e.id ORDER BY e.title LIMIT 100`,
      [req.user!.institutionId, req.user!.id]
    ));
    res.json({ exams: exams.rows });
  } catch (error) { next(error); }
});

teacherExamsRouter.post('/', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_EXAM', details: parsed.error.flatten() });
    const input = parsed.data;
    const institutionId = req.user!.institutionId!;
    const result = await withTenant(institutionId, async client => {
      const subject = await client.query(
        'SELECT id FROM subjects WHERE id=$1 AND institution_id=$2',
        [input.subjectId, institutionId]
      );
      if (!subject.rowCount) return { error: 'SUBJECT_NOT_FOUND' as const };
      const students = await client.query(
        `SELECT id FROM users
         WHERE institution_id=$1 AND role::text='student' AND is_active=true
           AND id=ANY($2::uuid[])`,
        [institutionId, input.studentIds]
      );
      if (students.rowCount !== input.studentIds.length) return { error: 'INVALID_STUDENT_SELECTION' as const };

      const totalPoints = input.questions.reduce((sum, q) => sum + q.points, 0);
      const status = input.publish ? 'published' : 'draft';
      const exam = await client.query(
        `INSERT INTO examinations
          (institution_id, subject_id, title, instructions, status, scheduled_date,
           duration_minutes, total_points, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING id, title, status`,
        [institutionId, input.subjectId, input.title, input.instructions, status,
         input.scheduledDate ?? null, input.durationMinutes, totalPoints, req.user!.id]
      );
      const examId = exam.rows[0].id;
      const bank = await client.query(
        `INSERT INTO question_banks(institution_id, subject_id, title, created_by)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [institutionId, input.subjectId, input.title + ' — Exam Questions', req.user!.id]
      );
      for (let index = 0; index < input.questions.length; index++) {
        const q = input.questions[index];
        const created = await client.query(
          `INSERT INTO questions(institution_id, bank_id, question_type, prompt, options, answer_key, points)
           VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7) RETURNING id`,
          [institutionId, bank.rows[0].id, q.type, q.prompt, JSON.stringify(q.options),
           q.answerKey === undefined || q.answerKey === null ? null : JSON.stringify(q.answerKey), q.points]
        );
        await client.query(
          'INSERT INTO exam_questions(exam_id, question_id, position, points_override) VALUES ($1,$2,$3,$4)',
          [examId, created.rows[0].id, index + 1, q.points]
        );
      }
      for (const studentId of input.studentIds) {
        await client.query(
          'INSERT INTO exam_assignments(institution_id, exam_id, student_id, assigned_by) VALUES ($1,$2,$3,$4)',
          [institutionId, examId, studentId, req.user!.id]
        );
      }
      return { exam: exam.rows[0], totalPoints, assignedStudents: students.rowCount, questionCount: input.questions.length };
    });
    if ('error' in result) return res.status(result.error === 'SUBJECT_NOT_FOUND' ? 404 : 400).json({ error: result.error });
    res.status(201).json(result);
  } catch (error) { next(error); }
});


teacherExamsRouter.post('/:examId/publish', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsedId = uuid.safeParse(req.params.examId);
    if (!parsedId.success) return res.status(400).json({ error: 'INVALID_EXAM_ID' });
    const result = await withTenant(req.user!.institutionId!, async client => {
      const exam = await client.query(
        `SELECT id, status FROM examinations
         WHERE id=$1 AND institution_id=$2 AND created_by=$3
         FOR UPDATE`,
        [parsedId.data, req.user!.institutionId, req.user!.id]
      );
      if (!exam.rowCount) return { error: 'EXAM_NOT_FOUND' as const };
      if (exam.rows[0].status !== 'draft') return { error: 'EXAM_NOT_DRAFT' as const };
      const counts = await client.query(
        `SELECT COUNT(DISTINCT ea.student_id)::int AS assigned_students,
                COUNT(DISTINCT eq.question_id)::int AS question_count
         FROM examinations e
         LEFT JOIN exam_assignments ea ON ea.exam_id=e.id AND ea.institution_id=e.institution_id
         LEFT JOIN exam_questions eq ON eq.exam_id=e.id
         WHERE e.id=$1 AND e.institution_id=$2`,
        [parsedId.data, req.user!.institutionId]
      );
      const assignedStudents = Number(counts.rows[0].assigned_students);
      const questionCount = Number(counts.rows[0].question_count);
      if (!assignedStudents || !questionCount) return { error: 'EXAM_NOT_READY_TO_PUBLISH' as const, assignedStudents, questionCount };
      await client.query(
        `UPDATE examinations SET status='published' WHERE id=$1 AND institution_id=$2`,
        [parsedId.data, req.user!.institutionId]
      );
      return { published: true, examId: parsedId.data, assignedStudents, questionCount };
    });
    if ('error' in result) {
      const status = result.error === 'EXAM_NOT_FOUND' ? 404 : result.error === 'EXAM_NOT_DRAFT' ? 409 : 422;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (error) { next(error); }
});


// Teacher starts a published examination. Server time is authoritative.
teacherExamsRouter.post('/:examId/start', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsedId = uuid.safeParse(req.params.examId);
    if (!parsedId.success) return res.status(400).json({ error: 'INVALID_EXAM_ID' });
    const result = await withTenant(req.user!.institutionId!, async client => {
      const exam = await client.query(
        'SELECT id,status FROM examinations WHERE id=$1 AND institution_id=$2 AND created_by=$3 FOR UPDATE',
        [parsedId.data, req.user!.institutionId, req.user!.id]
      );
      if (!exam.rowCount) return { error: 'EXAM_NOT_FOUND' as const };
      if (exam.rows[0].status !== 'published') return { error: 'EXAM_NOT_READY_TO_START' as const, status: exam.rows[0].status };
      const started = await client.query(
        "UPDATE examinations SET status='in_progress',actual_started_at=now(),actual_stopped_at=NULL WHERE id=$1 AND institution_id=$2 RETURNING id,status,actual_started_at AS \"actualStartedAt\"",
        [parsedId.data, req.user!.institutionId]
      );
      await client.query("INSERT INTO audit_events(institution_id,actor_id,event_type,target_type,target_id,metadata) VALUES($1,$2,'exam.teacher_started','examination',$3,'{}'::jsonb)", [req.user!.institutionId, req.user!.id, parsedId.data]);
      return { started: true, exam: started.rows[0] };
    });
    if ('error' in result) return res.status(result.error === 'EXAM_NOT_FOUND' ? 404 : 409).json(result);
    res.json(result);
  } catch (error) { next(error); }
});

// Teacher stops the whole examination and closes unfinished student attempts.
teacherExamsRouter.post('/:examId/stop', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsedId = uuid.safeParse(req.params.examId);
    if (!parsedId.success) return res.status(400).json({ error: 'INVALID_EXAM_ID' });
    const result = await withTenant(req.user!.institutionId!, async client => {
      const exam = await client.query('SELECT id,status FROM examinations WHERE id=$1 AND institution_id=$2 AND created_by=$3 FOR UPDATE', [parsedId.data, req.user!.institutionId, req.user!.id]);
      if (!exam.rowCount) return { error: 'EXAM_NOT_FOUND' as const };
      if (exam.rows[0].status !== 'in_progress') return { error: 'EXAM_NOT_RUNNING' as const, status: exam.rows[0].status };
      const stopped = await client.query("UPDATE examinations SET status='completed',actual_stopped_at=now() WHERE id=$1 AND institution_id=$2 RETURNING id,status,actual_stopped_at AS \"actualStoppedAt\"", [parsedId.data, req.user!.institutionId]);
      const closed = await client.query("UPDATE exam_attempts SET status='auto_submitted',submitted_at=now(),ended_reason='teacher_stopped' WHERE exam_id=$1 AND institution_id=$2 AND status='in_progress'", [parsedId.data, req.user!.institutionId]);
      await client.query("INSERT INTO audit_events(institution_id,actor_id,event_type,target_type,target_id,metadata) VALUES($1,$2,'exam.teacher_stopped','examination',$3,$4::jsonb)", [req.user!.institutionId, req.user!.id, parsedId.data, JSON.stringify({ closedAttempts: closed.rowCount ?? 0 })]);
      return { stopped: true, exam: stopped.rows[0], closedAttempts: closed.rowCount ?? 0 };
    });
    if ('error' in result) return res.status(result.error === 'EXAM_NOT_FOUND' ? 404 : 409).json(result);
    res.json(result);
  } catch (error) { next(error); }
});
// Full exam review: question details, assigned learners, scores and proctoring review metadata.
teacherExamsRouter.get('/:examId', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsedId = uuid.safeParse(req.params.examId);
    if (!parsedId.success) return res.status(400).json({ error: 'INVALID_EXAM_ID' });
    const data = await withTenant(req.user!.institutionId!, async client => {
      const exam = await client.query(
        `SELECT e.id, e.title, e.instructions, e.status, e.scheduled_date AS "scheduledDate", e.actual_started_at AS "actualStartedAt",
                e.actual_stopped_at AS "actualStoppedAt", e.duration_minutes AS "durationMinutes",
                e.total_points AS "totalPoints", s.name AS "subjectName"
         FROM examinations e LEFT JOIN subjects s ON s.id=e.subject_id
         WHERE e.id=$1 AND e.institution_id=$2 AND e.created_by=$3`,
        [parsedId.data, req.user!.institutionId, req.user!.id]
      );
      if (!exam.rowCount) return null;
      const questions = await client.query(
        `SELECT q.id, eq.position, q.question_type AS type, q.prompt,
                q.options, COALESCE(eq.points_override,q.points) AS points
         FROM exam_questions eq JOIN questions q ON q.id=eq.question_id
         WHERE eq.exam_id=$1 ORDER BY eq.position`,
        [parsedId.data]
      );
      const students = await client.query(
        `SELECT u.id, u.full_name AS "fullName", u.sdms_code AS "sdmsCode",
                c.name AS "className", ea.assigned_at AS "assignedAt",
                a.id AS "attemptId", a.status AS "attemptStatus",
                a.started_at AS "startedAt", a.submitted_at AS "submittedAt",
                a.score, r.status AS "identityReviewStatus",
                r.match_result AS "identityMatchResult",
                COALESCE(sig.signal_count,0)::int AS "integritySignalCount"
         FROM exam_assignments ea
         JOIN users u ON u.id=ea.student_id AND u.institution_id=ea.institution_id
         LEFT JOIN institution_classes c ON c.id=u.class_id AND c.institution_id=u.institution_id
         LEFT JOIN exam_attempts a ON a.exam_id=ea.exam_id AND a.student_id=u.id AND a.institution_id=ea.institution_id
         LEFT JOIN student_identity_match_reviews r ON r.attempt_id=a.id AND r.student_id=u.id AND r.institution_id=ea.institution_id
         LEFT JOIN LATERAL (
           SELECT count(*) AS signal_count FROM exam_integrity_signals es
           WHERE es.attempt_id=a.id AND es.institution_id=ea.institution_id
         ) sig ON true
         WHERE ea.exam_id=$1 AND ea.institution_id=$2
         ORDER BY u.full_name`,
        [parsedId.data, req.user!.institutionId]
      );
      return { exam: exam.rows[0], questions: questions.rows, students: students.rows };
    });
    if (!data) return res.status(404).json({ error: 'EXAM_NOT_FOUND' });
    res.setHeader('Cache-Control', 'no-store');
    res.json(data);
  } catch (error) { next(error); }
});

// Only untouched drafts can be permanently deleted. Any attempt/history blocks deletion.
teacherExamsRouter.delete('/:examId', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsedId = uuid.safeParse(req.params.examId);
    if (!parsedId.success) return res.status(400).json({ error: 'INVALID_EXAM_ID' });
    const result = await withTenant(req.user!.institutionId!, async client => {
      const exam = await client.query(
        `SELECT id, title, status FROM examinations
         WHERE id=$1 AND institution_id=$2 AND created_by=$3 FOR UPDATE`,
        [parsedId.data, req.user!.institutionId, req.user!.id]
      );
      if (!exam.rowCount) return { error: 'EXAM_NOT_FOUND' as const };
      if (exam.rows[0].status !== 'draft') return { error: 'ONLY_DRAFTS_CAN_BE_DELETED' as const };
      const attempts = await client.query(
        'SELECT count(*)::int AS count FROM exam_attempts WHERE exam_id=$1 AND institution_id=$2',
        [parsedId.data, req.user!.institutionId]
      );
      if (Number(attempts.rows[0].count) > 0) return { error: 'EXAM_HAS_ATTEMPTS' as const };
      const bankIds = await client.query(
        `SELECT DISTINCT q.bank_id AS id FROM exam_questions eq
         JOIN questions q ON q.id=eq.question_id WHERE eq.exam_id=$1`,
        [parsedId.data]
      );
      await client.query('DELETE FROM examinations WHERE id=$1 AND institution_id=$2', [parsedId.data, req.user!.institutionId]);
      for (const row of bankIds.rows) {
        await client.query(
          `DELETE FROM question_banks b WHERE b.id=$1 AND b.created_by=$2
           AND NOT EXISTS (SELECT 1 FROM questions q JOIN exam_questions eq ON eq.question_id=q.id WHERE q.bank_id=b.id)`,
          [row.id, req.user!.id]
        );
      }
      return { deleted: true };
    });
    if ('error' in result) {
      const status = result.error === 'EXAM_NOT_FOUND' ? 404 : 409;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (error) { next(error); }
});
