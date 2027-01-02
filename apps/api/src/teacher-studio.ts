import { Router, type Response } from 'express';
import mammoth from 'mammoth';
import { z } from 'zod';
import { requireAuth, requireRoles } from './auth.js';

export const teacherStudioRouter = Router();

const teacherOnly = [requireAuth, requireRoles('teacher', 'institution_admin')];
const MODEL = process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';

const QUESTION_TYPES = [
  'mcq',
  'checkbox',
  'true_false',
  'short_answer',
  'open',
  'fill_blank',
  'matching'
] as const;

const questionJsonSchema = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: [...QUESTION_TYPES] },
    prompt: { type: 'string' },
    options: { type: 'array', items: { type: 'string' } },
    correctAnswer: { type: 'string' },
    correctAnswers: { type: 'array', items: { type: 'string' } },
    pairs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          left: { type: 'string' },
          right: { type: 'string' }
        },
        required: ['left', 'right']
      }
    },
    points: { type: 'number' },
    required: { type: 'boolean' },
    rubric: { type: 'string' },
    section: { type: 'string' }
  },
  required: ['type', 'prompt', 'points']
};

const examJsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    subject: { type: 'string' },
    classLevel: { type: 'string' },
    durationMinutes: { type: 'number' },
    instructions: { type: 'string' },
    questions: {
      type: 'array',
      items: questionJsonSchema
    }
  },
  required: ['title', 'questions']
};

type OpenAIInputContent = Record<string, unknown>;
class OpenAIRequestError extends Error {
  constructor(public readonly status: number, message: string) { super(message); this.name = 'OpenAIRequestError'; }
}
function getOpenAIKey(): string | null { return process.env.OPENAI_API_KEY?.trim() || null; }
async function createStructuredResponse(input: string | OpenAIInputContent[], instructions: string, schema: Record<string, unknown>): Promise<string> {
  const apiKey = getOpenAIKey();
  if (!apiKey) throw new OpenAIRequestError(503, 'OPENAI_API_KEY is not configured.');
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, instructions, input: typeof input === 'string' ? input : [{ role: 'user', content: input }], store: false, text: { format: { type: 'json_schema', name: 'examguard_teacher_studio_output', strict: false, schema } } })
  });
  const payload = await response.json().catch(() => ({})) as { error?: { message?: string }; output_text?: string; output?: Array<{ content?: Array<{ type?: string; text?: string }> }> };
  if (!response.ok) throw new OpenAIRequestError(response.status, payload.error?.message || 'OpenAI request failed with status ' + response.status + '.');
  const outputText = payload.output_text || payload.output?.flatMap(item => item.content || []).filter(item => item.type === 'output_text' && typeof item.text === 'string').map(item => item.text).join('\n');
  if (!outputText) throw new Error('OpenAI returned no structured output.');
  return outputText;
}

function sendAiError(res: Response, error: unknown, fallback: string) {
  const err = error as { status?: number; statusCode?: number; message?: string };
  const status = err?.status || err?.statusCode || 500;
  const rawMessage = err?.message || fallback;
  if (status === 401 || status === 403 || /PERMISSION_DENIED|API_KEY_INVALID|invalid_api_key/i.test(rawMessage)) {
    return res.status(403).json({
      error: 'AI_KEY_INVALID',
      message: 'Please check OPENAI_API_KEY in the API service environment.'
    });
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(rawMessage)) {
    return res.status(429).json({
      error: 'AI_QUOTA_EXCEEDED',
      message: 'OpenAI API quota or rate limit reached. Check the API project billing and usage limits.'
    });
  }
  return res.status(status >= 400 && status < 600 ? status : 500).json({
    error: 'AI_REQUEST_FAILED',
    message: rawMessage
  });
}

function parseJsonText<T>(raw: string | undefined): T {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) throw new Error('The AI service returned an empty response.');
  const unwrapped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(unwrapped) as T;
}

teacherStudioRouter.get('/status', ...teacherOnly, (_req, res) => {
  res.json({ configured: Boolean(getOpenAIKey()) });
});

