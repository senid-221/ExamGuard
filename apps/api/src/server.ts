import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authRouter } from './routes/auth.js';
import { studentsRouter, logIdentityPhotoEncryptionConfiguration } from './students.js';
import { examSecurityRouter } from './exam-security.js';
import { examsRouter } from './exams.js';
import { identityRouter } from './identity.js';
import { resultsRouter } from './results.js';
import { aiRouter } from './ai.js';
import { institutionsRouter } from './institutions.js';
import { staffRouter } from './staff.js';
import { classesRouter } from './classes.js';
import { teacherWorkspaceRouter } from './teacher-workspace.js';
import { teacherLibraryRouter } from './teacher-library.js';
import { teacherTextbooksRouter } from './teacher-textbooks.js';
import { teacherExamsRouter } from './teacher-exams.js';
import { teacherStudioRouter } from './teacher-studio.js';
import { bootstrapPlatformAdmin } from './platform-admin-bootstrap.js';
import { kioskRouter } from './kiosk.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: process.env.WEB_ORIGIN ?? true, credentials: true }));
app.use(express.json({ limit: '72mb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'examguard-api', version: '0.2.0' }));
app.get('/api/platform', (_req, res) => res.json({
  name: 'ExamGuard', mode: 'multi-tenant',
  modules: ['institutions', 'users', 'question-bank', 'examinations', 'results']
}));
app.use('/api/auth', authRouter);
app.use('/api/institutions', institutionsRouter);
app.use('/api/staff', staffRouter);
app.use('/api/classes', classesRouter);
app.use('/api/teacher-workspace', teacherWorkspaceRouter);
app.use('/api/teacher-library', teacherLibraryRouter);
app.use('/api/teacher-library', teacherTextbooksRouter);
app.use('/api/teacher-exams', teacherExamsRouter);
app.use('/api/teacher-studio', teacherStudioRouter);
app.use('/api/students', studentsRouter);
app.use('/api/exam-security', examSecurityRouter);
app.use('/api/exams', examsRouter);
app.use('/api/identity', identityRouter);
app.use('/api/results', resultsRouter);
app.use('/api/ai', aiRouter);
app.use('/api/kiosk', kioskRouter);

// In the Hostinger deployment bundle, the Vite build is assembled into dist/public.
const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const webDirectory = path.join(currentDirectory, 'public');
app.use(express.static(webDirectory));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(webDirectory, 'index.html'), (error) => {
    if (error) next(error);
  });
});

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred.' });
});

const port = Number(process.env.PORT ?? 4000);

// Bind the HTTP port before doing database-backed bootstrap work. Hostinger expects
// the application to listen promptly; bcrypt and the first platform DB query may
// otherwise exceed its startup watchdog and trigger an unnecessary restart.
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`ExamGuard listening on :${port}`);
  logIdentityPhotoEncryptionConfiguration();

  // Bootstrap is safe to retry on the next process start. Keep the API available
  // if the platform database is temporarily unavailable, and report the failure.
  void bootstrapPlatformAdmin().catch((error) => {
    console.error('ExamGuard Platform Admin bootstrap failed after server startup:', error);
  });
});

server.on('error', (error) => {
  console.error('ExamGuard HTTP server failed:', error);
  process.exitCode = 1;
});
