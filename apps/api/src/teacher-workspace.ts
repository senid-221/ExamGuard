import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRoles } from './auth.js';
import { withTenant } from './db.js';

export const teacherWorkspaceRouter = Router();
const selectionSchema = z.object({
  classIds: z.array(z.string().uuid()).min(1).max(40)
});
const resourceSchema = z.object({
  draftId: z.string().uuid(),
  payload: z.object({
    resourceType: z.enum(['lesson_plan', 'quiz', 'report']),
    resourceId: z.string().trim().min(1).max(120),
    item: z.record(z.unknown()),
    deleted: z.boolean().optional().default(false)
  })
});


teacherWorkspaceRouter.get('/options', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const institutionId = req.user!.institutionId!;
    const data = await withTenant(institutionId, async client => {
      // Keep the default S1-S6 parent classes available even if an IT Teacher
      // has not opened the Classes & Students page yet.
      await client.query(
        `INSERT INTO institution_classes(institution_id, grade, name, created_by)
         SELECT $1, grade, 'S' || grade::text, $2
         FROM generate_series(1, 6) AS series(grade)
         ON CONFLICT(institution_id, name) DO NOTHING`,
        [institutionId, req.user!.id]
      );
      // Seed the Rwanda national curriculum catalogue for this institution.
      // Stable codes and ON CONFLICT make this safe to run on every workspace load.
      await client.query(`
        INSERT INTO subjects (institution_id, name, code)
        SELECT $1, catalogue.name, catalogue.code
        FROM (VALUES
          ('Kinyarwanda', 'RW-KINYARWANDA'),
          ('Rwanda Sign Language', 'RW-SIGN-LANGUAGE'),
          ('English', 'RW-ENGLISH'),
          ('French', 'RW-FRENCH'),
          ('Kiswahili', 'RW-KISWAHILI'),
          ('Mathematics', 'RW-MATHEMATICS'),
          ('Basic Mathematics', 'RW-BASIC-MATHS'),
          ('Social Studies and Religious Education', 'RW-SOCIAL-RELIGIOUS'),
          ('Science and Elementary Technology (SET)', 'RW-SET'),
          ('Creative Arts (Fine Arts and Music)', 'RW-CREATIVE-ARTS'),
          ('Physical Education and Sports', 'RW-PE-SPORTS'),
          ('Co-curricular Activities', 'RW-CO-CURRICULAR'),
          ('Physics', 'RW-PHYSICS'),
          ('Chemistry', 'RW-CHEMISTRY'),
          ('Biology and Health Sciences', 'RW-BIOLOGY-HEALTH'),
          ('Geography and Environment', 'RW-GEOGRAPHY-ENV'),
          ('Geography', 'RW-GEOGRAPHY'),
          ('History and Citizenship', 'RW-HISTORY-CITIZENSHIP'),
          ('History', 'RW-HISTORY'),
          ('Entrepreneurship', 'RW-ENTREPRENEURSHIP'),
          ('Information and Communication Technology (ICT)', 'RW-ICT'),
          ('Religion and Ethics', 'RW-RELIGION-ETHICS'),
          ('Music, Dance and Drama', 'RW-MUSIC-DANCE-DRAMA'),
          ('Fine Arts and Crafts', 'RW-FINE-ARTS-CRAFTS'),
          ('Home Sciences', 'RW-HOME-SCIENCES'),
          ('Farming (Agriculture and Animal Husbandry)', 'RW-FARMING'),
          ('Psychology', 'RW-PSYCHOLOGY'),
          ('Literature in English', 'RW-LITERATURE-ENGLISH'),
          ('Economics', 'RW-ECONOMICS'),
          ('General and Religious Studies', 'RW-GENERAL-RELIGIOUS'),
          ('Financial Accounting', 'RW-FINANCIAL-ACCOUNTING'),
          ('Management Accounting', 'RW-MANAGEMENT-ACCOUNTING'),
          ('Taxation', 'RW-TAXATION'),
          ('Auditing', 'RW-AUDITING'),
          ('General Studies and Communication Skills', 'RW-GENERAL-COMMS'),
          ('Mathematics for Accounting', 'RW-MATHS-ACCOUNTING'),
          ('ICT in Accounting', 'RW-ICT-ACCOUNTING'),
          ('Fundamentals of Nursing', 'RW-NURSING-FUNDAMENTALS'),
          ('Clinical Attachment', 'RW-CLINICAL-ATTACHMENT'),
          ('Holiday Clinical Placement', 'RW-CLINICAL-PLACEMENT'),
          ('Ethics and Professional Code of Conduct', 'RW-PROFESSIONAL-ETHICS'),
          ('Medical Pathologies and Infectious Diseases', 'RW-MEDICAL-PATHOLOGIES'),
          ('Surgical Pathologies', 'RW-SURGICAL-PATHOLOGIES'),
          ('Pharmacology', 'RW-PHARMACOLOGY'),
          ('Maternal and Child Health', 'RW-MATERNAL-CHILD-HEALTH'),
          ('Citizenship', 'RW-CITIZENSHIP')
        ) AS catalogue(name, code)
        ON CONFLICT (institution_id, code) DO NOTHING
      `, [institutionId]);
      // Use one query at a time on this checked-out pg client.
      const institution = await client.query(
        'SELECT id, name FROM institutions WHERE id=$1',
        [institutionId]
      );
      const subjects = await client.query(
        'SELECT id, name, code FROM subjects WHERE institution_id=$1 ORDER BY name',
        [institutionId]
      );
      const classes = await client.query(
        `SELECT c.id, c.name, c.grade, c.section, c.parent_id AS "parentId",
                count(u.id)::int AS "studentCount"
         FROM institution_classes c
         LEFT JOIN users u ON u.class_id=c.id AND u.role::text='student'
         WHERE c.institution_id=$1
         GROUP BY c.id
         ORDER BY c.grade, c.parent_id NULLS FIRST, c.section NULLS FIRST`,
        [institutionId]
      );
      return { institution: institution.rows[0] ?? null, subjects: subjects.rows, classes: classes.rows };
    });
    res.json(data);
  } catch (error) { next(error); }
});

