import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRoles } from './auth.js';
import { withTenant } from './db.js';

export const teacherWorkspaceRouter = Router();
const selectionSchema = z.object({
  subjectId: z.string().uuid(),
  classIds: z.array(z.string().uuid()).min(1).max(40)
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
         LEFT JOIN users u ON u.class_id=c.id AND u.role::text='student' AND u.is_active=true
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
      const subject = await client.query(
        'SELECT id FROM subjects WHERE id=$1 AND institution_id=$2',
        [parsed.data.subjectId, institutionId]
      );
      if (!subject.rowCount) return null;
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
         WHERE institution_id=$1 AND role::text='student' AND is_active=true
           AND class_id=ANY($2::uuid[])
         ORDER BY full_name`,
        [institutionId, classIds]
      );
      return result.rows;
    });
    if (students === null) return res.status(404).json({ error: 'SUBJECT_NOT_FOUND' });
    res.json({ students });
  } catch (error) { next(error); }
});
