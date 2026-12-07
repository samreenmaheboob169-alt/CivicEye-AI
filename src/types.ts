export type AppLanguage = 'en' | 'kn';

export type IssueCategory =
  | 'Pothole & Road Damage'
  | 'Garbage & Illegal Dumping'
  | 'Broken Streetlight'
  | 'Water Leakage & Pipeline'
  | 'Blocked Drainage & Sewage'
  | 'Damaged Public Property'
  | 'Fallen Tree & Public Hazard';

export type IssueSeverity = 'Critical' | 'High' | 'Medium' | 'Low';

export type IssueStatus =
  | 'Submitted'
  | 'AI Analyzed'
  | 'Verified'
  | 'Assigned'
  | 'In Progress'
  | 'Resolved'
  | 'Citizen Verified'
  | 'Closed'
  | 'Rejected'
  | 'Reopened';

export type UserRole = 'citizen' | 'authority' | 'admin';

export type UrgencyLevel = 'Immediate' | 'Urgent' | 'Standard' | 'Scheduled';

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  department?: string;
  ward?: string;
  active: boolean;
  emailVerified: boolean;
  points: number;
  monthlyPoints: number;
  verifiedContributions: number;
  badges: string[];
  createdAt: string;
}

export interface IssueLocation {
  address: string;
  district: string;
  lat: number;
  lng: number;
  accuracyMeters?: number;
  source: 'map' | 'manual' | 'gps';
}

export interface ReverseGeocodeResult {
  address: string;
  district?: string;
  provider: 'google' | 'osm';
}

export interface AIAnalysisResult {
  isCivicInfrastructure: boolean;
  rejectionReason?: string;
  title: string;
  category: IssueCategory;
  severity: IssueSeverity;
  severityReasoning: string;
  confidence: number; // 0.0 to 1.0 model estimate
  description: string;
  visibleDamage: string;
  affectedInfrastructure: string;
  department: string;
  urgency: UrgencyLevel;
  recommendedAction: string;
  summaryLocalized: string;
  language: AppLanguage;
  estimatedResolutionHours: number;
  requiresHumanReview?: boolean;
  humanReviewReason?: string;
  analyzedAt: string;
}

export interface BeforeAfterVerification {
  repairAssessment: string;
  visibleDifferences: string[];
  resolutionConfidence: number; // 0.0 to 1.0 model estimate
  flaggedForHumanReview: boolean;
  reviewReason: string;
  verifiedAt: string;
}

export interface CitizenFeedback {
  rating: number; // 1 to 5
  comment: string;
  verifiedResolved: boolean;
  submittedBy: string;
  submittedAt: string;
}

export interface StatusUpdateEntry {
  id: string;
  complaintId: string;
  status: IssueStatus;
  note: string;
  authorName: string;
  authorRole: UserRole | 'system';
  createdAt: string;
}

export interface Complaint {
  id: string;
  title: string;
  description: string;
  citizenNotes?: string;
  category: IssueCategory;
  severity: IssueSeverity;
  status: IssueStatus;
  department: string;
  assignedAuthorityId: string | null;
  assignedCrew: string;
  assignmentAccepted: 'pending' | 'accepted' | 'rejected';
  rejectionReason?: string;
  reopenReason?: string;
  location: IssueLocation;
  imageUrl: string | null;
  afterImageUrl: string | null;
  aiAnalysis: AIAnalysisResult | null;
  beforeAfterVerification: BeforeAfterVerification | null;
  citizenFeedback: CitizenFeedback | null;
  reporterName: string;
  reporterId: string | null;
  upvotes: number;
  supportedByUserIds: string[];
  supportedByMe?: boolean;
  imageSha256?: string | null;
  deadlineAt: string;
  isOverdue: boolean;
  overdueNotified: boolean;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  updates: StatusUpdateEntry[];
}