teacherWorkspaceRouter.post('/students', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsed = selectionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_SELECTION', details: parsed.error.flatten() });
    const institutionId = req.user!.institutionId!;
    const students = await withTenant(institutionId, async client => {
      const classes = await client.query(
        `WITH RECURSIVE selected_classes AS (
           SELECT id, parent_id FROM institution_classes
           WHERE institution_id=$1 AND id=ANY($2::uuid[])
           UNION
           SELECT child.id, child.parent_id FROM institution_classes child
           JOIN selected_classes parent ON child.parent_id=parent.id
           WHERE child.institution_id=$1
         )
         SELECT id FROM selected_classes`,
        [institutionId, parsed.data.classIds]
      );
      if (!classes.rowCount) return [];
      const classIds = classes.rows.map(row => row.id);
      const result = await client.query(
        `SELECT id, full_name AS "fullName", sdms_code AS "sdmsCode", class_id AS "classId"
         FROM users
         WHERE institution_id=$1 AND role::text='student'
           AND is_active=true AND class_id=ANY($2::uuid[])
         ORDER BY full_name`,
        [institutionId, classIds]
      );
      return result.rows;
    });
    res.json({ students });
  } catch (error) { next(error); }
});


// Teacher lesson plans, quizzes and reports use the existing tenant-scoped,
// versioned JSON draft store. No new database or migration is required.
teacherWorkspaceRouter.get('/resources', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const result = await withTenant(req.user!.institutionId!, client => client.query(
      `WITH latest AS (
         SELECT DISTINCT ON (draft_id) draft_id AS "draftId", version, payload,
                created_at AS "updatedAt"
         FROM exam_builder_drafts
         WHERE institution_id=$1 AND teacher_id=$2
           AND payload->>'resourceType' IN ('lesson_plan', 'quiz', 'report')
         ORDER BY draft_id, version DESC
       )
       SELECT * FROM latest
       WHERE coalesce(payload->>'deleted', 'false') <> 'true'
       ORDER BY "updatedAt" DESC
       LIMIT 200`,
      [req.user!.institutionId, req.user!.id]
    ));
    res.json({ resources: result.rows });
  } catch (error) { next(error); }
});

