import { GoogleGenAI, Type } from '@google/genai';
import type {
  AIAnalysisResult,
  AppLanguage,
  BeforeAfterVerification,
  Complaint,
  HotspotZone,
  IssueCategory,
  IssueSeverity,
  UrgencyLevel,
} from '../src/types.ts';
import {
  DEFAULT_CATEGORY_DEPARTMENT_MAP,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  MUNICIPAL_DEPARTMENTS,
} from '../src/types.ts';

const VALID_URGENCIES: UrgencyLevel[] = ['Immediate', 'Urgent', 'Standard', 'Scheduled'];

let sharedAi: GoogleGenAI | null = null;
let sharedTtsAi: GoogleGenAI | null = null;

function getConfiguredGeminiApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return apiKey;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = getConfiguredGeminiApiKey();
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAi;
}

function getTtsClient(): GoogleGenAI {
  const apiKey = getConfiguredGeminiApiKey();
  if (!sharedTtsAi) {
    // speechMetadata and speechConfig require v1beta on @google/genai >= 3.0
    sharedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedTtsAi;
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'AI service error.');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; code?: number; status?: string } };
    if (parsed?.error?.message) {
      if (parsed.error.code === 503 || parsed.error.status === 'UNAVAILABLE') {
        return 'Gemini AI service is temporarily experiencing high demand. Please retry in a few seconds.';
      }
      if (parsed.error.code === 429 || parsed.error.status === 'RESOURCE_EXHAUSTED') {
        return 'Gemini AI rate limit reached. Please wait a moment and try again.';
      }
      return parsed.error.message;
    }
  } catch {
    // Not a JSON string
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return 'Gemini AI service is temporarily busy. Please try again in a few seconds.';
  }
  return raw;
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('fetch failed')
  );
}

function isModelFallbackError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    isRetryableGeminiError(err) ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('not found') ||
    msg.includes('is not supported')
  );
}

const VISION_AND_TEXT_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash',
] as const;

const TRANSCRIBE_MODELS = [
  'gemini-3.5-transcribe',
  'gemini-2.5-flash',
] as const;

async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts && isRetryableGeminiError(err)) {
        const delayMs = attempt === 1 ? 600 : 1200;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw new Error(formatGeminiError(err));
    }
  }
  throw new Error(formatGeminiError(lastErr));
}

async function withGeminiModelFallback<T>(
  runWithModel: (model: string) => Promise<T>,
  models: readonly string[] = VISION_AND_TEXT_MODELS
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return await runWithModel(model);
      } catch (err) {
        lastErr = err;
        const retryable = isRetryableGeminiError(err);
        const canFallback = isModelFallbackError(err);
        if (!canFallback) {
          throw new Error(formatGeminiError(err));
        }
        if (retryable && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          continue;
        }
        if (i < models.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 300));
          break;
        }
        throw new Error(formatGeminiError(err));
      }
    }
  }
  throw new Error(formatGeminiError(lastErr));
}

function parseGeminiJson<T>(rawText: string | undefined, fallbackMsg: string): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) throw new Error(fallbackMsg);
  const cleaned = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