export interface NotificationItem {
  id: string;
  complaintId: string | null;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  read: boolean;
  targetRole: 'all' | 'authority' | 'citizen' | 'admin';
  targetDepartment?: string | null;
  targetUserId: string | null;
  readByUserIds?: string[];
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorName: string;
  actorRole: UserRole | 'guest' | 'system';
  action: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface SystemSettings {
  slaHoursBySeverity: Record<IssueSeverity, number>;
  categoryDepartmentMap: Record<IssueCategory, string>;
  escalationEnabled: boolean;
}

export interface HotspotZone {
  id: string;
  label: string;
  district: string;
  centerLat: number;
  centerLng: number;
  complaintCount: number;
  openCount: number;
  resolvedCount?: number;
  recent7dCount?: number;
  criticalCount: number;
  recurringCategories: { category: IssueCategory; count: number }[];
  riskScore: number;
  complaintIds: string[];
}

export interface DuplicateCandidate {
  complaintId: string;
  title: string;
  category: IssueCategory;
  status: IssueStatus;
  severity: IssueSeverity;
  address: string;
  distanceMeters: number;
  similarityScore: number;
  reason: string;
  imageUrl: string | null;
  upvotes: number;
}

export interface DuplicatePair {
  primary: {
    id: string;
    title: string;
    category: IssueCategory;
    severity: IssueSeverity;
    status: IssueStatus;
    address: string;
    upvotes: number;
    createdAt: string;
  };
  duplicate: {
    id: string;
    title: string;
    category: IssueCategory;
    severity: IssueSeverity;
    status: IssueStatus;
    address: string;
    upvotes: number;
    createdAt: string;
  };
  distanceMeters: number;
  similarityScore: number;
  reason: string;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  ward: string;
  points: number;
  monthlyPoints: number;
  verifiedContributions: number;
  badges: string[];
  rank: number;
}

export interface AnalyticsSummary {
  total: number;
  pending: number;
  assigned: number;
  open: number;
  inProgress: number;
  resolved: number;
  verifiedOrClosed: number;
  criticalOpen: number;
  overdueCount: number;
  avgResolutionHours: number;
  aiAnalyzedCount: number;
  beforeAfterVerifiedCount: number;
  byCategory: { category: string; total: number; resolved: number; open: number }[];
  bySeverity: { severity: IssueSeverity; count: number }[];
  byStatus: { status: IssueStatus; count: number }[];
  byArea: { area: string; total: number; resolved: number; open: number; overdue: number }[];
  byDepartment: {
    department: string;
    total: number;
    resolved: number;
    open: number;
    overdue: number;
    avgHours: number;
  }[];
  monthlyTrend: {
    month: string;
    reported: number;
    resolved: number;
  }[];
}

export interface AuthStatePayload {
  user: PublicUser | null;
  adminClaimRequired: boolean;
  envPasscodeConfigured: boolean;
  emailConfigured: boolean;
  emailProvider: 'smtp' | 'resend' | null;
  mapsConfigured?: boolean;
}

export const ISSUE_CATEGORIES: IssueCategory[] = [
  'Pothole & Road Damage',
  'Garbage & Illegal Dumping',
  'Broken Streetlight',
  'Water Leakage & Pipeline',
  'Blocked Drainage & Sewage',
  'Damaged Public Property',
  'Fallen Tree & Public Hazard',
];

export const ISSUE_SEVERITIES: IssueSeverity[] = ['Critical', 'High', 'Medium', 'Low'];

export const ISSUE_STATUSES: IssueStatus[] = [
  'Submitted',
  'AI Analyzed',
  'Verified',
  'Assigned',
  'In Progress',
  'Resolved',
  'Citizen Verified',
  'Closed',
  'Rejected',
  'Reopened',
];

export const MUNICIPAL_DEPARTMENTS: string[] = [
  'Road Maintenance',
  'Sanitation Department',
  'Electrical Department',
  'Water Supply Department',
  'Drainage Department',
  'Public Works Department',
];

export const CITY_DISTRICTS: string[] = [
  'Koramangala (Ward 151)',
  'Indiranagar (Ward 80)',
  'MG Road & CBD (Ward 111)',
  'Jayanagar 4th Block (Ward 168)',
  'Malleswaram (Ward 65)',
  'Whitefield Corridor (Ward 84)',
];

export const DEFAULT_CATEGORY_DEPARTMENT_MAP: Record<IssueCategory, string> = {
  'Pothole & Road Damage': 'Road Maintenance',
  'Garbage & Illegal Dumping': 'Sanitation Department',
  'Broken Streetlight': 'Electrical Department',
  'Water Leakage & Pipeline': 'Water Supply Department',
  'Blocked Drainage & Sewage': 'Drainage Department',
  'Damaged Public Property': 'Public Works Department',
  'Fallen Tree & Public Hazard': 'Public Works Department',
};

export const DEFAULT_SLA_HOURS: Record<IssueSeverity, number> = {
  Critical: 12,
  High: 24,
  Medium: 72,
  Low: 120,
};
