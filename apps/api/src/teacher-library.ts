import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRoles } from './auth.js';
import { withTenant } from './db.js';

export const teacherLibraryRouter = Router();
const teacherOnly = [requireAuth, requireRoles('teacher')];
const uuid = z.string().uuid();
teacherLibraryRouter.get('/documents', ...teacherOnly, async (req, res, next) => {
  try {
    const result = await withTenant(req.user!.institutionId!, client => client.query(
      `SELECT b.id, s.id AS "subjectId", b.file_name AS "fileName",
              b.file_size_bytes AS "fileSizeBytes", b.created_at AS "createdAt",
              b.subject_name AS "subjectName", b.title, b.grade_level AS "gradeLevel",
              coalesce(b.pathway, 'all') AS pathway,
              coalesce(b.resource_type, 'student_book') AS "resourceType",
              b.publisher, b.edition, b.source_platform AS "sourcePlatform",
              b.source_url AS "sourceUrl", b.curriculum_version AS "curriculumVersion",
              b.unit_topics AS "unitTopics"
       FROM platform_textbooks b
       JOIN subjects s ON s.institution_id=$1
         AND (s.code=b.subject_code OR lower(s.name)=lower(b.subject_name))
       WHERE b.is_published=true
       ORDER BY b.subject_name, b.grade_level NULLS FIRST, b.title`,
      [req.user!.institutionId]
    ));
    res.json({ documents: result.rows });
  } catch (error) { next(error); }
});

teacherLibraryRouter.post('/documents', ...teacherOnly, async (_req, res) => {
  res.status(410).json({ error: 'CENTRAL_LIBRARY_ONLY', message: 'Textbooks are managed centrally by Platform Admin. Use AI Exam Assistant to find the correct book automatically.' });
});

teacherLibraryRouter.delete('/documents/:documentId', ...teacherOnly, async (_req, res) => {
  res.status(410).json({ error: 'CENTRAL_LIBRARY_ONLY', message: 'Teachers cannot remove shared textbooks. Contact Platform Admin.' });
});