export async function analyzeCivicIssueImage(input: {
  imageBase64: string;
  mimeType: string;
  notes?: string;
  language?: AppLanguage;
}): Promise<AIAnalysisResult> {
  const ai = getGeminiClient();
  const lang: AppLanguage = input.language === 'kn' ? 'kn' : 'en';

  const promptText = [
    'You are a senior Smart City civil infrastructure inspector for CivicEye AI.',
    'Carefully inspect the uploaded photograph.',
    'FIRST determine if the image genuinely depicts a public civic infrastructure problem (road potholes/damage, garbage/illegal dumping, broken streetlights, water leakage/pipeline damage, blocked drainage/sewage, damaged public property/signals, or fallen trees/public hazards).',
    'If the image is UNRELATED to civic infrastructure (e.g. a selfie, pet, indoor desk, food, meme, blank image) or completely unreadable/too blurry to identify any public infrastructure issue, set isCivicInfrastructure to false and provide a polite rejectionReason asking the citizen to upload a clear photograph of a public infrastructure issue.',
    `If isCivicInfrastructure is true, choose category strictly from: ${ISSUE_CATEGORIES.join(', ')}.`,
    `Choose severity strictly from: ${ISSUE_SEVERITIES.join(', ')}.`,
    `Choose department strictly from: ${MUNICIPAL_DEPARTMENTS.join(', ')}.`,
    `Choose urgency strictly from: ${VALID_URGENCIES.join(', ')}.`,
    'Be strictly honest about what is visible in the photograph; NEVER invent street names, addresses, GPS locations, or hidden underground conditions that cannot be seen in the photo. Return confidence as a realistic decimal estimate between 0.50 and 0.98.',
    'Set requiresHumanReview to true whenever the photo is partially unclear/low-light, severity is Critical, safety hazards could be ambiguous, or confidence is below 0.80, and briefly explain why in humanReviewReason.',
    lang === 'kn'
      ? 'Write summaryLocalized in clear, natural Kannada (ಕನ್ನಡ script) explaining the detected issue and recommended action for the citizen. Keep category, severity, urgency, and department in their exact English enum values.'
      : 'Write summaryLocalized in clear, concise English summarizing the issue and recommended action.',
    input.notes ? `Citizen description / voice note: ${input.notes.slice(0, 700)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const response = await withGeminiModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: input.mimeType,
              data: input.imageBase64,
            },
          },
          { text: promptText },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isCivicInfrastructure: {
              type: Type.BOOLEAN,
              description: 'True only if the photo depicts an outdoor/public civic infrastructure issue.',
            },
            rejectionReason: {
              type: Type.STRING,
              description: 'If not civic infrastructure, polite message explaining why and asking for a relevant photo.',
            },
            title: {
              type: Type.STRING,
              description: 'Clear municipal complaint title under 85 characters.',
            },
            category: {
              type: Type.STRING,
              description: 'Allowed civic issue category.',
            },
            severity: {
              type: Type.STRING,
              description: 'Low, Medium, High, or Critical.',
            },
            severityReasoning: {
              type: Type.STRING,
              description: 'Explanation of why this severity level was selected based on visible risk.',
            },
            confidence: {
              type: Type.NUMBER,
              description: 'Model confidence estimate between 0.50 and 0.98.',
            },
            description: {
              type: Type.STRING,
              description: 'Clear two-sentence engineering description of the issue.',
            },
            visibleDamage: {
              type: Type.STRING,
              description: 'Specific damage visibly observable in the image.',
            },
            affectedInfrastructure: {
              type: Type.STRING,
              description: 'Infrastructure element affected (roadway, lighting pole, drainage grate, etc.).',
            },
            department: {
              type: Type.STRING,
              description: 'Suggested municipal department.',
            },
            urgency: {
              type: Type.STRING,
              description: 'Immediate, Urgent, Standard, or Scheduled.',
            },
            recommendedAction: {
              type: Type.STRING,
              description: 'Specific field inspection or repair action.',
            },
            summaryLocalized: {
              type: Type.STRING,
              description: 'Summary in the requested language (English or Kannada).',
            },
            estimatedResolutionHours: {
              type: Type.INTEGER,
              description: 'Estimated field resolution hours.',
            },
            requiresHumanReview: {
              type: Type.BOOLEAN,
              description: 'True if a municipal engineer should visually verify before dispatch.',
            },
            humanReviewReason: {
              type: Type.STRING,
              description: 'Short explanation of why human review is recommended or optional.',
            },
          },
          required: [
            'isCivicInfrastructure',
            'title',
            'category',
            'severity',
            'severityReasoning',
            'confidence',
            'description',
            'visibleDamage',
            'affectedInfrastructure',
            'department',
            'urgency',
            'recommendedAction',
            'summaryLocalized',
            'estimatedResolutionHours',
            'requiresHumanReview',
            'humanReviewReason',
          ],
        },
      },
    })
  );

  const parsed = parseGeminiJson<Partial<AIAnalysisResult>>(
    response.text,
    'Gemini returned an empty analysis response.'
  );
  const safeCategory: IssueCategory = ISSUE_CATEGORIES.includes(parsed.category as IssueCategory)
    ? (parsed.category as IssueCategory)
    : 'Pothole & Road Damage';
  const safeSeverity: IssueSeverity = ISSUE_SEVERITIES.includes(parsed.severity as IssueSeverity)
    ? (parsed.severity as IssueSeverity)
    : 'Medium';
  const safeDepartment = MUNICIPAL_DEPARTMENTS.includes(parsed.department ?? '')
    ? (parsed.department as string)
    : DEFAULT_CATEGORY_DEPARTMENT_MAP[safeCategory];
  const safeUrgency: UrgencyLevel = VALID_URGENCIES.includes(parsed.urgency as UrgencyLevel)
    ? (parsed.urgency as UrgencyLevel)
    : 'Standard';

  let conf = Number(parsed.confidence);
  if (!Number.isFinite(conf)) conf = 0.85;
  if (conf > 1) conf = conf / 100;
  conf = Math.round(Math.min(0.98, Math.max(0.4, conf)) * 100) / 100;

  return {
    isCivicInfrastructure: parsed.isCivicInfrastructure !== false,
    rejectionReason: parsed.rejectionReason ? String(parsed.rejectionReason).slice(0, 300) : undefined,
    title: String(parsed.title || 'Public Infrastructure Issue').slice(0, 110),
    category: safeCategory,
    severity: safeSeverity,
    severityReasoning: String(
      parsed.severityReasoning || 'Estimated from visible infrastructure wear and public exposure.'
    ).slice(0, 360),
    confidence: conf,
    description: String(parsed.description || 'Civic infrastructure issue detected in submitted image.').slice(0, 500),
    visibleDamage: String(parsed.visibleDamage || 'Visible surface/structural degradation.').slice(0, 260),
    affectedInfrastructure: String(parsed.affectedInfrastructure || safeCategory).slice(0, 180),
    department: safeDepartment,
    urgency: safeUrgency,
    recommendedAction: String(
      parsed.recommendedAction || 'Inspect site and perform standard municipal repair.'
    ).slice(0, 300),
    summaryLocalized: String(parsed.summaryLocalized || parsed.description || '').slice(0, 500),
    language: lang,
    estimatedResolutionHours: Math.min(240, Math.max(2, Math.round(Number(parsed.estimatedResolutionHours) || 12))),
    requiresHumanReview:
      Boolean(parsed.requiresHumanReview) || conf < 0.78 || safeSeverity === 'Critical',
    humanReviewReason: String(
      parsed.humanReviewReason ||
        (safeSeverity === 'Critical'
          ? 'Critical public safety severity requires prompt municipal engineer verification.'
          : conf < 0.78
            ? 'Moderate visual confidence — recommended for human inspector review.'
            : 'Clear visual evidence; standard departmental review applies.')
    ).slice(0, 260),
    analyzedAt: new Date().toISOString(),
  };
}

export async function verifyBeforeAfterRepair(input: {
  beforeBase64: string | null;
  beforeMimeType: string | null;
  afterBase64: string;
  afterMimeType: string;
  complaintTitle: string;
  category: IssueCategory;
  resolutionNote: string;
}): Promise<BeforeAfterVerification> {
  const ai = getGeminiClient();

  const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [];

  if (input.beforeBase64 && input.beforeMimeType) {
    parts.push({
      inlineData: { mimeType: input.beforeMimeType, data: input.beforeBase64 },
    });
  }
  parts.push({
    inlineData: { mimeType: input.afterMimeType, data: input.afterBase64 },
  });

  const prompt = [
    'You are an impartial municipal quality-assurance inspector for CivicEye AI.',
    input.beforeBase64
      ? 'Image 1 is the BEFORE photograph showing the reported public infrastructure issue. Image 2 is the AFTER photograph uploaded by the municipal authority claiming the repair is complete.'
      : 'No original before photo was provided; evaluate the AFTER completion photograph carefully against the reported complaint.',
    `Complaint: "${input.complaintTitle}" (Category: ${input.category}).`,
    `Authority resolution note: "${input.resolutionNote.slice(0, 400)}".`,
    'Compare both images honestly. Identify concrete visible differences.',
    'Flag flaggedForHumanReview = true if the repair looks incomplete, if the after photo appears unrelated/unclear/suspicious, if the damage is still visible, or if visual evidence is insufficient to confirm completion.',
    'Never claim 100% certainty; return resolutionConfidence as a model estimate between 0.15 and 0.97.',
  ].join('\n');

  parts.push({ text: prompt });

  const response = await withGeminiModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            repairAssessment: {
              type: Type.STRING,
              description: 'Objective 2-sentence comparison of before vs after state.',
            },
            visibleDifferences: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '2 to 4 concrete observable visual differences.',
            },
            resolutionConfidence: {
              type: Type.NUMBER,
              description: 'Model estimate between 0.15 and 0.97.',
            },
            flaggedForHumanReview: {
              type: Type.BOOLEAN,
              description: 'True if repair appears incomplete, unverified, or suspicious.',
            },
            reviewReason: {
              type: Type.STRING,
              description: 'Short explanation of why it passed or requires human inspection.',
            },
          },
          required: [
            'repairAssessment',
            'visibleDifferences',
            'resolutionConfidence',
            'flaggedForHumanReview',
            'reviewReason',
          ],
        },
      },
    })
  );

  const parsed = parseGeminiJson<Partial<BeforeAfterVerification>>(
    response.text,
    'Gemini returned an empty verification response.'
  );
  let conf = Number(parsed.resolutionConfidence);
  if (!Number.isFinite(conf)) conf = 0.72;
  if (conf > 1) conf = conf / 100;
  conf = Math.round(Math.min(0.97, Math.max(0.15, conf)) * 100) / 100;

  return {
    repairAssessment: String(parsed.repairAssessment || 'After-repair image evaluated.').slice(0, 500),
    visibleDifferences: Array.isArray(parsed.visibleDifferences)
      ? parsed.visibleDifferences.slice(0, 4).map((d) => String(d).slice(0, 220))
      : [],
    resolutionConfidence: conf,
    flaggedForHumanReview: Boolean(parsed.flaggedForHumanReview) || conf < 0.65,
    reviewReason: String(
      parsed.reviewReason || 'Visual estimate completed; final confirmation requires citizen verification.'
    ).slice(0, 300),
    verifiedAt: new Date().toISOString(),
  };
}

export async function generateHotspotTrends(
  hotspots: HotspotZone[],
  complaints: Complaint[],
  language: AppLanguage = 'en'
): Promise<{
  summary: string;
  immediateAttentionAreas: string[];
  maintenanceRecommendations: string[];
}> {
  const ai = getGeminiClient();

  const payload = {
    hotspots: hotspots.slice(0, 6),
    openOverdueCount: complaints.filter((c) => c.isOverdue).length,
    totalComplaints: complaints.length,
  };

  const langDirective =
    language === 'kn'
      ? 'Write ALL output strings in natural, clear Kannada (ಕನ್ನಡ script) for municipal officials and citizens.'
      : 'Write ALL output strings in crisp, executive English.';

  const response = await withGeminiModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: `Analyze these real civic complaint hotspot clusters and produce trend insights and preventive municipal maintenance recommendations.\n${langDirective}\nData:\n${JSON.stringify(payload)}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Two-sentence executive overview of recurring civic hotspot trends.',
            },
            immediateAttentionAreas: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Up to 3 specific high-risk zones needing urgent deployment.',
            },
            maintenanceRecommendations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Up to 3 preventive municipal maintenance actions to stop recurring failures.',
            },
          },
          required: ['summary', 'immediateAttentionAreas', 'maintenanceRecommendations'],
        },
      },
    })
  );

  const parsed = parseGeminiJson<{
    summary?: string;
    immediateAttentionAreas?: string[];
    maintenanceRecommendations?: string[];
  }>(response.text, 'Gemini returned an empty hotspot summary.');

  return {
    summary: String(parsed.summary || 'Hotspot trends computed from live complaint records.'),
    immediateAttentionAreas: Array.isArray(parsed.immediateAttentionAreas)
      ? parsed.immediateAttentionAreas.slice(0, 3).map(String)
      : [],
    maintenanceRecommendations: Array.isArray(parsed.maintenanceRecommendations)
      ? parsed.maintenanceRecommendations.slice(0, 3).map(String)
      : [],
  };
}

