/**
 * DEVELOPMENT-ONLY fictional data. Loaded only when VITE_USE_MOCK=true.
 * Mirrors the backend seed so the UI can be built before the API is ready.
 * All people, marks and numbers here are fictional.
 */
import type { AuthUser } from '@/types/api';
import type {
  AcademicRecord,
  CareerRecommendations,
  MemoryItem,
  Student,
  StudentInterests,
} from '@/types/student';
import type { RecordShare, SessionMeta, SessionSummary, TranscriptMessage } from '@/types/session';

export const INSTITUTION = { id: 'inst-123', name: 'Nexus International School', code: '123' };

export const mockUsers: (AuthUser & { identifier: string })[] = [
  {
    id: 'u-staff-1',
    identifier: 'admin@nexus.example',
    name: 'Meera Nair',
    email: 'admin@nexus.example',
    role: 'institution_admin',
    institutionId: INSTITUTION.id,
    institutionName: INSTITUTION.name,
    institutionCode: INSTITUTION.code,
  },
  {
    id: 'u-stu-0024',
    identifier: '1230024',
    name: 'Aisha Sharma',
    role: 'student',
    institutionId: INSTITUTION.id,
    institutionName: INSTITUTION.name,
    institutionCode: INSTITUTION.code,
    studentId: '1230024',
  },
  {
    id: 'u-teacher-1',
    identifier: 'teacher@nexus.example',
    name: 'Kavita Rao',
    email: 'teacher@nexus.example',
    role: 'instructor',
    institutionId: INSTITUTION.id,
    institutionName: INSTITUTION.name,
    institutionCode: INSTITUTION.code,
  },
];

/** Classes each instructor is assigned to (the backend keeps this on the user record). */
export const teacherClasses: Record<string, string[]> = { 'u-teacher-1': ['10'] };

function stu(
  code: string,
  name: string,
  cls: string,
  section: string,
  status: Student['profileStatus'],
  completion: number,
  interests: string[],
  extra: Partial<Student> = {},
): Student {
  return {
    studentId: `123${code}`,
    institutionId: INSTITUTION.id,
    institutionCode: '123',
    studentCode: code,
    institutionName: INSTITUTION.name,
    name,
    class: cls,
    section,
    registeredMobile: '+91 ••••• ••' + code.slice(-3),
    preferredLanguage: 'English',
    profileStatus: status,
    profileCompletion: completion,
    interests,
    sessionCount: 0,
    createdAt: '2026-11-02T09:00:00.000Z',
    ...extra,
  };
}