const generateExamSchema = z.object({
  title: z.string().trim().max(180).optional().default(''),
  subject: z.string().trim().min(2).max(120),
  classLevel: z.string().trim().min(1).max(80),
  topic: z.string().trim().min(2).max(400),
  curriculum: z.string().trim().max(120).optional().default('Rwanda CBC'),
  language: z.string().trim().max(40).optional().default('English'),
  difficulty: z.enum(['Easy', 'Balanced', 'Challenging']).optional().default('Balanced'),
  bloomLevel: z.string().trim().max(80).optional().default('Mixed'),
  durationMinutes: z.number().int().min(5).max(300).optional().default(60),
  instructions: z.string().trim().max(1500).optional().default(''),
  counts: z.object({
    mcq: z.number().int().min(0).max(40).default(0),
    checkbox: z.number().int().min(0).max(20).default(0),
    true_false: z.number().int().min(0).max(30).default(0),
    short_answer: z.number().int().min(0).max(30).default(0),
    open: z.number().int().min(0).max(20).default(0),
    fill_blank: z.number().int().min(0).max(20).default(0),
    matching: z.number().int().min(0).max(15).default(0)
  })
});

teacherStudioRouter.post('/generate-exam', ...teacherOnly, async (req, res) => {
  const parsed = generateExamSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Check exam parameters and try again.' });
  }
  if (!getOpenAIKey()) {
    return res.status(503).json({ error: 'AI_KEY_MISSING', message: 'OPENAI_API_KEY is not configured for the API service.' });
  }

  const data = parsed.data;
  const requestedTypes = Object.entries(data.counts)
    .filter(([, count]) => count > 0)
    .map(([type, count]) => `- ${count} ${type} questions`);

  if (requestedTypes.length === 0) {
    return res.status(400).json({ error: 'NO_QUESTIONS_REQUESTED', message: 'Select at least 1 question to generate.' });
  }

  const prompt = [
    `Create a complete, classroom-ready examination as structured JSON.`,
    `Title: ${data.title || `${data.subject} - ${data.topic}`}`,
    `Subject: ${data.subject}`,
    `Class Level: ${data.classLevel}`,
    `Topic/Scope: ${data.topic}`,
    `Curriculum: ${data.curriculum}`,
    `Language: ${data.language}`,
    `Difficulty: ${data.difficulty}`,
    `Cognitive/Bloom focus: ${data.bloomLevel}`,
    `Duration (minutes): ${data.durationMinutes}`,
    data.instructions ? `Teacher notes: ${data.instructions}` : '',
    `Required question counts:`,
    ...requestedTypes,
    `Formatting rules:`,
    `- mcq: 4 distinct options, set correctAnswer to the exact matching option text.`,
    `- checkbox: 4-5 options, set correctAnswers to the array of exact matching option texts.`,
    `- true_false: options must be ["True", "False"], set correctAnswer to "True" or "False".`,
    `- short_answer: concise expected answer in correctAnswer and marking notes in rubric.`,
    `- open: extended response prompt with detailed grading rubric and model answer in rubric.`,
    `- fill_blank: use "_____" inside prompt and provide the exact word/phrase in correctAnswer.`,
    `- matching: provide 3-5 {left, right} pairs.`,
    `- Assign sensible points for each question and group into clear sections (e.g. "Section A").`
  ].filter(Boolean).join('\n');

  try {
    const output = await createStructuredResponse(prompt, 'You are an expert school assessment designer. Return strictly valid JSON matching the requested schema.', examJsonSchema);
    const exam = parseJsonText<Record<string, unknown>>(output);
    return res.json({ exam });
  } catch (error) {
    return sendAiError(res, error, 'Could not generate examination.');
  }
});

const importDocSchema = z.object({
  fileName: z.string().trim().min(1).max(260),
  mimeType: z.string().trim().min(1).max(160),
  base64Data: z.string().min(1).max(40_000_000),
  language: z.string().trim().max(40).optional().default('Auto'),
  subject: z.string().trim().max(120).optional().default(''),
  classLevel: z.string().trim().max(80).optional().default(''),
  notes: z.string().trim().max(1000).optional().default('')
});

const importQuestionSegmentsSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    subject: { type: 'string' },
    classLevel: { type: 'string' },
    durationMinutes: { type: 'number' },
    instructions: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sourceText: { type: 'string' },
          section: { type: 'string' },
          points: { type: 'number' }
        },
        required: ['sourceText']
      }
    }
  },
  required: ['title', 'questions']
};

teacherStudioRouter.post('/import-exam-document', ...teacherOnly, async (req, res) => {
  const parsed = importDocSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Upload a valid PDF, DOCX, or text document.' });
  }
  if (!getOpenAIKey()) {
    return res.status(503).json({ error: 'AI_KEY_MISSING', message: 'OPENAI_API_KEY is not configured for the API service.' });
  }

  const { fileName, mimeType, base64Data, language, subject, classLevel, notes } = parsed.data;
  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const lowerName = fileName.toLowerCase();
  const instructions = [
    `Read the examination document "${fileName}" and split it into every individual numbered question or clearly separate sub-question.`,
    'This is a segmentation pass only. Extract student-facing exam questions, not solutions or teacher notes. Do not include any teacher marking guide, answer key, model answers, suggested answers, scoring rubric, or answer-only numbered list as a question.',
    'Preserve each student-facing question wording, its options, matching columns, diagram references, lettered subparts and marks inside sourceText. For a question with subparts, keep the shared instruction with its subparts so the resulting sourceText is a complete question.',
    'Return exactly one sourceText entry per independently answerable student question. Every sourceText MUST contain the actual question instruction or statement, not only an answer, number, mark value, or section heading. Ignore page headers, page numbers, repeated document titles, answer blanks, and teacher-only marking-guide pages.',
    subject ? `Subject hint: ${subject}` : '',
    classLevel ? `Class hint: ${classLevel}` : '',
    language !== 'Auto' ? `Document language: ${language}` : 'Preserve the document language.',
    notes ? `Teacher notes: ${notes}` : ''
  ].filter(Boolean).join('\n');

  try {
    let input: string | Array<Record<string, unknown>>;
    if (mimeType === 'application/pdf' || lowerName.endsWith('.pdf')) {
      input = [
        { type: 'input_file', filename: fileName, file_data: 'data:application/pdf;base64,' + cleanBase64 },
        { type: 'input_text', text: instructions }
      ];
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      lowerName.endsWith('.docx')
    ) {
      const buffer = Buffer.from(cleanBase64, 'base64');
      const extracted = await mammoth.extractRawText({ buffer });
      const docText = extracted.value.trim();
      if (!docText) return res.status(400).json({ error: 'EMPTY_DOCUMENT', message: 'No readable text was found inside this DOCX file.' });
      input = `${instructions}\n\n--- DOCUMENT CONTENT ---\n${docText.slice(0, 120_000)}`;
    } else if (mimeType.startsWith('text/') || lowerName.endsWith('.txt') || lowerName.endsWith('.md')) {
      const docText = Buffer.from(cleanBase64, 'base64').toString('utf8').trim();
      if (!docText) return res.status(400).json({ error: 'EMPTY_DOCUMENT', message: 'The uploaded text file is empty.' });
      input = `${instructions}\n\n--- DOCUMENT CONTENT ---\n${docText.slice(0, 120_000)}`;
    } else {
      return res.status(400).json({ error: 'UNSUPPORTED_FILE', message: 'Supported formats: PDF (.pdf), Word (.docx), and text (.txt, .md).' });
    }

    const segmentedOutput = await createStructuredResponse(
      input,
      'You are an expert exam document reader. Segment the document into source question units exactly as instructed. Return valid JSON.',
      importQuestionSegmentsSchema
    );
    const segmented = parseJsonText<{
      title?: string; subject?: string; classLevel?: string; durationMinutes?: number;
      instructions?: string; questions?: Array<{ sourceText?: string; section?: string; points?: number }>;
    }>(segmentedOutput);
    const sourceQuestions = (segmented.questions || []).filter(q => q.sourceText?.trim());
    if (!sourceQuestions.length) throw new Error('No questions were found in the uploaded document.');

    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    const send = (event: Record<string, unknown>) => res.write(JSON.stringify(event) + '\n');
    send({
      type: 'start',
      total: sourceQuestions.length,
      exam: {
        title: segmented.title || fileName.replace(/\.[^.]+$/, ''),
        subject: segmented.subject || subject,
        classLevel: segmented.classLevel || classLevel,
        durationMinutes: segmented.durationMinutes || 60,
        instructions: segmented.instructions || ''
      }
    });

    for (let index = 0; index < sourceQuestions.length; index += 1) {
      const sourceQuestion = sourceQuestions[index];
      const sourceText = String(sourceQuestion.sourceText || '').trim();
      if (!sourceText) throw new Error(`Question ${index + 1} has no source text to convert.`);
      const questionPrompt = [
        'Convert this ONE source exam question into a structured editable question.',
        'Preserve the exact meaning and wording, classify it into the best supported type, and retain its options, matching pairs, subparts and marks.',
        'Do not invent answers. Only include an answer key if it is explicitly present in the source text.',
        subject ? `Subject: ${subject}` : '',
        classLevel ? `Class: ${classLevel}` : '',
        `Source question:\n${sourceText}`
      ].filter(Boolean).join('\n\n');
      const convertedOutput = await createStructuredResponse(
        questionPrompt,
        'You are an expert exam question converter. Convert only the supplied question and return one valid structured question.',
        questionJsonSchema
      );
      const question = parseJsonText<Record<string, unknown>>(convertedOutput);
      const promptCandidates = [question.prompt, question.question, question.questionText, question.text, question.statement, question.stem, question.instruction, question.task, question.description, question.title];
      const resolvedPrompt = promptCandidates.find(value => typeof value === 'string' && value.trim());
      const finalPrompt = typeof resolvedPrompt === 'string' ? resolvedPrompt.trim() : sourceText;
      if (!finalPrompt) throw new Error(`Question ${index + 1} could not be converted because its source text is empty.`);
      send({
        type: 'question',
        index: index + 1,
        sourceText,
        question: {
          ...question,
          prompt: finalPrompt,
          section: sourceQuestion.section || question.section,
          points: typeof question.points === 'number' ? question.points : sourceQuestion.points
        }
      });
    }
    send({ type: 'done' });
    res.end();
  } catch (error) {
    const err = error as { status?: number; statusCode?: number; message?: string };
    if (res.headersSent) {
      res.write(JSON.stringify({ type: 'error', message: err?.message || 'Could not convert the exam document.' }) + '\n');
      return res.end();
    }
    return sendAiError(res, error, 'Could not parse the uploaded exam document.');
  }
});

