export type QuestionType =
  | 'mcq'
  | 'checkbox'
  | 'true_false'
  | 'short_answer'
  | 'open'
  | 'fill_blank'
  | 'matching';

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  mcq: 'Multiple Choice',
  checkbox: 'Checkboxes',
  true_false: 'True / False',
  short_answer: 'Short Answer',
  open: 'Open Question',
  fill_blank: 'Fill in the Blank',
  matching: 'Matching'
};

export interface MatchingPair {
  left: string;
  right: string;
}

export interface ExamQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  options: string[];
  correctAnswer: string;
  correctAnswers: string[];
  pairs: MatchingPair[];
  points: number;
  required: boolean;
  rubric: string;
  section: string;
}

export interface ExamSettings {
  durationMinutes: number;
  passingScorePercent: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showResultsImmediately: boolean;
  requireFullscreen: boolean;
  requireCameraCheck: boolean;
  attemptsAllowed: number;
  scheduledDate: string;
}

export interface ExamDraft {
  id: string;
  title: string;
  subject: string;
  classLevel: string;
  instructions: string;
  status: 'draft' | 'published';
  source: 'manual' | 'ai_scratch' | 'ai_import' | 'quiz';
  sourceFileName?: string;
  settings: ExamSettings;
  questions: ExamQuestion[];
  updatedAt: string;
  createdAt: string;
}

export interface LessonPlanMaterials {
  generatedAt: string;
  lessonPlanId?: string;
  lessonTitle?: string;
  subject?: string;
  classLevel?: string;
  flashcards: Array<{ id: string; front: string; back: string; hint: string }>;
  quiz: Array<{ id: string; question: string; options: string[]; correctIndex: number; explanation: string; bloomLevel?: string }>;
  conceptNodes: Array<{ id: string; label: string; summary: string; example: string }>;
  groupTasks: Array<{ id: string; groupName: string; role: string; prompt: string; minutes: number; deliverable: string }>;
  boardSummary: { heading: string; keyPoints: string[]; formulaOrRule: string; homework: string };
  exitTicket: Array<{ id: string; type: 'Check' | 'Apply' | 'Reflect'; prompt: string; sampleAnswer: string }>;
}

export interface LessonPlan {
  id: string;
  title: string;
  subject: string;
  classLevel: string;
  unit: string;
  topic: string;
  term: string;
  date: string;
  durationMinutes: number;
  objectives: string[];
  materials: string[];
  introduction: string;
  development: string;
  conclusion: string;
  assessment: string;
  homework: string;
  inclusionNotes: string;
  status: 'draft' | 'ready';
  updatedAt: string;
  schoolName?: string;
  teacherName?: string;
  unitNo?: string;
  lessonNo?: string;
  classSize?: string;
  senNote?: string;
  keyUnitCompetence?: string;
  instructionalObjective?: string;
  planLocation?: string;
  references?: string;
  assessmentExpectedAnswers?: string;
  homeworkRemedialExtension?: string;
  teacherSelfEvaluation?: string;
  schoolDistrict?: string;
  schoolProvince?: string;
  unitTitle?: string;
  learningMaterials?: string;
  senSummary?: Array<{ category: string; count: number }>;
  interactiveMaterials?: LessonPlanMaterials;
  steps?: Array<{
    id: string;
    phase: 'Introduction' | 'Development' | 'Conclusion';
    label: string;
    timingMinutes: number;
    activityDescription: string;
    teacherActivities: string;
    learnerActivities: string;
    genericCompetences: string;
  }>;
}

export interface QuizDraft {
  id: string;
  title: string;
  subject: string;
  classLevel: string;
  topic: string;
  durationMinutes: number;
  status: 'draft' | 'published';
  questions: ExamQuestion[];
  updatedAt: string;
}

export type ReportType =
  | 'Weekly Progress'
  | 'Exam Analysis'
  | 'End of Term'
  | 'Attendance & Behavior'
  | 'Special Notice';

export interface SchoolReport {
  id: string;
  title: string;
  reportType: ReportType;
  recipient: 'Headteacher' | 'Institution Admin' | 'Director of Studies';
  subject: string;
  classLevel: string;
  period: string;
  attendanceRate: string;
  passRate: string;
  summary: string;
  keyFindings: string[];
  challenges: string[];
  recommendations: string[];
  status: 'draft' | 'submitted';
  updatedAt: string;
  submittedAt?: string;
}
