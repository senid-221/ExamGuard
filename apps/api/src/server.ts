import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { authRouter } from './routes/auth.js';
import { studentsRouter } from './students.js';
import { examSecurityRouter } from './exam-security.js';
import { examsRouter } from './exams.js';
import { identityRouter } from './identity.js';
import { resultsRouter } from './results.js';
import { aiRouter } from './ai.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '2.5mb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'examguard-api', version: '0.2.0' }));
app.get('/api/platform', (_req, res) => res.json({
  name: 'ExamGuard', mode: 'multi-tenant',
  modules: ['institutions', 'users', 'question-bank', 'examinations', 'results']
}));
app.use('/api/auth', authRouter);
app.use('/api/students', studentsRouter);
app.use('/api/exam-security', examSecurityRouter);
app.use('/api/exams', examsRouter);
app.use('/api/identity', identityRouter);
app.use('/api/results', resultsRouter);
app.use('/api/ai', aiRouter);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'INTERNAL_SERVER_ERROR', message: 'An unexpected error occurred.' });
});

const port = Number(process.env.PORT ?? 4000);
app.listen(port, '0.0.0.0', () => console.log(`ExamGuard API listening on :${port}`));