const refineQuestionSchema = z.object({
  action: z.enum(['regenerate', 'harder', 'easier', 'rubric', 'convert_mcq', 'convert_open', 'convert_tf']),
  subject: z.string().trim().max(120).optional().default(''),
  classLevel: z.string().trim().max(80).optional().default(''),
  question: z.object({
    type: z.enum(QUESTION_TYPES),
    prompt: z.string().trim().min(1).max(2000),
    options: z.array(z.string()).optional(),
    correctAnswer: z.string().optional(),
    points: z.number().optional(),
    rubric: z.string().optional()
  })
});

teacherStudioRouter.post('/refine-question', ...teacherOnly, async (req, res) => {
  const parsed = refineQuestionSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Invalid question refinement request.' });
  }
  if (!getOpenAIKey()) {
    return res.status(503).json({ error: 'AI_KEY_MISSING', message: 'OPENAI_API_KEY is not configured for the API service.' });
  }

  const { action, subject, classLevel, question } = parsed.data;
  const actionMap: Record<typeof action, string> = {
    regenerate: 'Write a fresh alternative question assessing the same concept and keep the same type.',
    harder: 'Increase the cognitive difficulty while keeping the same question type.',
    easier: 'Simplify the wording and make the question easier while keeping the same concept.',
    rubric: 'Keep the question prompt and options intact, and write a clear teacher marking rubric and expected answer.',
    convert_mcq: 'Convert this question into a 4-option multiple choice ("mcq") question with exact correctAnswer.',
    convert_open: 'Convert this question into an open/essay ("open") question with a clear grading rubric.',
    convert_tf: 'Convert this question into a True/False ("true_false") statement with options ["True","False"] and correctAnswer.'
  };

  try {
    const output = await createStructuredResponse([actionMap[action], 'Subject: ' + subject, 'Class: ' + classLevel, 'Current question JSON:', JSON.stringify(question)].join('\n'), 'Return a single improved question matching the JSON schema.', questionJsonSchema);
    const updated = parseJsonText<Record<string, unknown>>(output);
    return res.json({ question: updated });
  } catch (error) {
    return sendAiError(res, error, 'Could not refine question.');
  }
});