export const db = {
  students: [
    stu('0024', 'Aisha Sharma', '10', 'A', 'completed', 100, ['Biology', 'Music', 'Painting', 'Cricket'], {
      favoriteSubjects: ['Biology', 'English'],
      extracurriculars: ['School choir', 'Inter-house cricket'],
      sessionCount: 2,
      lastSessionAt: '2026-11-28T10:30:00.000Z',
    }),
    stu('0031', 'Rahul Menon', '11', 'B', 'completed', 100, ['Business', 'Debate', 'Football'], {
      sessionCount: 1,
      lastSessionAt: '2026-11-26T11:00:00.000Z',
      needsFollowUp: true,
    }),
    stu('0042', 'Arjun Shetty', '10', 'B', 'in_progress', 60, ['Cricket', 'Music']),
    stu('0057', 'Fatima Khan', '12', 'A', 'completed', 100, ['Technology', 'Reading'], {
      sessionCount: 1,
      lastSessionAt: '2026-11-20T09:15:00.000Z',
    }),
    stu('0063', 'Rohan D\'Souza', '9', 'C', 'not_started', 0, []),
    stu('0078', 'Priya Kamath', '11', 'A', 'in_progress', 40, ['Nature', 'Painting'], {
      needsFollowUp: true,
    }),
  ] as Student[],

  interests: {
    '1230024': {
      studentId: '1230024',
      preferredLanguage: 'English',
      hobbies: ['Biology', 'Music', 'Painting', 'Cricket'],
      favoriteSubjects: ['Biology', 'English'],
      difficultSubjects: ['Mathematics'],
      enjoyLearningAbout: 'How the human body and plants work; I also like writing short stories.',
      extracurriculars: 'School choir, inter-house cricket team',
      projects: 'Made a model of the human heart for the science fair',
      competitions: 'Second place in the district painting competition',
      skills: 'Sketching, singing, explaining things to friends',
      practiceExamples: 'I practise sketching leaves and flowers every weekend.',
      curiousCareers: ['Doctor', 'Biotechnology', 'Music'],
      wantToExplore: 'Careers that combine science and creativity',
      isUncertain: true,
      careerValues: ['Helping people', 'Creativity', 'Learning new things'],
      status: 'completed',
      lastCompletedStep: 6,
      updatedAt: '2026-11-10T14:00:00.000Z',
    },
  } as Record<string, StudentInterests>,

  academicRecords: {
    '1230024': [
      { id: 'ar1', subject: 'Biology', assessmentName: 'Mid-term 2026', marks: 88, maxMarks: 100, date: '2026-09-20', source: 'Mid-term report card', uploadedBy: 'Meera Nair' },
      { id: 'ar2', subject: 'Mathematics', assessmentName: 'Mid-term 2026', marks: 79, maxMarks: 100, date: '2026-09-20', source: 'Mid-term report card', uploadedBy: 'Meera Nair' },
      { id: 'ar3', subject: 'English', assessmentName: 'Mid-term 2026', marks: 91, maxMarks: 100, date: '2026-09-20', source: 'Mid-term report card', uploadedBy: 'Meera Nair' },
    ],
  } as Record<string, AcademicRecord[]>,

  sessions: [
    {
      sessionId: 'CS-0001',
      studentId: '1230024',
      studentName: 'Aisha Sharma',
      studentClass: '10',
      status: 'completed',
      channel: 'web',
      startedAt: '2026-11-21T10:00:00.000Z',
      endedAt: '2026-11-21T10:14:20.000Z',
      duration: 860,
      topics: ['Biology', 'Painting', 'Science communication'],
      summaryAvailable: true,
      summaryShared: true,
      transcriptAvailable: true,
    },
    {
      sessionId: 'CS-0002',
      studentId: '1230024',
      studentName: 'Aisha Sharma',
      studentClass: '10',
      status: 'completed',
      channel: 'web',
      startedAt: '2026-11-28T10:30:00.000Z',
      endedAt: '2026-11-28T10:47:05.000Z',
      duration: 1025,
      topics: ['Biotechnology', 'Music', 'Subject choices'],
      summaryAvailable: true,
      summaryShared: false,
      transcriptAvailable: true,
    },
    {
      sessionId: 'CS-0003',
      studentId: '1230031',
      studentName: 'Rahul Menon',
      studentClass: '11',
      status: 'completed',
      channel: 'web',
      startedAt: '2026-11-26T11:00:00.000Z',
      endedAt: '2026-11-26T11:12:00.000Z',
      duration: 720,
      topics: ['Entrepreneurship', 'Chartered Accountancy'],
      summaryAvailable: true,
      summaryShared: true,
    },
    {
      sessionId: 'CS-0004',
      studentId: '1230057',
      studentName: 'Fatima Khan',
      studentClass: '12',
      status: 'completed',
      channel: 'web',
      startedAt: '2026-11-20T09:15:00.000Z',
      endedAt: '2026-11-20T09:29:30.000Z',
      duration: 870,
      topics: ['Computer science', 'Data science'],
      summaryAvailable: true,
      summaryShared: true,
    },
  ] as SessionMeta[],

  summaries: {
    'CS-0001': {
      sessionSummary:
        'Aisha talked about why she enjoys biology — especially understanding how living systems work — and how painting helps her observe detail. She was curious about careers that combine science with creativity.',
      topicsDiscussed: ['Biology', 'Painting', 'Science communication'],
      studentInsights: ['Enjoys understanding how living systems work', 'Uses drawing to observe and remember details'],
      careerPathsExplored: ['Medicine', 'Scientific illustration', 'Science communication'],
      nextSteps: ['Look at examples of scientific illustration online', 'Talk to the biology teacher about lab activities'],
      openQuestions: ['Is medicine the only route for someone who likes biology?'],
      changesToProfile: [],
    },
    'CS-0002': {
      sessionSummary:
        'Follow-up session. Aisha said she now feels less sure about medicine and is curious about biotechnology. She also wants to keep music in her life and asked how others balance hobbies with study.',
      topicsDiscussed: ['Biotechnology', 'Music', 'Subject choices for Class 11'],
      studentInsights: ['Interest shifting from medicine toward research-oriented biology', 'Values keeping music as a serious hobby'],
      careerPathsExplored: ['Biotechnology', 'Research science', 'Music production (as a hobby or side path)'],
      nextSteps: ['Explore introductory biotechnology resources', 'Compare PCB and PCMB subject combinations with a teacher', 'Keep a short weekly log of what she enjoyed learning'],
      openQuestions: ['Compare research and applied science careers', 'Does biotechnology need mathematics in Class 11–12?'],
      changesToProfile: ['Added interest: Biotechnology', 'Medicine moved from "interested" to "still exploring"'],
    },
    'CS-0003': {
      sessionSummary: 'Rahul discussed his interest in starting a business and his family\'s expectation that he pursue CA.',
      topicsDiscussed: ['Entrepreneurship', 'Chartered Accountancy'],
      studentInsights: ['Enjoys organising school events'],
      careerPathsExplored: ['Chartered Accountancy', 'BBA', 'Entrepreneurship'],
      nextSteps: ['Talk with family about what draws him to business'],
      openQuestions: ['Can CA skills support a future business?'],
      changesToProfile: [],
    },
    'CS-0004': {
      sessionSummary: 'Fatima explored computer science and data-related careers.',
      topicsDiscussed: ['Computer science', 'Data science'],
      studentInsights: ['Likes solving puzzles'],
      careerPathsExplored: ['Computer science', 'Data science'],
      nextSteps: ['Try a beginner Python course'],
      openQuestions: [],
      changesToProfile: [],
    },
  } as Record<string, SessionSummary>,

  transcripts: {
    'CS-0002': [
      { id: 't1', speaker: 'assistant', text: 'Hi Aisha, good to talk again. Last time you mentioned you were curious whether medicine is the only path for someone who loves biology. Has anything changed since then?', timestamp: '2026-11-28T10:30:20.000Z', source: 'bedrock' },
      { id: 't2', speaker: 'student', text: 'A bit. I read about biotechnology and it sounded really interesting, like making medicines in a lab.', timestamp: '2026-11-28T10:30:41.000Z', source: 'provider' },
      { id: 't3', speaker: 'assistant', text: 'That is a great thing to be curious about. What part of it caught your attention — the lab work itself, or the idea of solving health problems?', timestamp: '2026-11-28T10:30:49.000Z', source: 'bedrock' },
      { id: 't4', speaker: 'student', text: 'I think the lab work. I like experiments more than the idea of working in a hospital.', timestamp: '2026-11-28T10:31:10.000Z', source: 'provider' },
    ],
  } as Record<string, TranscriptMessage[]>,

  memory: {
    '1230024': [
      { id: 'm1', type: 'interest', text: 'Enjoys understanding how living systems work', source: 'student_stated', confidence: 'confirmed', sessionId: 'CS-0001', createdAt: '2026-11-21T10:14:00.000Z' },
      { id: 'm2', type: 'insight', text: 'May enjoy work that combines scientific and creative skills', source: 'exploratory_inference', confidence: 'tentative', sessionId: 'CS-0001', createdAt: '2026-11-21T10:14:00.000Z' },
      { id: 'm3', type: 'change', text: 'Less sure about medicine; now curious about biotechnology', source: 'student_stated', confidence: 'confirmed', sessionId: 'CS-0002', createdAt: '2026-11-28T10:46:00.000Z' },
      { id: 'm4', type: 'goal', text: 'Explore biotechnology pathways', source: 'student_stated', confidence: 'confirmed', sessionId: 'CS-0002', createdAt: '2026-11-28T10:46:00.000Z' },
      { id: 'm5', type: 'open_question', text: 'Compare research and applied science', source: 'student_stated', sessionId: 'CS-0002', createdAt: '2026-11-28T10:46:00.000Z' },
    ],
  } as Record<string, MemoryItem[]>,

  recommendations: {
    '1230024': {
      interestsExplored: ['Biology', 'Painting', 'Music', 'Lab experiments'],
      subjectsDiscussed: ['Biology', 'Chemistry', 'Mathematics', 'English'],
      pathways: [
        {
          title: 'Biotechnology',
          status: 'exploring',
          description: 'Using living cells and biological systems to develop products such as medicines, vaccines and crops.',
          rationale: 'Aisha said she enjoys lab experiments and understanding living systems.',
          relevantSubjects: ['Biology', 'Chemistry', 'Mathematics'],
          educationRoutes: ['B.Tech / B.Sc in Biotechnology', 'B.Sc Life Sciences followed by M.Sc'],
          skills: ['Lab technique', 'Scientific reading', 'Data handling'],
          nextSteps: ['Read an introductory article on biotechnology', 'Ask the biology teacher about lab activities'],
          sources: [{ label: 'Check current entrance requirements on official university websites' }],
          needsVerification: true,
          sessionId: 'CS-0002',
        },
        {
          title: 'Scientific illustration & science communication',
          status: 'worth_researching',
          description: 'Explaining science through drawings, writing or media.',
          rationale: 'Combines her painting practice with her interest in biology.',
          relevantSubjects: ['Biology', 'English', 'Art'],
          educationRoutes: ['Design or fine-arts degree with science electives', 'Science degree plus communication courses'],
          skills: ['Observation drawing', 'Clear writing'],
          nextSteps: ['Look at examples of scientific illustration online'],
          needsVerification: true,
          sessionId: 'CS-0001',
        },
        {
          title: 'Medicine',
          status: 'exploring',
          description: 'Becoming a doctor through MBBS and further specialisation.',
          rationale: 'Mentioned in the questionnaire; Aisha later said she prefers labs to hospitals, so still exploring.',
          relevantSubjects: ['Biology', 'Chemistry', 'Physics'],
          educationRoutes: ['MBBS via NEET-UG'],
          nextSteps: ['Compare day-to-day work of doctors and researchers'],
          sources: [{ label: 'NEET-UG information — National Testing Agency (verify current details)' }],
          needsVerification: true,
          sessionId: 'CS-0001',
        },
      ],
      skillsToDevelop: ['Scientific reading', 'Basic statistics', 'Observation drawing'],
      nextSteps: ['Explore introductory biotechnology resources', 'Compare PCB and PCMB subject combinations with a teacher'],
      openQuestions: ['Compare research and applied science careers', 'Does biotechnology need mathematics in Class 11–12?'],
      generatedAt: '2026-11-28T10:47:30.000Z',
    },
  } as Record<string, CareerRecommendations>,
  /** Teacher requests / student shares. One pending request so the flow is visible in the demo. */
  recordShares: [
    {
      id: 'rs-1',
      sessionId: 'CS-0002',
      studentId: '1230024',
      studentName: 'Aisha Sharma',
      studentClass: '10',
      teacherId: 'u-teacher-1',
      teacherName: 'Kavita Rao',
      summary: true,
      transcript: false,
      origin: 'teacher_request',
      reason: 'To help plan your subject choices for Class 11',
      status: 'pending',
      createdAt: '2026-12-01T09:15:00.000Z',
    },
    {
      id: 'rs-2',
      sessionId: 'CS-0001',
      studentId: '1230024',
      studentName: 'Aisha Sharma',
      studentClass: '10',
      teacherId: 'u-teacher-1',
      teacherName: 'Kavita Rao',
      summary: true,
      transcript: true,
      origin: 'student_share',
      status: 'approved',
      createdAt: '2026-11-22T16:00:00.000Z',
      respondedAt: '2026-11-22T16:00:00.000Z',
    },
  ] as RecordShare[],
};