teacherWorkspaceRouter.post('/resources', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsed = resourceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'INVALID_WORKSPACE_RESOURCE', details: parsed.error.flatten() });
    const payloadText = JSON.stringify(parsed.data.payload);
    if (Buffer.byteLength(payloadText, 'utf8') > 900_000) return res.status(413).json({ error: 'RESOURCE_TOO_LARGE' });
    const saved = await withTenant(req.user!.institutionId!, async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [parsed.data.draftId]);
      const latest = await client.query(
        `SELECT version, payload = $4::jsonb AS unchanged FROM exam_builder_drafts
         WHERE institution_id=$1 AND teacher_id=$2 AND draft_id=$3
         ORDER BY version DESC LIMIT 1`,
        [req.user!.institutionId, req.user!.id, parsed.data.draftId, payloadText]
      );
      const previous = latest.rows[0];
      if (previous?.unchanged) {
        return { version: previous.version, unchanged: true };
      }
      const version = Number(previous?.version ?? 0) + 1;
      await client.query(
        `INSERT INTO exam_builder_drafts (institution_id, teacher_id, draft_id, version, payload)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [req.user!.institutionId, req.user!.id, parsed.data.draftId, version, payloadText]
      );
      return { version, unchanged: false };
    });
    res.json({ ok: true, ...saved });
  } catch (error) { next(error); }
});

teacherWorkspaceRouter.delete('/resources/:draftId', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const parsedId = z.string().uuid().safeParse(req.params.draftId);
    if (!parsedId.success) return res.status(400).json({ error: 'INVALID_RESOURCE_ID' });
    const result = await withTenant(req.user!.institutionId!, async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [parsedId.data]);
      const latest = await client.query(
        `SELECT version, payload FROM exam_builder_drafts
         WHERE institution_id=$1 AND teacher_id=$2 AND draft_id=$3
         ORDER BY version DESC LIMIT 1`,
        [req.user!.institutionId, req.user!.id, parsedId.data]
      );
      const previous = latest.rows[0];
      if (!previous || !['lesson_plan', 'quiz', 'report'].includes(previous.payload?.resourceType)) return false;
      const payloadText = JSON.stringify({ ...previous.payload, deleted: true });
      await client.query(
        `INSERT INTO exam_builder_drafts (institution_id, teacher_id, draft_id, version, payload)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [req.user!.institutionId, req.user!.id, parsedId.data, Number(previous.version) + 1, payloadText]
      );
      return true;
    });
    if (!result) return res.status(404).json({ error: 'RESOURCE_NOT_FOUND' });
    res.json({ deleted: true });
  } catch (error) { next(error); }
});


// Teacher-only, tenant-scoped student directory with stable row numbering.
teacherWorkspaceRouter.get('/students', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim().slice(0, 100);
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    if (classId && !z.string().uuid().safeParse(classId).success) return res.status(400).json({ error: 'INVALID_CLASS_ID' });
    const students = await withTenant(req.user!.institutionId!, client => client.query(
      `SELECT row_number() OVER (ORDER BY u.full_name, u.id)::int AS number,
              u.id, u.full_name AS "fullName", u.sdms_code AS "sdmsCode",
              u.email, u.is_active AS "isActive", u.created_at AS "createdAt",
              c.id AS "classId", c.name AS "className"
       FROM users u LEFT JOIN institution_classes c
         ON c.id=u.class_id AND c.institution_id=u.institution_id
       WHERE u.institution_id=$1 AND u.role::text='student'
         AND ($2='' OR u.full_name ILIKE '%' || $2 || '%' OR COALESCE(u.sdms_code,'') ILIKE '%' || $2 || '%')
         AND ($3='' OR u.class_id=$3::uuid)
       ORDER BY u.full_name, u.id LIMIT 300`,
      [req.user!.institutionId, q, classId]
    ));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ students: students.rows });
  } catch (error) { next(error); }
});