const lessonPlanSchema = z.object({
  subject: z.string().trim().min(2).max(120),
  classLevel: z.string().trim().min(1).max(80),
  unit: z.string().trim().max(180).optional().default(''),
  topic: z.string().trim().min(2).max(260),
  durationMinutes: z.number().int().min(20).max(240).optional().default(40),
  term: z.string().trim().max(40).optional().default('Term 1'),
  language: z.string().trim().max(40).optional().default('English'),
  notes: z.string().trim().max(1000).optional().default('')
});

const lessonPlanJsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    objectives: { type: 'array', items: { type: 'string' } },
    materials: { type: 'array', items: { type: 'string' } },
    introduction: { type: 'string' },
    development: { type: 'string' },
    conclusion: { type: 'string' },
    assessment: { type: 'string' },
    homework: { type: 'string' },
    inclusionNotes: { type: 'string' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          phase: { type: 'string', enum: ['Introduction', 'Development', 'Conclusion'] },
          label: { type: 'string' },
          timingMinutes: { type: 'integer' },
          activityDescription: { type: 'string' },
          teacherActivities: { type: 'string' },
          learnerActivities: { type: 'string' },
          genericCompetences: { type: 'string' }
        },
        required: ['phase', 'label', 'timingMinutes', 'activityDescription', 'teacherActivities', 'learnerActivities', 'genericCompetences']
      }
    }
  },
  required: ['title', 'objectives', 'materials', 'introduction', 'development', 'conclusion', 'assessment', 'steps']
};

teacherStudioRouter.post('/generate-lesson-plan', ...teacherOnly, async (req, res) => {
  const parsed = lessonPlanSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Provide subject, class, and lesson topic.' });
  }
  if (!getOpenAIKey()) {
    return res.status(503).json({ error: 'AI_KEY_MISSING', message: 'OPENAI_API_KEY is not configured for the API service.' });
  }
  const d = parsed.data;
  try {
    const output = await createStructuredResponse(['Generate a practical, classroom-ready lesson plan in JSON.', 'Subject: ' + d.subject + ' | Class: ' + d.classLevel + ' | Term: ' + d.term + ' | Duration: ' + d.durationMinutes + ' min', d.unit ? 'Unit: ' + d.unit : '', 'Topic: ' + d.topic, 'Language: ' + d.language, d.notes ? 'Teacher notes: ' + d.notes : '', 'Return a detailed steps array for the REB activity matrix. Include at least one step for each of Introduction, Development, and Conclusion. For every step provide a practical activityDescription, specific teacherActivities, specific learnerActivities, and relevant genericCompetences or cross-cutting issues. Do not leave any of these fields blank. Split Development into multiple sequential activities when useful. Use positive integer timingMinutes and make all step timings add up exactly to the requested lesson duration. Keep the three phase summaries consistent with the detailed steps.'].filter(Boolean).join('\n'), 'You are an experienced school curriculum specialist. Produce clear, concise, actionable lesson plans in valid JSON.', lessonPlanJsonSchema);
    const plan = parseJsonText<Record<string, unknown>>(output);
    return res.json({ plan });
  } catch (error) {
    return sendAiError(res, error, 'Could not generate lesson plan.');
  }
});

