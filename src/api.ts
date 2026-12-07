import type {
  AIAnalysisResult,
  AnalyticsSummary,
  AppLanguage,
  AuditLogEntry,
  AuthStatePayload,
  Complaint,
  DuplicateCandidate,
  DuplicatePair,
  HotspotZone,
  IssueCategory,
  IssueLocation,
  IssueSeverity,
  IssueStatus,
  LeaderboardEntry,
  NotificationItem,
  PublicUser,
  ReverseGeocodeResult,
  SystemSettings,
  UserRole,
} from './types';

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  let res: Response;
  try {
    res = await fetch(url, { credentials: 'include', ...options, headers });
  } catch {
    throw new Error('Unable to reach the server. Please check your connection and try again.');
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : {};

  if (!res.ok) {
    const message =
      typeof data?.error === 'string' && data.error.length > 0
        ? data.error
        : res.status === 413
          ? 'Uploaded image is too large. Please choose an image under 5 MB.'
          : `Request failed (HTTP ${res.status}). Please try again.`;
    const err = new Error(message) as Error & { code?: string; status?: number };
    if (typeof data?.code === 'string') err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function fetchAuthState(): Promise<AuthStatePayload> {
  return apiFetch<AuthStatePayload>('/api/auth/me');
}

export async function registerCitizen(input: {
  name: string;
  email: string;
  password: string;
  ward?: string;
}): Promise<{
  token?: string;
  user: PublicUser;
  verificationRequired: boolean;
  emailConfigured: boolean;
  emailDelivered: boolean;
  emailError?: string;
  emailSetupHint?: string;
}> {
  return apiFetch('/api/auth/register', { method: 'POST', body: JSON.stringify(input) });
}

export async function verifyEmailToken(token: string): Promise<{ token: string; user: PublicUser }> {
  return apiFetch('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export async function resendVerificationEmail(email: string): Promise<{
  alreadyVerified?: boolean;
  emailDelivered: boolean;
  provider?: string;
  message: string;
}> {
  return apiFetch('/api/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function forgotPassword(email: string): Promise<{
  emailDelivered: boolean;
  provider?: string;
  message: string;
}> {
  return apiFetch('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function resetPasswordWithToken(input: {
  token: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return apiFetch('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<{ token: string; user: PublicUser }> {
  return apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify(input) });
}

export async function requestStaffAccess(input: {
  name: string;
  email: string;
  password: string;
  passcode: string;
  role: 'authority' | 'admin';
  department?: string;
}): Promise<{ token: string; user: PublicUser }> {
  return apiFetch('/api/auth/staff-access', { method: 'POST', body: JSON.stringify(input) });
}

export async function changeMyPassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean; token?: string }> {
  return apiFetch('/api/auth/change-password', { method: 'POST', body: JSON.stringify(input) });
}

export async function logoutAccount(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' });
}

export async function fetchPublicSettings(): Promise<{
  categoryDepartmentMap: Record<IssueCategory, string>;
  slaHoursBySeverity: Record<IssueSeverity, number>;
}> {
  return apiFetch('/api/settings/public');
}

export async function reverseGeocodeCoords(lat: number, lng: number): Promise<ReverseGeocodeResult> {
  return apiFetch<ReverseGeocodeResult>(
    `/api/geocode/reverse?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
  );
}

export async function fetchComplaints(): Promise<Complaint[]> {
  const res = await apiFetch<{ complaints: Complaint[] }>('/api/complaints');
  return res.complaints;
}

export async function checkDuplicateComplaints(input: {
  category: IssueCategory;
  lat: number;
  lng: number;
  title?: string;
  description?: string;
  imageSha256?: string | null;
}): Promise<DuplicateCandidate[]> {
  const res = await apiFetch<{ duplicates: DuplicateCandidate[] }>('/api/complaints/check-duplicates', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.duplicates;
}

export async function submitComplaint(input: {
  title: string;
  description: string;
  citizenNotes?: string;
  category: IssueCategory;
  severity: IssueSeverity;
  location: IssueLocation;
  imageBase64?: string;
  imageMimeType?: string;
  sampleImageUrl?: string;
  aiAnalysis?: AIAnalysisResult | null;
  reporterName?: string;
}): Promise<{ complaint: Complaint; pointsAwarded: number }> {
  return apiFetch<{ complaint: Complaint; pointsAwarded: number }>('/api/complaints', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateComplaintWorkflow(
  id: string,
  patch: {
    status?: IssueStatus;
    severity?: IssueSeverity;
    department?: string;
    assignedCrew?: string;
    assignedAuthorityId?: string | null;
    assignmentAccepted?: 'pending' | 'accepted' | 'rejected';
    rejectionReason?: string;
    note?: string;
    deadlineHoursOverride?: number;
    requestInfo?: boolean;
  }
): Promise<Complaint> {
  const res = await apiFetch<{ complaint: Complaint }>(`/api/complaints/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.complaint;
}

export async function resolveComplaintWithPhoto(
  id: string,
  input: {
    afterImageBase64?: string;
    afterImageMimeType?: string;
    sampleAfterImageUrl?: string;
    note: string;
  }
): Promise<{ complaint: Complaint; aiVerificationWarning?: string }> {
  return apiFetch<{ complaint: Complaint; aiVerificationWarning?: string }>(
    `/api/complaints/${encodeURIComponent(id)}/resolve`,
    { method: 'POST', body: JSON.stringify(input) }
  );
}

export async function verifyComplaintResolution(
  id: string,
  input: { rating: number; comment: string; closeImmediately?: boolean }
): Promise<{ complaint: Complaint; pointsAwarded: number }> {
  return apiFetch<{ complaint: Complaint; pointsAwarded: number }>(
    `/api/complaints/${encodeURIComponent(id)}/verify`,
    { method: 'POST', body: JSON.stringify(input) }
  );
}

export async function reopenComplaintIssue(id: string, reason: string): Promise<Complaint> {
  const res = await apiFetch<{ complaint: Complaint }>(
    `/api/complaints/${encodeURIComponent(id)}/reopen`,
    { method: 'POST', body: JSON.stringify({ reason }) }
  );
  return res.complaint;
}

export async function postComplaintComment(id: string, note: string): Promise<Complaint> {
  const res = await apiFetch<{ complaint: Complaint }>(
    `/api/complaints/${encodeURIComponent(id)}/comments`,
    { method: 'POST', body: JSON.stringify({ note }) }
  );
  return res.complaint;
}

export async function upvoteComplaint(
  id: string,
  preventDuplicateBonus = false
): Promise<{ complaint: Complaint; alreadySupported: boolean; pointsAwarded: number }> {
  return apiFetch(`/api/complaints/${encodeURIComponent(id)}/upvote`, {
    method: 'POST',
    body: JSON.stringify({ preventDuplicateBonus }),
  });
}

export async function deleteComplaintById(id: string): Promise<void> {
  await apiFetch(`/api/complaints/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchAnalytics(params?: {
  days?: number;
  from?: string;
  to?: string;
}): Promise<AnalyticsSummary> {
  const search = new URLSearchParams();
  if (params?.days) search.set('days', String(params.days));
  if (params?.from) search.set('from', params.from);
  if (params?.to) search.set('to', params.to);
  const qs = search.toString();
  const res = await apiFetch<{ analytics: AnalyticsSummary }>(`/api/analytics${qs ? `?${qs}` : ''}`);
  return res.analytics;
}

export async function fetchHotspots(
  category?: string,
  params?: { days?: number; from?: string; to?: string }
): Promise<HotspotZone[]> {
  const search = new URLSearchParams();
  if (category && category !== 'All') search.set('category', category);
  if (params?.days) search.set('days', String(params.days));
  if (params?.from) search.set('from', params.from);
  if (params?.to) search.set('to', params.to);
  const qs = search.toString();
  const res = await apiFetch<{ hotspots: HotspotZone[] }>(`/api/hotspots${qs ? `?${qs}` : ''}`);
  return res.hotspots;
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  const res = await apiFetch<{ leaderboard: LeaderboardEntry[] }>('/api/rewards/leaderboard');
  return res.leaderboard;
}

export async function fetchNotifications(): Promise<NotificationItem[]> {
  const res = await apiFetch<{ notifications: NotificationItem[] }>('/api/notifications');
  return res.notifications;
}

export async function markNotificationAsRead(id: string): Promise<void> {
  await apiFetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
}

export async function markAllNotificationsAsRead(): Promise<void> {
  await apiFetch('/api/notifications/read-all', { method: 'POST' });
}

// --- Admin APIs ---
export async function fetchAdminUsers(): Promise<PublicUser[]> {
  const res = await apiFetch<{ users: PublicUser[] }>('/api/admin/users');
  return res.users;
}

export async function createAdminUser(input: {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  department?: string;
  ward?: string;
}): Promise<PublicUser> {
  const res = await apiFetch<{ user: PublicUser }>('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.user;
}

export async function patchAdminUser(
  id: string,
  patch: { role?: UserRole; department?: string | null; active?: boolean; newPassword?: string }
): Promise<PublicUser> {
  const res = await apiFetch<{ user: PublicUser }>(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.user;
}

export async function fetchAdminSettings(): Promise<SystemSettings> {
  const res = await apiFetch<{ settings: SystemSettings }>('/api/admin/settings');
  return res.settings;
}

export async function updateAdminSettings(patch: Partial<SystemSettings>): Promise<SystemSettings> {
  const res = await apiFetch<{ settings: SystemSettings }>('/api/admin/settings', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.settings;
}

export async function fetchAuditLogs(): Promise<AuditLogEntry[]> {
  const res = await apiFetch<{ auditLogs: AuditLogEntry[] }>('/api/admin/audit-logs');
  return res.auditLogs;
}

export async function fetchAdminDuplicates(): Promise<DuplicatePair[]> {
  const res = await apiFetch<{ pairs: DuplicatePair[] }>('/api/admin/duplicates');
  return res.pairs;
}

export async function mergeAdminDuplicate(
  primaryId: string,
  duplicateId: string
): Promise<{ primary: Complaint; duplicate: Complaint }> {
  return apiFetch('/api/admin/duplicates/merge', {
    method: 'POST',
    body: JSON.stringify({ primaryId, duplicateId }),
  });
}

// --- Gemini AI APIs ---
export async function analyzeIssuePhoto(input: {
  imageBase64?: string;
  mimeType?: string;
  sampleImageUrl?: string;
  notes?: string;
  language?: AppLanguage;
}): Promise<AIAnalysisResult> {
  const res = await apiFetch<{ analysis: AIAnalysisResult }>('/api/ai/analyze-issue', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.analysis;
}

export async function fetchAIDispatchBrief(language: AppLanguage = 'en'): Promise<{
  headline: string;
  priorityActions: string[];
  resourceNote: string;
}> {
  const res = await apiFetch<{
    brief: { headline: string; priorityActions: string[]; resourceNote: string };
  }>('/api/ai/dispatch-brief', { method: 'POST', body: JSON.stringify({ language }) });
  return res.brief;
}

export async function fetchAIHotspotSummary(
  language: AppLanguage = 'en',
  category?: string,
  params?: { days?: number; from?: string; to?: string }
): Promise<{
  summary: string;
  immediateAttentionAreas: string[];
  maintenanceRecommendations: string[];
}> {
  const res = await apiFetch<{
    summary: {
      summary: string;
      immediateAttentionAreas: string[];
      maintenanceRecommendations: string[];
    };
  }>('/api/ai/hotspot-summary', {
    method: 'POST',
    body: JSON.stringify({
      language,
      category: category && category !== 'All' ? category : undefined,
      days: params?.days,
      from: params?.from,
      to: params?.to,
    }),
  });
  return res.summary;
}

export async function transcribeAudioBlob(input: {
  audioBase64: string;
  mimeType: string;
  language: AppLanguage | 'hi';
}): Promise<string> {
  const res = await apiFetch<{ transcript: string }>('/api/ai/transcribe', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.transcript;
}

export async function fetchSpeechAudio(text: string): Promise<{ audioBase64: string; mimeType: string }> {
  return apiFetch('/api/ai/speak', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}