teacherWorkspaceRouter.get('/students/:studentId', requireAuth, requireRoles('teacher'), async (req, res, next) => {
  try {
    const studentId = z.string().uuid().safeParse(req.params.studentId);
    if (!studentId.success) return res.status(400).json({ error: 'INVALID_STUDENT_ID' });
    const data = await withTenant(req.user!.institutionId!, async client => {
      const profile = await client.query(
        `SELECT u.id, u.full_name AS "fullName", u.sdms_code AS "sdmsCode",
                u.email, u.is_active AS "isActive", u.created_at AS "createdAt",
                u.must_change_password AS "mustChangePassword",
                c.name AS "className", c.grade, c.section
         FROM users u LEFT JOIN institution_classes c
           ON c.id=u.class_id AND c.institution_id=u.institution_id
         WHERE u.id=$1 AND u.institution_id=$2 AND u.role::text='student'`,
        [studentId.data, req.user!.institutionId]
      );
      if (!profile.rowCount) return null;
      const history = await client.query(
        `SELECT e.id AS "examId", e.title, s.name AS "subjectName",
                e.total_points AS "totalPoints", a.status,
                a.score, a.started_at AS "startedAt", a.submitted_at AS "submittedAt",
                r.status AS "identityReviewStatus", r.match_result AS "identityMatchResult",
                COALESCE(sig.signal_count,0)::int AS "integritySignalCount"
         FROM exam_assignments ea JOIN examinations e
           ON e.id=ea.exam_id AND e.institution_id=ea.institution_id
         LEFT JOIN subjects s ON s.id=e.subject_id
         LEFT JOIN exam_attempts a ON a.exam_id=e.id AND a.student_id=ea.student_id AND a.institution_id=ea.institution_id
         LEFT JOIN student_identity_match_reviews r
           ON r.attempt_id=a.id AND r.student_id=ea.student_id AND r.institution_id=ea.institution_id
         LEFT JOIN LATERAL (
           SELECT count(*) AS signal_count FROM exam_integrity_signals es
           WHERE es.attempt_id=a.id AND es.institution_id=ea.institution_id
         ) sig ON true
         WHERE ea.student_id=$1 AND ea.institution_id=$2
         ORDER BY e.starts_at DESC NULLS LAST, ea.assigned_at DESC`,
        [studentId.data, req.user!.institutionId]
      );
      const totals = await client.query(
        `SELECT count(*)::int AS assigned,
                count(a.id)::int AS attempted,
                count(a.id) FILTER (WHERE a.status IN ('submitted','auto_submitted','graded'))::int AS submitted,
                count(a.id) FILTER (WHERE a.status='auto_submitted')::int AS auto_submitted,
                count(a.id) FILTER (WHERE a.status='graded')::int AS graded,
                count(*) FILTER (WHERE a.id IS NULL)::int AS missed,
                COALESCE(avg(a.score / NULLIF(e.total_points,0) * 100)
                  FILTER (WHERE a.score IS NOT NULL AND e.total_points>0),0)::numeric(6,2) AS "averagePercent"
         FROM exam_assignments ea JOIN examinations e ON e.id=ea.exam_id
         LEFT JOIN exam_attempts a ON a.exam_id=e.id AND a.student_id=ea.student_id AND a.institution_id=ea.institution_id
         WHERE ea.student_id=$1 AND ea.institution_id=$2`,
        [studentId.data, req.user!.institutionId]
      );
      const signals = await client.query(
        `SELECT es.id, es.event_type AS "eventType", es.confidence, es.detail,
                es.review_status AS "reviewStatus", es.review_note AS "reviewNote",
                es.created_at AS "createdAt"
         FROM exam_integrity_signals es JOIN exam_attempts a ON a.id=es.attempt_id
         WHERE es.student_id=$1 AND es.institution_id=$2
           AND EXISTS (SELECT 1 FROM examinations e WHERE e.id=a.exam_id AND e.created_by=$3)
         ORDER BY es.created_at DESC LIMIT 100`,
        [studentId.data, req.user!.institutionId, req.user!.id]
      );
      return { student: profile.rows[0], summary: totals.rows[0], exams: history.rows, integritySignals: signals.rows };
    });
    if (!data) return res.status(404).json({ error: 'STUDENT_NOT_FOUND' });
    res.setHeader('Cache-Control', 'no-store');
    res.json(data);
  } catch (error) { next(error); }
});