const quizSchema = z.object({
  subject: z.string().trim().min(2).max(120),
  classLevel: z.string().trim().min(1).max(80),
  topic: z.string().trim().min(2).max(260),
  questionCount: z.number().int().min(2).max(25).optional().default(5),
  difficulty: z.enum(['Easy', 'Balanced', 'Challenging']).optional().default('Balanced'),
  language: z.string().trim().max(40).optional().default('English')
});

teacherStudioRouter.post('/generate-quiz', ...teacherOnly, async (req, res) => {
  const parsed = quizSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Provide subject, class, and topic.' });
  }
  if (!getOpenAIKey()) {
    return res.status(503).json({ error: 'AI_KEY_MISSING', message: 'OPENAI_API_KEY is not configured for the API service.' });
  }
  const d = parsed.data;
  try {
    const output = await createStructuredResponse(['Generate a fast formative classroom quiz with ' + d.questionCount + ' questions.', 'Subject: ' + d.subject + ' | Class: ' + d.classLevel + ' | Topic: ' + d.topic, 'Difficulty: ' + d.difficulty + ' | Language: ' + d.language, 'Use a mix of mcq, true_false, fill_blank, and short_answer. Include exact correctAnswer for every question and brief explanation in rubric.'].join('\n'), 'Return strictly valid JSON matching the schema.', examJsonSchema);
    const quiz = parseJsonText<Record<string, unknown>>(output);
    return res.json({ quiz });
  } catch (error) {
    return sendAiError(res, error, 'Could not generate quiz.');
  }
});

const reportSchema = z.object({
  title: z.string().trim().max(180).optional().default(''),
  reportType: z.string().trim().min(2).max(80),
  recipient: z.string().trim().min(2).max(120),
  subject: z.string().trim().max(120).optional().default(''),
  classLevel: z.string().trim().max(80).optional().default(''),
  period: z.string().trim().max(80).optional().default(''),
  attendanceRate: z.string().trim().max(40).optional().default(''),
  passRate: z.string().trim().max(40).optional().default(''),
  notes: z.string().trim().min(5).max(3000)
});

const reportJsonSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    keyFindings: { type: 'array', items: { type: 'string' } },
    challenges: { type: 'array', items: { type: 'string' } },
    recommendations: { type: 'array', items: { type: 'string' } }
  },
  required: ['title', 'summary', 'keyFindings', 'challenges', 'recommendations']
};

teacherStudioRouter.post('/draft-report', ...teacherOnly, async (req, res) => {
  const parsed = reportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: 'Add brief notes before drafting the report.' });
  }
  if (!getOpenAIKey()) {
    return res.status(503).json({ error: 'AI_KEY_MISSING', message: 'OPENAI_API_KEY is not configured for the API service.' });
  }
  const d = parsed.data;
  try {
    const output = await createStructuredResponse(['Draft a concise, formal school report for the ' + d.recipient + '.', 'Type: ' + d.reportType + ' | Subject: ' + (d.subject || 'General') + ' | Class: ' + (d.classLevel || 'All') + ' | Period: ' + (d.period || 'Current'), d.attendanceRate ? 'Attendance rate: ' + d.attendanceRate : '', d.passRate ? 'Pass rate: ' + d.passRate : '', 'Teacher notes:\n' + d.notes].filter(Boolean).join('\n'), 'Write concise, factual administrative school reports in JSON format without inventing metrics not supplied by the teacher.', reportJsonSchema);
    const report = parseJsonText<Record<string, unknown>>(output);
    return res.json({ report });
  } catch (error) {
    return sendAiError(res, error, 'Could not draft report.');
  }
});