export async function generateDispatchBrief(
  complaints: Complaint[],
  language: AppLanguage = 'en'
): Promise<{
  headline: string;
  priorityActions: string[];
  resourceNote: string;
}> {
  const ai = getGeminiClient();

  const openItems = complaints
    .filter((c) => !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status))
    .slice(0, 12)
    .map((c) => ({
      id: c.id,
      title: c.title,
      category: c.category,
      severity: c.severity,
      status: c.status,
      department: c.department,
      district: c.location.district,
      overdue: c.isOverdue,
      upvotes: c.upvotes,
    }));

  const langNote =
    language === 'kn'
      ? 'Respond entirely in natural Kannada (ಕನ್ನಡ script), keeping ticket IDs like CE-2026-2045 intact.'
      : 'Respond in clear, professional English.';

  const response = await withGeminiModelFallback((model) =>
    ai.models.generateContent({
      model,
      contents: `Generate a concise Smart City operations dispatch brief from these active public infrastructure tickets.\n${langNote}\nTickets:\n${JSON.stringify(openItems)}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING },
            priorityActions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            resourceNote: { type: Type.STRING },
          },
          required: ['headline', 'priorityActions', 'resourceNote'],
        },
      },
    })
  );

  const parsed = parseGeminiJson<{
    headline?: string;
    priorityActions?: string[];
    resourceNote?: string;
  }>(response.text, 'Gemini returned an empty dispatch brief.');

  return {
    headline: String(parsed.headline || 'City operations summary prepared.'),
    priorityActions: Array.isArray(parsed.priorityActions)
      ? parsed.priorityActions.slice(0, 4).map(String)
      : [],
    resourceNote: String(parsed.resourceNote || 'Prioritize overdue critical hazards first.'),
  };
}

export async function transcribeVoiceComplaint(input: {
  audioBase64: string;
  mimeType: string;
  language: AppLanguage | 'hi';
}): Promise<{ transcript: string }> {
  const ai = getGeminiClient();
  const prompt =
    input.language === 'kn'
      ? 'Transcribe this citizen voice complaint accurately. Preserve Kannada script if spoken in Kannada, or English if spoken in English. Return only the clean transcript.'
      : input.language === 'hi'
        ? 'Transcribe this citizen voice complaint accurately. Preserve Devanagari Hindi script if spoken in Hindi, or English if spoken in English. Return only the clean transcript.'
        : 'Transcribe this citizen voice complaint accurately into clean text. Return only the transcript.';

  const response = await withGeminiModelFallback(
    (model) =>
      ai.models.generateContent({
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: input.mimeType,
                data: input.audioBase64,
              },
            },
            { text: prompt },
          ],
        },
      }),
    TRANSCRIBE_MODELS
  );

  return { transcript: (response.text ?? '').trim() };
}

export async function synthesizeAnnouncement(text: string): Promise<{ audioBase64: string; mimeType: string }> {
  const ttsAi = getTtsClient();
  const response = await withGeminiRetry(() =>
    ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: text.slice(0, 600),
              speechMetadata: {
                style: 'Clear, calm municipal service announcer',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' },
          },
        },
      },
    })
  );

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Speech synthesis did not return audio data.');
  }
  return { audioBase64: base64Audio, mimeType: 'audio/wav' };
}
