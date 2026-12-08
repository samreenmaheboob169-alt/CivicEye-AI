import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AnalyticsSummary,
  AuditLogEntry,
  BeforeAfterVerification,
  CitizenFeedback,
  Complaint,
  DuplicateCandidate,
  DuplicatePair,
  HotspotZone,
  IssueCategory,
  IssueSeverity,
  IssueStatus,
  LeaderboardEntry,
  NotificationItem,
  PublicUser,
  StatusUpdateEntry,
  SystemSettings,
  UserRole,
} from '../src/types.ts';
import {
  DEFAULT_CATEGORY_DEPARTMENT_MAP,
  DEFAULT_SLA_HOURS,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
} from '../src/types.ts';

export interface StoredUser extends PublicUser {
  passwordHash: string;
  tokenVersion?: number;
  verificationTokenHash?: string | null;
  verificationTokenExpiresAt?: string | null;
  resetTokenHash?: string | null;
  resetTokenExpiresAt?: string | null;
  duplicatePreventCount?: number;
  repairVerifiedCount?: number;
}

interface DatabaseSchema {
  schemaVersion: number;
  users: StoredUser[];
  complaints: Complaint[];
  notifications: NotificationItem[];
  auditLogs: AuditLogEntry[];
  settings: SystemSettings;
  adminPasscodeHash: string | null;
  nextTicketSeq: number;
}

const DATA_DIR = process.env.CIVICEYE_DATA_DIR
  ? path.resolve(process.env.CIVICEYE_DATA_DIR)
  : process.env.VERCEL
    ? path.join(os.tmpdir(), 'civiceye-data')
    : path.resolve(process.cwd(), 'data');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const DB_PATH = path.join(DATA_DIR, 'civiceye-db.json');

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function computeBadges(user: {
  points: number;
  verifiedContributions: number;
  duplicatePreventCount?: number;
  repairVerifiedCount?: number;
}): string[] {
  const badges: string[] = [];
  if (user.verifiedContributions >= 1) badges.push('Civic Scout');
  if (user.points >= 50) badges.push('Verified Contributor');
  if ((user.duplicatePreventCount ?? 0) >= 1) badges.push('Duplicate Buster');
  if ((user.repairVerifiedCount ?? 0) >= 1) badges.push('Quality Auditor');
  if (user.points >= 150) badges.push('Civic Hero Gold');
  return badges;
}

function isTerminalStatus(status: IssueStatus): boolean {
  return status === 'Resolved' || status === 'Citizen Verified' || status === 'Closed' || status === 'Rejected';
}

function buildInitialSeed(): DatabaseSchema {
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000).toISOString();
  const hoursFromNow = (h: number) => new Date(now + h * 3600 * 1000).toISOString();
  const daysAgo = (d: number) => new Date(now - d * 86400 * 1000).toISOString();

  // Seed non-login public leaderboard profiles (passwordHash empty -> cannot log in directly, purely civic hero records)
  // Real citizens, authorities, and admins register securely via AuthModal
  const seedContributors: StoredUser[] = [
    {
      id: 'hero-ananya',
      name: 'Ananya Rao',
      email: 'ananya.rao@civic.local',
      passwordHash: '',
      role: 'citizen',
      ward: 'Koramangala (Ward 151)',
      active: true,
      emailVerified: true,
      points: 310,
      monthlyPoints: 145,
      verifiedContributions: 11,
      duplicatePreventCount: 2,
      repairVerifiedCount: 3,
      badges: ['Civic Scout', 'Verified Contributor', 'Duplicate Buster', 'Quality Auditor', 'Civic Hero Gold'],
      createdAt: daysAgo(45),
    },
    {
      id: 'hero-karthik',
      name: 'Karthik Gowda',
      email: 'karthik.gowda@civic.local',
      passwordHash: '',
      role: 'citizen',
      ward: 'Indiranagar (Ward 80)',
      active: true,
      emailVerified: true,
      points: 245,
      monthlyPoints: 120,
      verifiedContributions: 8,
      duplicatePreventCount: 1,
      repairVerifiedCount: 2,
      badges: ['Civic Scout', 'Verified Contributor', 'Duplicate Buster', 'Quality Auditor', 'Civic Hero Gold'],
      createdAt: daysAgo(38),
    },
    {
      id: 'hero-meera',
      name: 'Meera Krishnan',
      email: 'meera.k@civic.local',
      passwordHash: '',
      role: 'citizen',
      ward: 'Jayanagar 4th Block (Ward 168)',
      active: true,
      emailVerified: true,
      points: 185,
      monthlyPoints: 95,
      verifiedContributions: 6,
      duplicatePreventCount: 1,
      repairVerifiedCount: 1,
      badges: ['Civic Scout', 'Verified Contributor', 'Duplicate Buster', 'Quality Auditor', 'Civic Hero Gold'],
      createdAt: daysAgo(30),
    },
    {
      id: 'hero-rohan',
      name: 'Rohan Deshmukh',
      email: 'rohan.d@civic.local',
      passwordHash: '',
      role: 'citizen',
      ward: 'MG Road & CBD (Ward 111)',
      active: true,
      emailVerified: true,
      points: 120,
      monthlyPoints: 70,
      verifiedContributions: 4,
      duplicatePreventCount: 1,
      repairVerifiedCount: 0,
      badges: ['Civic Scout', 'Verified Contributor', 'Duplicate Buster'],
      createdAt: daysAgo(22),
    },
  ];

  const complaints: Complaint[] = [
    {
      id: 'CE-2026-2045',
      title: 'Deep arterial pothole on Koramangala 80ft Road bus lane',
      description:
        'Deep jagged pothole exposing sub-base aggregate along the right transit lane near Sony World junction, forcing buses and two-wheelers to swerve abruptly.',
      category: 'Pothole & Road Damage',
      severity: 'Critical',
      status: 'In Progress',
      department: 'Road Maintenance',
      assignedAuthorityId: null,
      assignedCrew: 'Road Patch Unit Alpha-3',
      assignmentAccepted: 'accepted',
      location: {
        address: '80ft Main Rd near Sony World Signal, Koramangala',
        district: 'Koramangala (Ward 151)',
        lat: 12.9362,
        lng: 77.6264,
        source: 'map',
      },
      imageUrl: '/src/assets/images/issue_pothole_avenue_1796486834196.jpg',
      afterImageUrl: null,
      aiAnalysis: {
        isCivicInfrastructure: true,
        title: 'Severe Asphalt Cavity in Transit Lane',
        category: 'Pothole & Road Damage',
        severity: 'Critical',
        severityReasoning:
          'Deep structural road cavity spans lane markings on an active commuter arterial, presenting acute crash risk to two-wheelers and heavy transit.',
        confidence: 0.96,
        description:
          'Large fractured asphalt pothole exposing crushed stone aggregate along white lane striping.',
        visibleDamage: 'Deep 65cm+ jagged asphalt collapse with loose aggregate debris.',
        affectedInfrastructure: 'Primary municipal bus & commuter roadway lane.',
        department: 'Road Maintenance',
        urgency: 'Immediate',
        recommendedAction: 'Deploy safety barricades immediately and execute hot-mix asphalt resurfacing.',
        summaryLocalized:
          'Severe pothole detected on Koramangala 80ft Road transit lane requiring immediate Road Maintenance dispatch.',
        language: 'en',
        estimatedResolutionHours: 8,
        analyzedAt: hoursAgo(15),
      },
      beforeAfterVerification: null,
      citizenFeedback: null,
      reporterName: 'Ananya Rao',
      reporterId: 'hero-ananya',
      upvotes: 41,
      supportedByUserIds: ['hero-ananya'],
      deadlineAt: hoursAgo(3), // Overdue to showcase SLA overdue tracking!
      isOverdue: true,
      overdueNotified: true,
      createdAt: hoursAgo(15),
      updatedAt: hoursAgo(4),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-2045-1',
          complaintId: 'CE-2026-2045',
          status: 'AI Analyzed',
          note: 'Gemini Vision classified as Critical Pothole & Road Damage (0.96 model estimate) and recommended Road Maintenance.',
          authorName: 'Ananya Rao',
          authorRole: 'citizen',
          createdAt: hoursAgo(15),
        },
        {
          id: 'upd-2045-2',
          complaintId: 'CE-2026-2045',
          status: 'In Progress',
          note: 'Assignment accepted by Road Maintenance. Traffic cones deployed; hot-mix asphalt crew en route.',
          authorName: 'Road Maintenance Desk',
          authorRole: 'authority',
          createdAt: hoursAgo(4),
        },
      ],
    },
    {
      id: 'CE-2026-2044',
      title: 'Tilted LED streetlight pole with exposed wiring on 100ft Road',
      description:
        'Streetlight pole leaning dangerously at 35 degrees after a night vehicle impact. Lamp is dark and loose electrical wires are exposed near the footpath.',
      category: 'Broken Streetlight',
      severity: 'Critical',
      status: 'Assigned',
      department: 'Electrical Department',
      assignedAuthorityId: null,
      assignedCrew: 'BESCOM Streetlight Crew 2',
      assignmentAccepted: 'pending',
      location: {
        address: '100ft Rd & 12th Main Junction, Indiranagar',
        district: 'Indiranagar (Ward 80)',
        lat: 12.9718,
        lng: 77.6412,
        source: 'map',
      },
      imageUrl: '/src/assets/images/issue_streetlight_outage_1796486832855.jpg',
      afterImageUrl: null,
      aiAnalysis: {
        isCivicInfrastructure: true,
        title: 'Structurally Compromised Streetlight Pole with Exposed Conductors',
        category: 'Broken Streetlight',
        severity: 'Critical',
        severityReasoning:
          'Leaning metal pole with severed base anchors and exposed low-voltage wiring poses severe electrocution and fall hazard.',
        confidence: 0.97,
        description:
          'Bent dark metal streetlight standard leaning into the roadway with hanging wires near pedestrian crossing.',
        visibleDamage: 'Sheared anchor bolts, 35-degree tilt, exposed cabling, unlit LED head.',
        affectedInfrastructure: 'Pedestrian street lighting pole and local feeder box.',
        department: 'Electrical Department',
        urgency: 'Immediate',
        recommendedAction: 'Isolate circuit breaker immediately, cordon sidewalk, and replace pole via crane.',
        summaryLocalized:
          'Critical tilted streetlight pole with exposed wiring at Indiranagar 100ft Rd requires urgent Electrical isolation.',
        language: 'en',
        estimatedResolutionHours: 10,
        analyzedAt: hoursAgo(6),
      },
      beforeAfterVerification: null,
      citizenFeedback: null,
      reporterName: 'Karthik Gowda',
      reporterId: 'hero-karthik',
      upvotes: 36,
      supportedByUserIds: ['hero-karthik'],
      deadlineAt: hoursFromNow(6),
      isOverdue: false,
      overdueNotified: false,
      createdAt: hoursAgo(6),
      updatedAt: hoursAgo(5),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-2044-1',
          complaintId: 'CE-2026-2044',
          status: 'AI Analyzed',
          note: 'Submitted with twilight field photograph. Gemini flagged Critical electrical safety hazard.',
          authorName: 'Karthik Gowda',
          authorRole: 'citizen',
          createdAt: hoursAgo(6),
        },
        {
          id: 'upd-2044-2',
          complaintId: 'CE-2026-2044',
          status: 'Assigned',
          note: 'Dispatched to Electrical Department with 12-hour Critical SLA.',
          authorName: 'CivicEye Dispatch',
          authorRole: 'admin',
          createdAt: hoursAgo(5),
        },
      ],
    },
    {
      id: 'CE-2026-2043',
      title: 'Dark traffic signal controller at MG Road & Brigade crosswalk',
      description:
        'Overhead traffic signal lamps are completely unpowered during peak commuter traffic, causing gridlock and pedestrian crossing risk.',
      category: 'Damaged Public Property',
      severity: 'Critical',
      status: 'Assigned',
      department: 'Public Works Department',
      assignedAuthorityId: null,
      assignedCrew: 'Signal & Corridor Unit 1',
      assignmentAccepted: 'accepted',
      location: {
        address: 'MG Road & Brigade Rd Junction',
        district: 'MG Road & CBD (Ward 111)',
        lat: 12.9756,
        lng: 77.6066,
        source: 'map',
      },
      imageUrl: '/src/assets/images/issue_traffic_signal_1796486835560.jpg',
      afterImageUrl: null,
      aiAnalysis: {
        isCivicInfrastructure: true,
        title: 'Unpowered Overhead Traffic Signal Head',
        category: 'Damaged Public Property',
        severity: 'Critical',
        severityReasoning:
          'Active arterial crosswalk signal displays zero illumination, creating direct collision risk.',
        confidence: 0.93,
        description:
          'Cantilevered intersection traffic signal head completely dark above active zebra crosswalk.',
        visibleDamage: 'Complete lamp outage across primary signal faces.',
        affectedInfrastructure: 'Intersection traffic control gantry and pedestrian crosswalk.',
        department: 'Public Works Department',
        urgency: 'Immediate',
        recommendedAction: 'Restore controller power supply and station traffic marshals.',
        summaryLocalized:
          'Dark traffic signal at MG Road & Brigade junction requires immediate electrical and traffic intervention.',
        language: 'en',
        estimatedResolutionHours: 4,
        analyzedAt: hoursAgo(4),
      },
      beforeAfterVerification: null,
      citizenFeedback: null,
      reporterName: 'Rohan Deshmukh',
      reporterId: 'hero-rohan',
      upvotes: 52,
      supportedByUserIds: ['hero-rohan'],
      deadlineAt: hoursFromNow(8),
      isOverdue: false,
      overdueNotified: false,
      createdAt: hoursAgo(4),
      updatedAt: hoursAgo(3),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-2043-1',
          complaintId: 'CE-2026-2043',
          status: 'Assigned',
          note: 'Assigned to Public Works Department for urgent signal controller repair.',
          authorName: 'CivicEye Dispatch',
          authorRole: 'admin',
          createdAt: hoursAgo(3),
        },
      ],
    },
    {
      id: 'CE-2026-2042',
      title: 'Pressurized water main leak along Koramangala 4th Block curb',
      description:
        'Clean potable water has been gushing out of a fractured curb joint beside the storm drain since morning, wasting thousands of liters.',
      category: 'Water Leakage & Pipeline',
      severity: 'High',
      status: 'In Progress',
      department: 'Water Supply Department',
      assignedAuthorityId: null,
      assignedCrew: 'BWSSB Hydraulics Unit 4',
      assignmentAccepted: 'accepted',
      location: {
        address: '1st A Cross, Koramangala 4th Block',
        district: 'Koramangala (Ward 151)',
        lat: 12.9348,
        lng: 77.6251,
        source: 'map',
      },
      imageUrl: '/src/assets/images/issue_water_leak_1796486835340.jpg',
      afterImageUrl: null,
      aiAnalysis: {
        isCivicInfrastructure: true,
        title: 'Curbside Potable Water Pipeline Leakage',
        category: 'Water Leakage & Pipeline',
        severity: 'High',
        severityReasoning:
          'Continuous pressurized water flow indicates subsurface lateral pipe rupture with roadbed erosion risk.',
        confidence: 0.92,
        description:
          'Active clear water discharging through fractured concrete curb into roadside gutter.',
        visibleDamage: 'Cracked concrete curb seam with continuous water stream.',
        affectedInfrastructure: 'Municipal water distribution lateral and road shoulder.',
        department: 'Water Supply Department',
        urgency: 'Urgent',
        recommendedAction: 'Isolate feeder valve, excavate joint, and clamp/replace ruptured pipe.',
        summaryLocalized:
          'Active potable water pipeline leak in Koramangala 4th Block assigned to Water Supply Department.',
        language: 'en',
        estimatedResolutionHours: 16,
        analyzedAt: hoursAgo(10),
      },
      beforeAfterVerification: null,
      citizenFeedback: null,
      reporterName: 'Ananya Rao',
      reporterId: 'hero-ananya',
      upvotes: 24,
      supportedByUserIds: ['hero-ananya'],
      deadlineAt: hoursFromNow(14),
      isOverdue: false,
      overdueNotified: false,
      createdAt: hoursAgo(10),
      updatedAt: hoursAgo(5),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-2042-1',
          complaintId: 'CE-2026-2042',
          status: 'In Progress',
          note: 'Hydraulics crew verified pipe lateral fracture and initiated valve isolation.',
          authorName: 'Water Supply Desk',
          authorRole: 'authority',
          createdAt: hoursAgo(5),
        },
      ],
    },
    {
      id: 'CE-2026-2041',
      title: 'Overflowing municipal bins & sidewalk dumping near Jayanagar Park',
      description:
        'Black refuse bags and cardboard boxes are piled across the pedestrian footpath beside overflowing public waste containers.',
      category: 'Garbage & Illegal Dumping',
      severity: 'Medium',
      status: 'Resolved',
      department: 'Sanitation Department',
      assignedAuthorityId: null,
      assignedCrew: 'Sanitation Route 12',
      assignmentAccepted: 'accepted',
      location: {
        address: '11th Main Rd, Jayanagar 4th Block',
        district: 'Jayanagar 4th Block (Ward 168)',
        lat: 12.9254,
        lng: 77.5938,
        source: 'map',
      },
      imageUrl: '/src/assets/images/issue_garbage_overflow_1796486832857.jpg',
      afterImageUrl: '/src/assets/images/repaired_clean_sidewalk_1796490220341.jpg',
      aiAnalysis: {
        isCivicInfrastructure: true,
        title: 'Sidewalk Municipal Waste Overflow',
        category: 'Garbage & Illegal Dumping',
        severity: 'Medium',
        severityReasoning:
          'Uncontained municipal waste blocks pedestrian access and creates sanitation and pest hazards.',
        confidence: 0.95,
        description:
          'Overflowing municipal bins with scattered garbage bags obstructing concrete sidewalk.',
        visibleDamage: 'Uncontained waste accumulation blocking 50% of sidewalk width.',
        affectedInfrastructure: 'Public footpath and municipal waste collection station.',
        department: 'Sanitation Department',
        urgency: 'Urgent',
        recommendedAction: 'Dispatch compaction hauler and sweep/sanitize sidewalk.',
        summaryLocalized:
          'Overflowing garbage bins in Jayanagar 4th Block cleared by Sanitation Department.',
        language: 'en',
        estimatedResolutionHours: 12,
        analyzedAt: daysAgo(2),
      },
      beforeAfterVerification: {
        repairAssessment:
          'After-repair photograph shows all overflowing garbage bags removed, waste containers emptied and aligned neatly, and the concrete sidewalk completely swept clear.',
        visibleDifferences: [
          'Large pile of black trash bags and cardboard along fence has been completely cleared.',
          'Municipal green waste and recycling bins are closed, empty, and neatly positioned.',
          'Concrete pedestrian footpath is clear of litter and obstructions.',
        ],
        resolutionConfidence: 0.94,
        flaggedForHumanReview: false,
        reviewReason: 'Visual comparison strongly indicates full sanitation clearance. Awaiting citizen confirmation.',
        verifiedAt: hoursAgo(8),
      },
      citizenFeedback: null,
      reporterName: 'Meera Krishnan',
      reporterId: 'hero-meera',
      upvotes: 18,
      supportedByUserIds: ['hero-meera'],
      deadlineAt: hoursAgo(10),
      isOverdue: false,
      overdueNotified: false,
      createdAt: daysAgo(2),
      updatedAt: hoursAgo(8),
      resolvedAt: hoursAgo(8),
      updates: [
        {
          id: 'upd-2041-1',
          complaintId: 'CE-2026-2041',
          status: 'AI Analyzed',
          note: 'Submitted with field photo. Routed to Sanitation Department.',
          authorName: 'Meera Krishnan',
          authorRole: 'citizen',
          createdAt: daysAgo(2),
        },
        {
          id: 'upd-2041-2',
          complaintId: 'CE-2026-2041',
          status: 'Resolved',
          note: 'All containers emptied and footpath sanitized. Before-and-After AI verification passed (0.94 estimate). Awaiting citizen verification.',
          authorName: 'Sanitation Department',
          authorRole: 'authority',
          createdAt: hoursAgo(8),
        },
      ],
    },
    {
      id: 'CE-2026-2040',
      title: 'Secondary road cave-in near Koramangala Inner Ring Road',
      description:
        'Asphalt surface cracking and sinking adjacent to bus stop bay; water pools after every shower, accelerating road breakdown.',
      category: 'Pothole & Road Damage',
      severity: 'High',
      status: 'Assigned',
      department: 'Road Maintenance',
      assignedAuthorityId: null,
      assignedCrew: 'Road Patch Unit Beta-1',
      assignmentAccepted: 'accepted',
      location: {
        address: 'Inner Ring Rd near Ejipura Flyover, Koramangala',
        district: 'Koramangala (Ward 151)',
        lat: 12.9371,
        lng: 77.6278,
        source: 'map',
      },
      imageUrl: '/src/assets/images/issue_pothole_avenue_1796486834196.jpg',
      afterImageUrl: null,
      aiAnalysis: null,
      beforeAfterVerification: null,
      citizenFeedback: null,
      reporterName: 'Ananya Rao',
      reporterId: 'hero-ananya',
      upvotes: 19,
      supportedByUserIds: ['hero-ananya'],
      deadlineAt: hoursAgo(2), // Overdue
      isOverdue: true,
      overdueNotified: true,
      createdAt: hoursAgo(26),
      updatedAt: hoursAgo(12),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-2040-1',
          complaintId: 'CE-2026-2040',
          status: 'Assigned',
          note: 'Assigned to Road Maintenance for sub-base compaction and patch.',
          authorName: 'CivicEye Dispatch',
          authorRole: 'admin',
          createdAt: hoursAgo(12),
        },
      ],
    },
    {
      id: 'CE-2026-2039',
      title: 'Blocked stormwater culvert flooding Koramangala 6th Block',
      description:
        'Silt and plastic debris completely block the roadside storm drain opening, causing sewage-mixed rainwater backup across the lane.',
      category: 'Blocked Drainage & Sewage',
      severity: 'High',
      status: 'Submitted',
      department: 'Drainage Department',
      assignedAuthorityId: null,
      assignedCrew: 'Unassigned',
      assignmentAccepted: 'pending',
      location: {
        address: '6th Cross, Koramangala 6th Block',
        district: 'Koramangala (Ward 151)',
        lat: 12.9380,
        lng: 77.6234,
        source: 'map',
      },
      imageUrl: null,
      afterImageUrl: null,
      aiAnalysis: null,
      beforeAfterVerification: null,
      citizenFeedback: null,
      reporterName: 'Karthik Gowda',
      reporterId: 'hero-karthik',
      upvotes: 16,
      supportedByUserIds: ['hero-karthik'],
      deadlineAt: hoursFromNow(16),
      isOverdue: false,
      overdueNotified: false,
      createdAt: hoursAgo(8),
      updatedAt: hoursAgo(8),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-2039-1',
          complaintId: 'CE-2026-2039',
          status: 'Submitted',
          note: 'Drainage blockage logged by citizen.',
          authorName: 'Karthik Gowda',
          authorRole: 'citizen',
          createdAt: hoursAgo(8),
        },
      ],
    },
    {
      id: 'CE-2026-2038',
      title: 'Recurring streetlight blackout along Indiranagar 12th Main',
      description:
        'Five consecutive LED streetlights along the residential stretch have failed since Wednesday evening, leaving pedestrians in complete darkness.',
      category: 'Broken Streetlight',
      severity: 'High',
      status: 'In Progress',
      department: 'Electrical Department',
      assignedAuthorityId: null,
      assignedCrew: 'BESCOM Streetlight Crew 1',
      assignmentAccepted: 'accepted',
      location: {
        address: '12th Main Rd, HAL 2nd Stage, Indiranagar',
        district: 'Indiranagar (Ward 80)',
        lat: 12.9702,
        lng: 77.6425,
        source: 'map',
      },
      imageUrl: null,
      afterImageUrl: null,
      aiAnalysis: null,
      beforeAfterVerification: null,
      citizenFeedback: null,
      reporterName: 'Karthik Gowda',
      reporterId: 'hero-karthik',
      upvotes: 21,
      supportedByUserIds: ['hero-karthik'],
      deadlineAt: hoursFromNow(10),
      isOverdue: false,
      overdueNotified: false,
      createdAt: hoursAgo(14),
      updatedAt: hoursAgo(6),
      resolvedAt: null,
      updates: [
        {
          id: 'upd-2038-1',
          complaintId: 'CE-2026-2038',
          status: 'In Progress',
          note: 'Feeder panel relay inspection underway.',
          authorName: 'Electrical Department',
          authorRole: 'authority',
          createdAt: hoursAgo(6),
        },
      ],
    },
    {
      id: 'CE-2026-2037',
      title: 'Completed arterial asphalt pothole restoration on Indiranagar CMH Rd',
      description:
        'Large cracked pothole near Metro station exit repaired with full-width milled hot-mix asphalt overlay and fresh white lane markings.',
      category: 'Pothole & Road Damage',
      severity: 'High',
      status: 'Citizen Verified',
      department: 'Road Maintenance',
      assignedAuthorityId: null,
      assignedCrew: 'Road Patch Unit Alpha-1',
      assignmentAccepted: 'accepted',
      location: {
        address: 'CMH Road near Indiranagar Metro',
        district: 'Indiranagar (Ward 80)',
        lat: 12.9784,
        lng: 77.6387,
        source: 'map',
      },
      imageUrl: '/src/assets/images/issue_pothole_avenue_1796486834196.jpg',
      afterImageUrl: '/src/assets/images/repaired_pothole_asphalt_1796490217595.jpg',
      aiAnalysis: {
        isCivicInfrastructure: true,
        title: 'Bus Lane Asphalt Failure near Metro Station',
        category: 'Pothole & Road Damage',
        severity: 'High',
        severityReasoning: 'Deep cavity in high-volume transit corridor.',
        confidence: 0.95,
        description: 'Fractured asphalt cavity exposing gravel sub-base near bus stop.',
        visibleDamage: 'Collapsed asphalt wearing course.',
        affectedInfrastructure: 'Transit lane pavement.',
        department: 'Road Maintenance',
        urgency: 'Urgent',
        recommendedAction: 'Mill damaged section and repave with hot-mix asphalt.',
        summaryLocalized: 'Pothole on CMH Road repaired and verified.',
        language: 'en',
        estimatedResolutionHours: 14,
        analyzedAt: daysAgo(4),
      },
      beforeAfterVerification: {
        repairAssessment:
          'Side-by-side imagery confirms full rectangular hot-mix asphalt resurfacing across the transit lane with crisp repainted directional markings and smooth surface leveling.',
        visibleDifferences: [
          'Deep jagged asphalt cavity has been replaced with a flush, compacted asphalt overlay.',
          'Fresh white lane border lines and directional arrow are clearly painted.',
          'Loose gravel and debris have been fully swept from the carriageway.',
        ],
        resolutionConfidence: 0.96,
        flaggedForHumanReview: false,
        reviewReason: 'High-confidence visual restoration verified by both Gemini Vision and reporting citizen.',
        verifiedAt: daysAgo(3),
      },
      citizenFeedback: {
        rating: 5,
        comment: 'Smooth resurfacing completed overnight with clean lane markings. Great turnaround.',
        verifiedResolved: true,
        submittedBy: 'Ananya Rao',
        submittedAt: daysAgo(2),
      },
      reporterName: 'Ananya Rao',
      reporterId: 'hero-ananya',
      upvotes: 31,
      supportedByUserIds: ['hero-ananya'],
      deadlineAt: daysAgo(3),
      isOverdue: false,
      overdueNotified: false,
      createdAt: daysAgo(4),
      updatedAt: daysAgo(2),
      resolvedAt: daysAgo(3),
      updates: [
        {
          id: 'upd-2037-1',
          complaintId: 'CE-2026-2037',
          status: 'Resolved',
          note: 'Completed asphalt resurfacing and uploaded after-repair inspection photo.',
          authorName: 'Road Maintenance',
          authorRole: 'authority',
          createdAt: daysAgo(3),
        },
        {
          id: 'upd-2037-2',
          complaintId: 'CE-2026-2037',
          status: 'Citizen Verified',
          note: 'Citizen verified repair with 5/5 rating: Smooth resurfacing completed overnight.',
          authorName: 'Ananya Rao',
          authorRole: 'citizen',
          createdAt: daysAgo(2),
        },
      ],
    },
    {
      id: 'CE-2026-2036',
      title: 'Fallen rain-soaked tree branch blocking Malleswaram 8th Cross',
      description:
        'Large tree limb snapped during evening winds and is partially obstructing the left lane and pedestrian sidewalk.',
      category: 'Fallen Tree & Public Hazard',
      severity: 'Medium',
      status: 'Closed',
      department: 'Public Works Department',
      assignedAuthorityId: null,
      assignedCrew: 'Urban Forestry Crew 3',
      assignmentAccepted: 'accepted',
      location: {
        address: '8th Cross, Malleswaram',
        district: 'Malleswaram (Ward 65)',
        lat: 13.0035,
        lng: 77.5712,
        source: 'map',
      },
      imageUrl: null,
      afterImageUrl: null,
      aiAnalysis: null,
      beforeAfterVerification: null,
      citizenFeedback: {
        rating: 4,
        comment: 'Cleared within 8 hours and road reopened safely.',
        verifiedResolved: true,
        submittedBy: 'Meera Krishnan',
        submittedAt: daysAgo(5),
      },
      reporterName: 'Meera Krishnan',
      reporterId: 'hero-meera',
      upvotes: 12,
      supportedByUserIds: ['hero-meera'],
      deadlineAt: daysAgo(5),
      isOverdue: false,
      overdueNotified: false,
      createdAt: daysAgo(6),
      updatedAt: daysAgo(5),
      resolvedAt: daysAgo(5),
      updates: [
        {
          id: 'upd-2036-1',
          complaintId: 'CE-2026-2036',
          status: 'Closed',
          note: 'Branch cleared, debris hauled, and ticket closed after citizen verification.',
          authorName: 'CivicEye Admin',
          authorRole: 'admin',
          createdAt: daysAgo(5),
        },
      ],
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'notif-201',
      complaintId: 'CE-2026-2045',
      title: 'SLA Overdue Escalation: CE-2026-2045',
      message: 'Critical pothole on Koramangala 80ft Road has exceeded its 12-hour resolution deadline.',
      severity: 'critical',
      read: false,
      targetRole: 'all',
      targetUserId: null,
      createdAt: hoursAgo(2),
    },
    {
      id: 'notif-202',
      complaintId: 'CE-2026-2041',
      title: 'Before-and-After Repair Ready for Citizen Verification',
      message: 'Sanitation Department uploaded completion photo for CE-2026-2041 (0.94 AI repair estimate). Please confirm or reopen.',
      severity: 'success',
      read: false,
      targetRole: 'all',
      targetUserId: 'hero-meera',
      createdAt: hoursAgo(8),
    },
    {
      id: 'notif-203',
      complaintId: 'CE-2026-2044',
      title: 'Critical Streetlight Hazard Assigned',
      message: 'CE-2026-2044 (Indiranagar 100ft Rd) assigned to Electrical Department with Urgent SLA.',
      severity: 'warning',
      read: false,
      targetRole: 'all',
      targetUserId: null,
      createdAt: hoursAgo(5),
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'aud-1',
      actorId: null,
      actorName: 'CivicEye System',
      actorRole: 'system',
      action: 'SLA_ESCALATION',
      targetId: 'CE-2026-2045',
      details: 'Flagged Critical complaint overdue past 12h SLA window.',
      createdAt: hoursAgo(2),
    },
    {
      id: 'aud-2',
      actorId: null,
      actorName: 'Sanitation Department',
      actorRole: 'authority',
      action: 'RESOLVE_WITH_VERIFICATION',
      targetId: 'CE-2026-2041',
      details: 'Uploaded after-repair photo; Gemini before-after confidence estimate 0.94.',
      createdAt: hoursAgo(8),
    },
    {
      id: 'aud-3',
      actorId: 'hero-ananya',
      actorName: 'Ananya Rao',
      actorRole: 'citizen',
      action: 'CITIZEN_VERIFY_REPAIR',
      targetId: 'CE-2026-2037',
      details: 'Citizen confirmed resolution with 5-star rating (+25 Civic Hero pts).',
      createdAt: daysAgo(2),
    },
  ];

  return {
    schemaVersion: 3,
    users: seedContributors,
    complaints,
    notifications,
    auditLogs,
    settings: {
      slaHoursBySeverity: { ...DEFAULT_SLA_HOURS },
      categoryDepartmentMap: { ...DEFAULT_CATEGORY_DEPARTMENT_MAP },
      escalationEnabled: true,
    },
    adminPasscodeHash: null,
    nextTicketSeq: 2046,
  };
}

interface InternalComplaint extends Complaint {
  rewardedSubmitPoints?: number;
  rewardedVerify?: boolean;
  duplicateBonusUserIds?: string[];
}

function createBackupFile(reason: string): void {
  if (!fs.existsSync(DB_PATH)) return;
  try {
    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(BACKUPS_DIR, `civiceye-db-${reason}-${stamp}.json`);
    fs.copyFileSync(DB_PATH, dest);
  } catch {
    // Non-fatal if backup dir cannot be written
  }
}

function migrateDatabaseToV3(parsed: Partial<DatabaseSchema>): DatabaseSchema {
  createBackupFile(`pre-v3-v${parsed.schemaVersion ?? 'unknown'}`);
  const users: StoredUser[] = Array.isArray(parsed.users)
    ? parsed.users.map((u) => {
        const verified = typeof u.emailVerified === 'boolean' ? u.emailVerified : true;
        const legacyBadges = Array.isArray(u.badges) ? u.badges : [];
        const dupCount =
          typeof u.duplicatePreventCount === 'number'
            ? u.duplicatePreventCount
            : legacyBadges.includes('Duplicate Buster') || legacyBadges.includes('Neighborhood Sentinel')
              ? 1
              : 0;
        const repCount =
          typeof u.repairVerifiedCount === 'number'
            ? u.repairVerifiedCount
            : legacyBadges.includes('Quality Auditor') || legacyBadges.includes('Civic Verifier')
              ? 1
              : 0;
        return {
          ...u,
          tokenVersion: typeof u.tokenVersion === 'number' ? u.tokenVersion : 0,
          emailVerified: verified,
          duplicatePreventCount: dupCount,
          repairVerifiedCount: repCount,
          badges: computeBadges({
            points: u.points || 0,
            verifiedContributions: u.verifiedContributions || 0,
            duplicatePreventCount: dupCount,
            repairVerifiedCount: repCount,
          }),
        };
      })
    : [];

  const complaints: InternalComplaint[] = Array.isArray(parsed.complaints)
    ? parsed.complaints.map((c) => {
        const ic = c as InternalComplaint;
        return {
          ...ic,
          supportedByUserIds: Array.isArray(ic.supportedByUserIds) ? ic.supportedByUserIds : [],
          rewardedSubmitPoints:
            typeof ic.rewardedSubmitPoints === 'number'
              ? ic.rewardedSubmitPoints
              : ic.reporterId
                ? ic.imageUrl
                  ? 40
                  : 25
                : 0,
          rewardedVerify:
            typeof ic.rewardedVerify === 'boolean'
              ? ic.rewardedVerify
              : ic.status === 'Citizen Verified' || ic.status === 'Closed',
        };
      })
    : [];

  return {
    schemaVersion: 3,
    users,
    complaints,
    notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    settings: parsed.settings ?? {
      slaHoursBySeverity: { ...DEFAULT_SLA_HOURS },
      categoryDepartmentMap: { ...DEFAULT_CATEGORY_DEPARTMENT_MAP },
      escalationEnabled: true,
    },
    adminPasscodeHash: parsed.adminPasscodeHash ?? null,
    nextTicketSeq: typeof parsed.nextTicketSeq === 'number' ? parsed.nextTicketSeq : 2046,
  };
}

let dbCache: DatabaseSchema | null = null;

function refreshOverdueState(db: DatabaseSchema): boolean {
  let changed = false;
  const now = Date.now();
  for (const c of db.complaints) {
    const terminal = isTerminalStatus(c.status);
    const overdue = !terminal && new Date(c.deadlineAt).getTime() < now;
    if (c.isOverdue !== overdue) {
      c.isOverdue = overdue;
      changed = true;
    }
    if (overdue && !c.overdueNotified && db.settings.escalationEnabled) {
      c.overdueNotified = true;
      db.notifications.unshift({
        id: `notif_${crypto.randomBytes(6).toString('hex')}`,
        complaintId: c.id,
        title: `Overdue Complaint Escalated: ${c.id}`,
        message: `${c.title} (${c.department}) passed its target resolution deadline.`,
        severity: 'critical',
        read: false,
        targetRole: 'authority',
        targetDepartment: c.department,
        targetUserId: c.reporterId,
        readByUserIds: [],
        createdAt: new Date().toISOString(),
      });
      changed = true;
    }
  }
  return changed;
}

function loadDb(): DatabaseSchema {
  if (dbCache) {
    if (refreshOverdueState(dbCache)) persistDb();
    return dbCache;
  }
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      if (parsed && parsed.schemaVersion === 3 && Array.isArray(parsed.complaints)) {
        dbCache = parsed as DatabaseSchema;
        if (refreshOverdueState(dbCache)) persistDb();
        return dbCache;
      }
      if (parsed && (parsed.schemaVersion === 2 || Array.isArray(parsed.complaints))) {
        dbCache = migrateDatabaseToV3(parsed);
        refreshOverdueState(dbCache);
        persistDb();
        return dbCache;
      }
    } catch (err) {
      createBackupFile('corrupt-unparsed');
      throw new Error(
        `Existing database at ${DB_PATH} could not be parsed. A backup was saved to ${BACKUPS_DIR}. (${err instanceof Error ? err.message : 'parse error'})`
      );
    }
  }
  dbCache = buildInitialSeed();
  persistDb();
  return dbCache;
}

function persistDb(): void {
  if (!dbCache) return;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${DB_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(dbCache, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function recordAuditLog(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): void {
  const db = loadDb();
  db.auditLogs.unshift({
    ...entry,
    id: `aud_${crypto.randomBytes(6).toString('hex')}`,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) {
    db.auditLogs = db.auditLogs.slice(0, 200);
  }
  persistDb();
}

export function awardCitizenPoints(
  userId: string | null | undefined,
  pointsDelta: number,
  options: {
    incrementVerified?: boolean;
    incrementDuplicatePrevent?: boolean;
    incrementRepairVerified?: boolean;
  } = {}
): void {
  if (!userId) return;
  const db = loadDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return;
  user.points = Math.max(0, user.points + pointsDelta);
  user.monthlyPoints = Math.max(0, user.monthlyPoints + pointsDelta);
  if (options.incrementVerified) {
    user.verifiedContributions = Math.max(0, user.verifiedContributions + 1);
  }
  if (options.incrementDuplicatePrevent) {
    user.duplicatePreventCount = (user.duplicatePreventCount ?? 0) + 1;
  }
  if (options.incrementRepairVerified) {
    user.repairVerifiedCount = (user.repairVerifiedCount ?? 0) + 1;
  }
  user.badges = computeBadges(user);
  persistDb();
}

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    department: user.department,
    ward: user.ward,
    active: user.active,
    emailVerified: Boolean(user.emailVerified),
    points: user.points,
    monthlyPoints: user.monthlyPoints,
    verifiedContributions: user.verifiedContributions,
    badges: user.badges,
    createdAt: user.createdAt,
  };
}

export function getAdminAuthStatus() {
  const db = loadDb();
  const envPasscodeConfigured = Boolean(
    process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0
  );
  const hasAdmin =
    Boolean(db.adminPasscodeHash) || db.users.some((u) => u.role === 'admin' && u.passwordHash);
  return {
    envPasscodeConfigured,
    adminClaimRequired: !envPasscodeConfigured && !hasAdmin,
    adminPasscodeHash: db.adminPasscodeHash,
  };
}

export function setAdminPasscodeHash(hash: string): void {
  const db = loadDb();
  db.adminPasscodeHash = hash;
  persistDb();
}

export function findUserByEmail(email: string): StoredUser | undefined {
  const db = loadDb();
  const normalized = email.trim().toLowerCase();
  return db.users.find((u) => u.email.toLowerCase() === normalized);
}

export function findUserById(id: string): StoredUser | undefined {
  const db = loadDb();
  return db.users.find((u) => u.id === id);
}

export function listAllUsers(): PublicUser[] {
  const db = loadDb();
  return db.users.map(toPublicUser);
}

export function createUser(input: {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  department?: string;
  ward?: string;
  emailVerified?: boolean;
  verificationTokenHash?: string | null;
  verificationTokenExpiresAt?: string | null;
}): StoredUser {
  const db = loadDb();
  const user: StoredUser = {
    id: `usr_${crypto.randomBytes(8).toString('hex')}`,
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    passwordHash: input.passwordHash,
    tokenVersion: 0,
    role: input.role,
    department: input.department?.trim() || undefined,
    ward: input.ward?.trim() || 'Koramangala (Ward 151)',
    active: true,
    emailVerified: Boolean(input.emailVerified),
    verificationTokenHash: input.verificationTokenHash ?? null,
    verificationTokenExpiresAt: input.verificationTokenExpiresAt ?? null,
    resetTokenHash: null,
    resetTokenExpiresAt: null,
    points: 0,
    monthlyPoints: 0,
    verifiedContributions: 0,
    duplicatePreventCount: 0,
    repairVerifiedCount: 0,
    badges: [],
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  if (input.role === 'citizen') {
    db.notifications.unshift({
      id: `notif_${crypto.randomBytes(6).toString('hex')}`,
      complaintId: null,
      title: `Welcome to CivicEye AI, ${user.name}`,
      message: user.emailVerified
        ? `Citizen account registered (${user.email}). Submit a verified issue to earn your first Civic Hero points.`
        : `Citizen account registered (${user.email}). Verify your email address to activate full verified contributor status.`,
      severity: 'info',
      read: false,
      targetRole: 'citizen',
      targetUserId: user.id,
      readByUserIds: [],
      createdAt: user.createdAt,
    });
  }
  persistDb();
  return user;
}

export function setUserVerificationToken(
  userId: string,
  tokenHash: string,
  expiresAtIso: string
): StoredUser | null {
  const db = loadDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;
  user.verificationTokenHash = tokenHash;
  user.verificationTokenExpiresAt = expiresAtIso;
  persistDb();
  return user;
}

export function verifyUserByTokenHash(tokenHash: string): { user?: StoredUser; error?: string } {
  const db = loadDb();
  const user = db.users.find((u) => u.verificationTokenHash === tokenHash);
  if (!user) {
    return { error: 'Verification link is invalid or has already been used.' };
  }
  if (
    user.verificationTokenExpiresAt &&
    new Date(user.verificationTokenExpiresAt).getTime() < Date.now()
  ) {
    return { error: 'Verification link has expired. Please request a new verification email.' };
  }
  user.emailVerified = true;
  user.verificationTokenHash = null;
  user.verificationTokenExpiresAt = null;
  persistDb();
  return { user };
}

export function setUserResetToken(
  userId: string,
  tokenHash: string,
  expiresAtIso: string
): StoredUser | null {
  const db = loadDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;
  user.resetTokenHash = tokenHash;
  user.resetTokenExpiresAt = expiresAtIso;
  persistDb();
  return user;
}

export function resetUserPasswordByTokenHash(
  tokenHash: string,
  newPasswordHash: string
): { user?: StoredUser; error?: string } {
  const db = loadDb();
  const user = db.users.find((u) => u.resetTokenHash === tokenHash);
  if (!user) {
    return { error: 'Password reset link is invalid or has already been used.' };
  }
  if (user.resetTokenExpiresAt && new Date(user.resetTokenExpiresAt).getTime() < Date.now()) {
    return { error: 'Password reset link has expired. Please request a new password reset.' };
  }
  user.passwordHash = newPasswordHash;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  user.resetTokenHash = null;
  user.resetTokenExpiresAt = null;
  persistDb();
  return { user };
}

export function adminUpdateUser(
  userId: string,
  patch: { role?: UserRole; department?: string | null; active?: boolean; passwordHash?: string }
): PublicUser | null {
  const db = loadDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;
  let revokeTokens = false;
  if (patch.role && patch.role !== user.role) {
    user.role = patch.role;
    revokeTokens = true;
    if (patch.role !== 'authority' && patch.department === undefined) {
      user.department = undefined;
    }
  }
  if (patch.department !== undefined) {
    user.department = patch.department ? patch.department : undefined;
  }
  if (typeof patch.active === 'boolean') {
    if (!patch.active && user.active) revokeTokens = true;
    user.active = patch.active;
  }
  if (typeof patch.passwordHash === 'string' && patch.passwordHash.length > 0) {
    user.passwordHash = patch.passwordHash;
    revokeTokens = true;
  }
  if (revokeTokens) {
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  }
  persistDb();
  return toPublicUser(user);
}

export function updateUserPassword(userId: string, newPasswordHash: string): boolean {
  const db = loadDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return false;
  user.passwordHash = newPasswordHash;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  persistDb();
  return true;
}

export function getSystemSettings(): SystemSettings {
  return loadDb().settings;
}

export function updateSystemSettings(patch: Partial<SystemSettings>): SystemSettings {
  const db = loadDb();
  if (patch.slaHoursBySeverity) {
    for (const sev of ISSUE_SEVERITIES) {
      const val = Number(patch.slaHoursBySeverity[sev]);
      if (Number.isFinite(val) && val >= 1 && val <= 720) {
        db.settings.slaHoursBySeverity[sev] = Math.round(val);
      }
    }
  }
  if (patch.categoryDepartmentMap) {
    for (const cat of ISSUE_CATEGORIES) {
      const dept = patch.categoryDepartmentMap[cat];
      if (typeof dept === 'string' && dept.trim().length > 0) {
        db.settings.categoryDepartmentMap[cat] = dept.trim();
      }
    }
  }
  if (typeof patch.escalationEnabled === 'boolean') {
    db.settings.escalationEnabled = patch.escalationEnabled;
  }
  persistDb();
  return db.settings;
}

export function listAuditLogs(): AuditLogEntry[] {
  return [...loadDb().auditLogs];
}

export function listComplaints(filters?: {
  status?: string;
  severity?: string;
  category?: string;
  department?: string;
  district?: string;
  reporterId?: string;
  days?: number;
  search?: string;
}): Complaint[] {
  const db = loadDb();
  let items = [...db.complaints];

  if (filters?.status && filters.status !== 'All') {
    items = items.filter((c) => c.status === filters.status);
  }
  if (filters?.severity && filters.severity !== 'All') {
    items = items.filter((c) => c.severity === filters.severity);
  }
  if (filters?.category && filters.category !== 'All') {
    items = items.filter((c) => c.category === filters.category);
  }
  if (filters?.department && filters.department !== 'All') {
    items = items.filter((c) => c.department === filters.department);
  }
  if (filters?.district && filters.district !== 'All') {
    items = items.filter((c) => c.location.district === filters.district);
  }
  if (filters?.reporterId) {
    items = items.filter((c) => c.reporterId === filters.reporterId);
  }
  if (filters?.days && Number.isFinite(filters.days) && filters.days > 0) {
    const cutoff = Date.now() - filters.days * 86400 * 1000;
    items = items.filter((c) => new Date(c.createdAt).getTime() >= cutoff);
  }
  if (filters?.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    items = items.filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.location.address.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q)
    );
  }

  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return items;
}

export function getComplaintById(id: string): Complaint | undefined {
  return loadDb().complaints.find((c) => c.id === id);
}

export function findDuplicateCandidates(input: {
  category: IssueCategory;
  lat: number;
  lng: number;
  title?: string;
  description?: string;
  imageSha256?: string | null;
}): DuplicateCandidate[] {
  const db = loadDb();
  const queryWords = new Set(
    `${input.title || ''} ${input.description || ''}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3)
  );
  const nowMs = Date.now();
  const candidates: DuplicateCandidate[] = [];

  for (const c of db.complaints) {
    if (c.status === 'Closed' || c.status === 'Rejected') continue;
    const distanceMeters = haversineMeters(input.lat, input.lng, c.location.lat, c.location.lng);
    const sameCategory = c.category === input.category;
    const hoursApart = Math.abs(nowMs - new Date(c.createdAt).getTime()) / (3600 * 1000);
    const sameImage = Boolean(input.imageSha256 && c.imageSha256 && input.imageSha256 === c.imageSha256);

    const targetWords = new Set(
      `${c.title} ${c.description}`
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length > 3)
    );
    let overlap = 0;
    for (const w of queryWords) {
      if (targetWords.has(w)) overlap += 1;
    }
    const textSim =
      queryWords.size > 0 ? Math.min(1, overlap / Math.max(3, Math.min(queryWords.size, targetWords.size))) : 0;

    // Score proximity + category + text similarity + submission time + image hash
    let score = 0;
    const reasons: string[] = [];
    if (sameImage) {
      score += 0.55;
      reasons.push('Matching image upload');
    }
    if (sameCategory) {
      score += 0.35;
      reasons.push(`Same category (${c.category})`);
    }
    if (distanceMeters <= 150) {
      score += 0.5;
      reasons.push(`Very close (${distanceMeters}m away)`);
    } else if (distanceMeters <= 500) {
      score += 0.35;
      reasons.push(`Nearby (${distanceMeters}m away)`);
    } else if (distanceMeters <= 1200 && sameCategory) {
      score += 0.2;
      reasons.push(`Same corridor (${(distanceMeters / 1000).toFixed(1)}km)`);
    }
    if (hoursApart <= 72 && (sameCategory || distanceMeters <= 500)) {
      score += 0.1;
      reasons.push(`Reported within ${Math.max(1, Math.round(hoursApart))}h`);
    }
    if (textSim >= 0.25) {
      score += Math.round(textSim * 0.25 * 100) / 100;
      reasons.push('Similar issue description');
    }

    if ((score >= 0.5 && distanceMeters <= 2000) || sameImage) {
      candidates.push({
        complaintId: c.id,
        title: c.title,
        category: c.category,
        status: c.status,
        severity: c.severity,
        address: c.location.address,
        distanceMeters,
        similarityScore: Math.min(0.98, Math.round(score * 100) / 100),
        reason: reasons.join(' · '),
        imageUrl: c.imageUrl,
        upvotes: c.upvotes,
      });
    }
  }

  return candidates.sort((a, b) => b.similarityScore - a.similarityScore).slice(0, 4);
}

export function listPotentialDuplicatePairs(): DuplicatePair[] {
  const db = loadDb();
  const active = db.complaints.filter((c) => c.status !== 'Closed' && c.status !== 'Rejected');
  const pairs: DuplicatePair[] = [];

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      const distanceMeters = haversineMeters(a.location.lat, a.location.lng, b.location.lat, b.location.lng);
      if (distanceMeters > 1500) continue;

      const sameCategory = a.category === b.category;
      const hoursApart = Math.abs(new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) / (3600 * 1000);

      const wordsA = new Set(
        `${a.title} ${a.description}`.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3)
      );
      const wordsB = new Set(
        `${b.title} ${b.description}`.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3)
      );
      let overlap = 0;
      for (const w of wordsA) {
        if (wordsB.has(w)) overlap += 1;
      }
      const textSim =
        wordsA.size > 0 && wordsB.size > 0
          ? Math.min(1, overlap / Math.max(3, Math.min(wordsA.size, wordsB.size)))
          : 0;

      let score = 0;
      const reasons: string[] = [];
      if (a.imageSha256 && b.imageSha256 && a.imageSha256 === b.imageSha256) {
        score += 0.5;
        reasons.push('Matching image upload');
      }
      if (sameCategory) {
        score += 0.35;
        reasons.push(`Same category (${a.category})`);
      }
      if (distanceMeters <= 200) {
        score += 0.45;
        reasons.push(`${distanceMeters}m apart`);
      } else if (distanceMeters <= 700) {
        score += 0.3;
        reasons.push(`${distanceMeters}m apart`);
      } else if (sameCategory) {
        score += 0.15;
        reasons.push(`${(distanceMeters / 1000).toFixed(1)}km corridor`);
      }
      if (hoursApart <= 72) {
        score += 0.12;
        reasons.push(`Filed within ${Math.max(1, Math.round(hoursApart))}h`);
      }
      if (textSim >= 0.25) {
        score += Math.round(textSim * 0.2 * 100) / 100;
        reasons.push('Similar description');
      }

      if (score >= 0.55) {
        // Older or higher-upvoted complaint is suggested as primary
        const aIsPrimary =
          new Date(a.createdAt).getTime() <= new Date(b.createdAt).getTime() || a.upvotes > b.upvotes;
        const primary = aIsPrimary ? a : b;
        const duplicate = aIsPrimary ? b : a;
        pairs.push({
          primary: {
            id: primary.id,
            title: primary.title,
            category: primary.category,
            severity: primary.severity,
            status: primary.status,
            address: primary.location.address,
            upvotes: primary.upvotes,
            createdAt: primary.createdAt,
          },
          duplicate: {
            id: duplicate.id,
            title: duplicate.title,
            category: duplicate.category,
            severity: duplicate.severity,
            status: duplicate.status,
            address: duplicate.location.address,
            upvotes: duplicate.upvotes,
            createdAt: duplicate.createdAt,
          },
          distanceMeters,
          similarityScore: Math.min(0.98, Math.round(score * 100) / 100),
          reason: reasons.join(' · '),
        });
      }
    }
  }

  return pairs.sort((a, b) => b.similarityScore - a.similarityScore).slice(0, 20);
}

export function mergeDuplicateComplaints(
  primaryId: string,
  duplicateId: string,
  actor: { id: string; name: string; role: UserRole }
): { primary: Complaint; duplicate: Complaint } | null {
  if (primaryId === duplicateId) return null;
  const db = loadDb();
  const primary = db.complaints.find((c) => c.id === primaryId);
  const duplicate = db.complaints.find((c) => c.id === duplicateId);
  if (!primary || !duplicate) return null;

  const nowIso = new Date().toISOString();

  // Merge unique supporters and upvote count without deleting the citizen's original record
  let overlapCount = 0;
  for (const uid of duplicate.supportedByUserIds) {
    if (primary.supportedByUserIds.includes(uid)) {
      overlapCount += 1;
    } else {
      primary.supportedByUserIds.push(uid);
    }
  }
  const netAdditionalVotes = Math.max(0, duplicate.upvotes - overlapCount);
  primary.upvotes += netAdditionalVotes;
  primary.updatedAt = nowIso;
  primary.updates.push({
    id: `upd_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: primary.id,
    status: primary.status,
    note: `Administrator merged duplicate report ${duplicate.id} (reported by ${duplicate.reporterName}) into this primary ticket. Combined support: ${primary.upvotes}.`,
    authorName: actor.name,
    authorRole: actor.role,
    createdAt: nowIso,
  });

  duplicate.status = 'Closed';
  duplicate.isOverdue = false;
  duplicate.updatedAt = nowIso;
  duplicate.updates.push({
    id: `upd_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: duplicate.id,
    status: 'Closed',
    note: `Merged into primary complaint ${primary.id} by Administrator. Your report remains archived and linked to ${primary.id} for tracking.`,
    authorName: actor.name,
    authorRole: actor.role,
    createdAt: nowIso,
  });

  db.notifications.unshift({
    id: `notif_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: primary.id,
    title: `Duplicate Report Merged: ${duplicate.id} → ${primary.id}`,
    message: `Report ${duplicate.id} was linked into primary ticket ${primary.id} so repair crews can resolve both together.`,
    severity: 'info',
    read: false,
    targetRole: 'all',
    targetUserId: duplicate.reporterId,
    readByUserIds: [],
    createdAt: nowIso,
  });

  recordAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'ADMIN_MERGED_DUPLICATE',
    targetId: `${duplicate.id}->${primary.id}`,
    details: `Merged duplicate complaint ${duplicate.id} into ${primary.id} without deleting citizen record.`,
  });

  persistDb();
  return { primary, duplicate };
}

export function createComplaint(input: {
  title: string;
  description: string;
  citizenNotes?: string;
  category: IssueCategory;
  severity: IssueSeverity;
  location: Complaint['location'];
  imageUrl: string | null;
  imageSha256?: string | null;
  aiAnalysis: Complaint['aiAnalysis'];
  reporterName: string;
  reporterId: string | null;
}): Complaint {
  const db = loadDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const id = `CE-2026-${db.nextTicketSeq++}`;

  const aiMatchesCategory =
    input.aiAnalysis && input.aiAnalysis.category === input.category && input.aiAnalysis.department;
  const department =
    (aiMatchesCategory ? input.aiAnalysis!.department : null) ||
    db.settings.categoryDepartmentMap[input.category] ||
    DEFAULT_CATEGORY_DEPARTMENT_MAP[input.category] ||
    'Public Works Department';

  const slaHours = db.settings.slaHoursBySeverity[input.severity] || DEFAULT_SLA_HOURS[input.severity];
  const deadlineAt = new Date(now.getTime() + slaHours * 3600 * 1000).toISOString();

  const initialStatus: IssueStatus = input.aiAnalysis ? 'AI Analyzed' : 'Submitted';
  const isAiVerified = Boolean(input.aiAnalysis && input.aiAnalysis.isCivicInfrastructure && input.imageUrl);
  const initialPts = input.reporterId && isAiVerified ? 40 : 0;

  const updates: StatusUpdateEntry[] = [
    {
      id: `upd_${crypto.randomBytes(6).toString('hex')}`,
      complaintId: id,
      status: initialStatus,
      note: input.aiAnalysis
        ? `Submitted with Gemini Vision analysis (${input.severity}, ${Math.round(input.aiAnalysis.confidence * 100)}% model estimate). Recommended: ${department}.`
        : `Submitted by ${input.reporterName}. Routed to ${department}.`,
      authorName: input.reporterName,
      authorRole: 'citizen',
      createdAt: nowIso,
    },
  ];

  const complaint: InternalComplaint = {
    id,
    title: input.title,
    description: input.description,
    citizenNotes: input.citizenNotes,
    category: input.category,
    severity: input.severity,
    status: initialStatus,
    department,
    assignedAuthorityId: null,
    assignedCrew: 'Pending Assignment',
    assignmentAccepted: 'pending',
    location: input.location,
    imageUrl: input.imageUrl,
    imageSha256: input.imageSha256 ?? null,
    afterImageUrl: null,
    aiAnalysis: input.aiAnalysis,
    beforeAfterVerification: null,
    citizenFeedback: null,
    reporterName: input.reporterName,
    reporterId: input.reporterId,
    upvotes: 1,
    supportedByUserIds: input.reporterId ? [input.reporterId] : [],
    rewardedSubmitPoints: initialPts,
    rewardedVerify: false,
    duplicateBonusUserIds: [],
    deadlineAt,
    isOverdue: false,
    overdueNotified: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    resolvedAt: null,
    updates,
  };

  db.complaints.unshift(complaint);

  // Award Civic Hero points only when verified by AI Vision evidence (otherwise upon Authority verification)
  if (input.reporterId && initialPts > 0) {
    awardCitizenPoints(input.reporterId, initialPts, { incrementVerified: true });
  }

  db.notifications.unshift({
    id: `notif_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: id,
    title:
      input.severity === 'Critical'
        ? `Critical Issue Submitted: ${id}`
        : `New Complaint Submitted: ${id}`,
    message: `${complaint.title} at ${complaint.location.address} → ${department} (SLA: ${slaHours}h).`,
    severity: input.severity === 'Critical' ? 'critical' : 'info',
    read: false,
    targetRole: 'authority',
    targetDepartment: department,
    targetUserId: input.reporterId,
    readByUserIds: [],
    createdAt: nowIso,
  });

  recordAuditLog({
    actorId: input.reporterId,
    actorName: input.reporterName,
    actorRole: input.reporterId ? 'citizen' : 'guest',
    action: 'COMPLAINT_SUBMITTED',
    targetId: id,
    details: `Submitted ${input.category} (${input.severity}) routed to ${department}.`,
  });

  persistDb();
  return complaint;
}

export function assignOrUpdateComplaint(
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
  },
  actor: { id: string; name: string; role: UserRole }
): Complaint | null {
  const db = loadDb();
  const c = db.complaints.find((item) => item.id === id) as InternalComplaint | undefined;
  if (!c) return null;

  const nowIso = new Date().toISOString();
  const previousDepartment = c.department;
  const departmentChanged = Boolean(patch.department && patch.department !== previousDepartment);

  if (patch.department) {
    c.department = patch.department;
    if (departmentChanged) {
      c.assignmentAccepted = patch.assignmentAccepted || 'pending';
      c.assignedAuthorityId = null;
    }
  }
  if (patch.assignedAuthorityId !== undefined) {
    c.assignedAuthorityId = patch.assignedAuthorityId;
  } else if (actor.role === 'authority') {
    c.assignedAuthorityId = actor.id;
  }
  if (patch.severity) c.severity = patch.severity;
  if (typeof patch.assignedCrew === 'string') {
    c.assignedCrew = patch.assignedCrew.trim() || c.assignedCrew;
  }
  if (patch.assignmentAccepted) {
    c.assignmentAccepted = patch.assignmentAccepted;
  }
  if (patch.rejectionReason !== undefined) {
    c.rejectionReason = patch.rejectionReason;
  }
  if (patch.deadlineHoursOverride && Number.isFinite(patch.deadlineHoursOverride)) {
    c.deadlineAt = new Date(Date.now() + patch.deadlineHoursOverride * 3600 * 1000).toISOString();
    c.isOverdue = false;
    c.overdueNotified = false;
  }
  if (patch.status) {
    c.status = patch.status;
    if (patch.status === 'Closed') {
      c.isOverdue = false;
      if (!c.resolvedAt) c.resolvedAt = nowIso;
    } else if (patch.status === 'Rejected') {
      c.isOverdue = false;
    }
  }
  c.updatedAt = nowIso;

  // Award verified submission points once when authority verifies/accepts/starts a previously unrewarded report;
  // revoke if rejected as invalid/fake.
  if (c.reporterId && !c.reporterId.startsWith('hero-')) {
    if (c.status === 'Rejected') {
      if ((c.rewardedSubmitPoints ?? 0) > 0) {
        awardCitizenPoints(c.reporterId, -(c.rewardedSubmitPoints ?? 0));
        const reporter = db.users.find((u) => u.id === c.reporterId);
        if (reporter && reporter.verifiedContributions > 0) {
          reporter.verifiedContributions -= 1;
          reporter.badges = computeBadges(reporter);
        }
        c.rewardedSubmitPoints = 0;
      }
    } else if (
      ['Verified', 'Assigned', 'In Progress', 'Resolved'].includes(c.status) &&
      (!c.rewardedSubmitPoints || c.rewardedSubmitPoints === 0)
    ) {
      const earned = c.imageUrl ? 40 : 25;
      c.rewardedSubmitPoints = earned;
      awardCitizenPoints(c.reporterId, earned, { incrementVerified: true });
    }
  }

  const noteText =
    patch.note && patch.note.trim().length > 0
      ? patch.note.trim()
      : patch.requestInfo
        ? 'Additional details or clearer evidence requested by municipal authority.'
        : `Status updated to ${c.status} · Department: ${c.department} · Crew: ${c.assignedCrew}`;

  c.updates.push({
    id: `upd_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    status: c.status,
    note: patch.requestInfo ? `Additional Information Requested: ${noteText}` : noteText,
    authorName: actor.name,
    authorRole: actor.role,
    createdAt: nowIso,
  });

  if (departmentChanged) {
    db.notifications.unshift({
      id: `notif_${crypto.randomBytes(6).toString('hex')}`,
      complaintId: c.id,
      title: `Complaint Routed to ${c.department}: ${c.id}`,
      message: `${c.title} reassigned from ${previousDepartment} to ${c.department}.`,
      severity: c.severity === 'Critical' ? 'critical' : 'warning',
      read: false,
      targetRole: 'authority',
      targetDepartment: c.department,
      targetUserId: null,
      readByUserIds: [],
      createdAt: nowIso,
    });
  }

  db.notifications.unshift({
    id: `notif_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    title: patch.requestInfo
      ? `Additional Information Requested: ${c.id}`
      : c.status === 'Verified'
        ? `Complaint Verified: ${c.id}`
        : c.status === 'Assigned'
          ? `Complaint Assigned: ${c.id}`
          : c.status === 'In Progress'
            ? `Work Started: ${c.id}`
            : c.status === 'Rejected'
              ? `Assignment Rejected: ${c.id}`
              : `Status Updated: ${c.id} → ${c.status}`,
    message: `${c.title} — ${noteText}`,
    severity:
      c.status === 'Rejected'
        ? 'critical'
        : patch.requestInfo || c.status === 'In Progress'
          ? 'warning'
          : c.status === 'Closed' || c.status === 'Verified'
            ? 'success'
            : 'info',
    read: false,
    targetRole: 'citizen',
    targetDepartment: c.department,
    targetUserId: c.reporterId,
    readByUserIds: [],
    createdAt: nowIso,
  });

  recordAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: patch.requestInfo
      ? 'COMPLAINT_INFO_REQUESTED'
      : `COMPLAINT_${c.status.toUpperCase().replace(/\s+/g, '_')}`,
    targetId: c.id,
    details: noteText,
  });

  persistDb();
  return c;
}

export function resolveComplaintWithPhoto(
  id: string,
  input: {
    afterImageUrl: string;
    note: string;
    verification?: BeforeAfterVerification;
    aiUnavailableReason?: string;
  },
  actor: { id: string; name: string; role: UserRole }
): Complaint | null {
  const db = loadDb();
  const c = db.complaints.find((item) => item.id === id);
  if (!c) return null;

  const nowIso = new Date().toISOString();
  c.status = 'Resolved';
  if (actor.role === 'authority') {
    c.assignedAuthorityId = actor.id;
  }
  c.afterImageUrl = input.afterImageUrl;
  c.beforeAfterVerification = input.verification ?? null;
  c.resolvedAt = nowIso;
  c.isOverdue = false;
  c.updatedAt = nowIso;

  const flagged = !input.verification || input.verification.flaggedForHumanReview;
  const reviewTag = input.verification
    ? input.verification.flaggedForHumanReview
      ? 'Flagged for human inspection.'
      : `Before-and-After AI confidence estimate: ${Math.round(input.verification.resolutionConfidence * 100)}%.`
    : 'Automated AI visual comparison was unavailable; routed for direct human & citizen visual review.';

  c.updates.push({
    id: `upd_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    status: 'Resolved',
    note: `${input.note.trim()} ${reviewTag} Awaiting citizen confirmation before closure.`,
    authorName: actor.name,
    authorRole: actor.role,
    createdAt: nowIso,
  });

  db.notifications.unshift({
    id: `notif_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    title: flagged
      ? `Repair Awaiting Human Review: ${c.id}`
      : `Complaint Resolved — Please Verify: ${c.id}`,
    message: `${c.title} marked Resolved with completion photo. ${reviewTag}`,
    severity: flagged ? 'warning' : 'success',
    read: false,
    targetRole: 'all',
    targetUserId: c.reporterId,
    readByUserIds: [],
    createdAt: nowIso,
  });

  recordAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'COMPLAINT_RESOLVED_WITH_PHOTO',
    targetId: c.id,
    details: input.verification
      ? `Resolution photo uploaded. AI estimate ${input.verification.resolutionConfidence}. Flagged: ${input.verification.flaggedForHumanReview}.`
      : `Resolution photo uploaded. Automated AI verification unavailable (${input.aiUnavailableReason || 'service busy'}); routed for direct human/citizen review.`,
  });

  persistDb();
  return c;
}

export function citizenVerifyResolution(
  id: string,
  feedback: { rating: number; comment: string; closeImmediately?: boolean },
  actor: { id: string; name: string; role: UserRole }
): Complaint | null {
  const db = loadDb();
  const c = db.complaints.find((item) => item.id === id) as InternalComplaint | undefined;
  if (!c) return null;

  const nowIso = new Date().toISOString();
  const nextStatus: IssueStatus = feedback.closeImmediately ? 'Closed' : 'Citizen Verified';
  c.status = nextStatus;
  c.updatedAt = nowIso;
  c.citizenFeedback = {
    rating: Math.min(5, Math.max(1, Math.round(feedback.rating))),
    comment: feedback.comment.trim(),
    verifiedResolved: true,
    submittedBy: actor.name,
    submittedAt: nowIso,
  };

  let pointsAwarded = 0;
  if (!c.rewardedVerify && actor.role === 'citizen') {
    c.rewardedVerify = true;
    pointsAwarded = 20;
    awardCitizenPoints(actor.id, pointsAwarded, {
      incrementVerified: true,
      incrementRepairVerified: true,
    });
  }

  c.updates.push({
    id: `upd_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    status: nextStatus,
    note: `Citizen verified resolution (${c.citizenFeedback.rating}/5 stars): ${c.citizenFeedback.comment || 'Confirmed resolved.'}`,
    authorName: actor.name,
    authorRole: actor.role,
    createdAt: nowIso,
  });

  db.notifications.unshift({
    id: `notif_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    title: `Resolution Verified by Citizen: ${c.id}`,
    message: `${actor.name} confirmed repair (${c.citizenFeedback.rating}/5 stars)${pointsAwarded > 0 ? ` and earned +${pointsAwarded} Civic Hero points` : ''}.`,
    severity: 'success',
    read: false,
    targetRole: 'authority',
    targetDepartment: c.department,
    targetUserId: c.reporterId,
    readByUserIds: [],
    createdAt: nowIso,
  });

  recordAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'CITIZEN_VERIFIED',
    targetId: c.id,
    details: `Verified resolved with ${c.citizenFeedback.rating}/5 rating.`,
  });

  persistDb();
  return c;
}

export function reopenComplaint(
  id: string,
  reason: string,
  actor: { id: string; name: string; role: UserRole }
): Complaint | null {
  const db = loadDb();
  const c = db.complaints.find((item) => item.id === id);
  if (!c) return null;

  const nowIso = new Date().toISOString();
  c.status = 'Reopened';
  c.reopenReason = reason.trim();
  c.resolvedAt = null;
  c.updatedAt = nowIso;
  // Reset SLA window for reopened issue
  const slaHours = db.settings.slaHoursBySeverity[c.severity] || 24;
  c.deadlineAt = new Date(Date.now() + slaHours * 3600 * 1000).toISOString();
  c.isOverdue = false;
  c.overdueNotified = false;

  c.updates.push({
    id: `upd_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    status: 'Reopened',
    note: `Reopened by ${actor.name}: ${reason.trim()}`,
    authorName: actor.name,
    authorRole: actor.role,
    createdAt: nowIso,
  });

  db.notifications.unshift({
    id: `notif_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    title: `Complaint Reopened: ${c.id}`,
    message: `${actor.name} reopened ${c.id}: ${reason.trim()}`,
    severity: 'critical',
    read: false,
    targetRole: 'authority',
    targetDepartment: c.department,
    targetUserId: c.reporterId,
    readByUserIds: [],
    createdAt: nowIso,
  });

  recordAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'COMPLAINT_REOPENED',
    targetId: c.id,
    details: reason.trim(),
  });

  persistDb();
  return c;
}

export function addCitizenComment(
  id: string,
  note: string,
  actor: { id: string; name: string; role: UserRole }
): Complaint | null {
  const db = loadDb();
  const c = db.complaints.find((item) => item.id === id);
  if (!c) return null;
  const nowIso = new Date().toISOString();
  c.updatedAt = nowIso;
  c.updates.push({
    id: `upd_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    status: c.status,
    note: note.trim(),
    authorName: actor.name,
    authorRole: actor.role,
    createdAt: nowIso,
  });
  db.notifications.unshift({
    id: `notif_${crypto.randomBytes(6).toString('hex')}`,
    complaintId: c.id,
    title: `New Note on Ticket ${c.id}`,
    message: `${actor.name} (${actor.role}): ${note.trim().slice(0, 140)}`,
    severity: 'info',
    read: false,
    targetRole: actor.role === 'citizen' ? 'authority' : 'citizen',
    targetDepartment: c.department,
    targetUserId: actor.id === c.reporterId ? null : c.reporterId,
    readByUserIds: [actor.id],
    createdAt: nowIso,
  });
  recordAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'COMPLAINT_COMMENT_ADDED',
    targetId: c.id,
    details: note.trim().slice(0, 200),
  });
  persistDb();
  return c;
}

export function supportExistingComplaint(
  id: string,
  actorId: string | null,
  preventDuplicateBonus = false
): { complaint: Complaint; alreadySupported: boolean; pointsAwarded: number } | null {
  const db = loadDb();
  const c = db.complaints.find((item) => item.id === id) as InternalComplaint | undefined;
  if (!c) return null;

  if (actorId && c.supportedByUserIds.includes(actorId)) {
    return { complaint: c, alreadySupported: true, pointsAwarded: 0 };
  }

  c.upvotes += 1;
  let pointsAwarded = 0;
  if (actorId) {
    c.supportedByUserIds.push(actorId);
    const bonusUsers = c.duplicateBonusUserIds || (c.duplicateBonusUserIds = []);
    if (preventDuplicateBonus && !bonusUsers.includes(actorId)) {
      bonusUsers.push(actorId);
      pointsAwarded = 15;
      awardCitizenPoints(actorId, pointsAwarded, {
        incrementVerified: true,
        incrementDuplicatePrevent: true,
      });
    } else if (!preventDuplicateBonus) {
      pointsAwarded = 5;
      awardCitizenPoints(actorId, pointsAwarded);
    }
  }
  persistDb();
  return { complaint: c, alreadySupported: false, pointsAwarded };
}

export function deleteComplaint(id: string, actor: { id: string; name: string; role: UserRole }): boolean {
  const db = loadDb();
  const idx = db.complaints.findIndex((c) => c.id === id);
  if (idx === -1) return false;
  db.complaints.splice(idx, 1);
  recordAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'COMPLAINT_DELETED',
    targetId: id,
    details: 'Complaint removed by administrator.',
  });
  persistDb();
  return true;
}

function isNotificationVisibleToViewer(
  n: NotificationItem,
  viewer: { id: string; role: UserRole; department?: string }
): boolean {
  if (viewer.role === 'admin') return true;
  if (n.targetUserId && n.targetUserId === viewer.id) return true;
  if (viewer.role === 'authority') {
    if (n.targetRole === 'all') return true;
    if (n.targetRole === 'authority') {
      return !n.targetDepartment || n.targetDepartment === viewer.department;
    }
    return false;
  }
  // Citizen: sees notifications addressed to them or public broadcast notifications with no specific targetUserId
  if (n.targetRole === 'all' && !n.targetUserId) return true;
  if (n.targetRole === 'citizen' && !n.targetUserId) return true;
  return false;
}

export function listNotificationsForViewer(
  viewer?: { id: string; role: UserRole; department?: string } | null
): NotificationItem[] {
  const all = [...loadDb().notifications].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  if (!viewer) {
    // Public viewers only see non-personal system alerts without user-targeted PII
    return all
      .filter((n) => n.targetRole === 'all' && !n.targetUserId)
      .map((n) => ({ ...n, readByUserIds: undefined }));
  }
  return all
    .filter((n) => isNotificationVisibleToViewer(n, viewer))
    .map((n) => {
      const readBy = Array.isArray(n.readByUserIds) ? n.readByUserIds : [];
      const isRead =
        readBy.includes(viewer.id) || (n.read && readBy.length === 0 && n.targetUserId === viewer.id);
      return {
        ...n,
        read: isRead,
        readByUserIds: undefined,
      };
    });
}

export function markNotificationReadForViewer(
  id: string,
  viewer: { id: string; role: UserRole; department?: string }
): NotificationItem | null {
  const db = loadDb();
  const n = db.notifications.find((item) => item.id === id);
  if (!n || !isNotificationVisibleToViewer(n, viewer)) return null;
  if (!Array.isArray(n.readByUserIds)) n.readByUserIds = [];
  if (!n.readByUserIds.includes(viewer.id)) {
    n.readByUserIds.push(viewer.id);
  }
  persistDb();
  return { ...n, read: true, readByUserIds: undefined };
}

export function markAllNotificationsReadForViewer(viewer: {
  id: string;
  role: UserRole;
  department?: string;
}): void {
  const db = loadDb();
  for (const n of db.notifications) {
    if (!isNotificationVisibleToViewer(n, viewer)) continue;
    if (!Array.isArray(n.readByUserIds)) n.readByUserIds = [];
    if (!n.readByUserIds.includes(viewer.id)) {
      n.readByUserIds.push(viewer.id);
    }
  }
  persistDb();
}

export function sanitizeComplaintForViewer(
  complaint: Complaint,
  viewer?: { id: string; role: UserRole; department?: string } | null
): Complaint {
  const ic = complaint as InternalComplaint;
  const supportedByMe = Boolean(viewer && ic.supportedByUserIds?.includes(viewer.id));
  const isOwner = Boolean(viewer && ic.reporterId && ic.reporterId === viewer.id);
  const isStaff = viewer?.role === 'admin' || viewer?.role === 'authority';
  return {
    id: ic.id,
    title: ic.title,
    description: ic.description,
    citizenNotes: isOwner || isStaff || !ic.reporterId || ic.reporterId.startsWith('hero-') ? ic.citizenNotes : undefined,
    category: ic.category,
    severity: ic.severity,
    status: ic.status,
    department: ic.department,
    assignedAuthorityId: ic.assignedAuthorityId,
    assignedCrew: ic.assignedCrew,
    assignmentAccepted: ic.assignmentAccepted,
    rejectionReason: ic.rejectionReason,
    reopenReason: ic.reopenReason,
    location: ic.location,
    imageUrl: ic.imageUrl,
    afterImageUrl: ic.afterImageUrl,
    aiAnalysis: ic.aiAnalysis,
    beforeAfterVerification: ic.beforeAfterVerification,
    citizenFeedback: ic.citizenFeedback,
    reporterName: ic.reporterName,
    reporterId: isOwner || isStaff || !ic.reporterId || ic.reporterId.startsWith('hero-') ? ic.reporterId : null,
    upvotes: ic.upvotes,
    supportedByUserIds: [],
    supportedByMe,
    deadlineAt: ic.deadlineAt,
    isOverdue: ic.isOverdue,
    overdueNotified: ic.overdueNotified,
    createdAt: ic.createdAt,
    updatedAt: ic.updatedAt,
    resolvedAt: ic.resolvedAt,
    updates: ic.updates,
  };
}

function filterComplaintsByDateRange(
  items: Complaint[],
  dateRange?: { days?: number; from?: string; to?: string }
): Complaint[] {
  if (!dateRange) return items;
  let filtered = items;
  if (dateRange.days && Number.isFinite(dateRange.days) && dateRange.days > 0) {
    const cutoff = Date.now() - dateRange.days * 86400 * 1000;
    filtered = filtered.filter((c) => new Date(c.createdAt).getTime() >= cutoff);
  }
  if (dateRange.from) {
    const fromMs = new Date(dateRange.from).getTime();
    if (Number.isFinite(fromMs)) {
      filtered = filtered.filter((c) => new Date(c.createdAt).getTime() >= fromMs);
    }
  }
  if (dateRange.to) {
    const toDate = new Date(dateRange.to);
    if (!Number.isNaN(toDate.getTime())) {
      // Include the entire 'to' calendar day if YYYY-MM-DD
      const endMs = /^\d{4}-\d{2}-\d{2}$/.test(dateRange.to)
        ? toDate.getTime() + 86400 * 1000 - 1
        : toDate.getTime();
      filtered = filtered.filter((c) => new Date(c.createdAt).getTime() <= endMs);
    }
  }
  return filtered;
}

export function computeHotspots(
  categoryFilter?: string,
  dateRange?: { days?: number; from?: string; to?: string }
): HotspotZone[] {
  const db = loadDb();
  const dateFiltered = filterComplaintsByDateRange(db.complaints, dateRange);
  const complaints = dateFiltered.filter((c) => {
    if (c.status === 'Rejected') return false;
    if (categoryFilter && categoryFilter !== 'All' && c.category !== categoryFilter) return false;
    return Number.isFinite(c.location?.lat) && Number.isFinite(c.location?.lng);
  });

  // Group nearby complaints geographically within 1,500m of cluster centroid
  const CLUSTER_RADIUS_METERS = 1500;
  const clusters: Array<{ centerLat: number; centerLng: number; items: Complaint[] }> = [];

  for (const c of complaints) {
    let bestCluster: (typeof clusters)[number] | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const cluster of clusters) {
      const dist = haversineMeters(c.location.lat, c.location.lng, cluster.centerLat, cluster.centerLng);
      if (dist <= CLUSTER_RADIUS_METERS && dist < bestDistance) {
        bestDistance = dist;
        bestCluster = cluster;
      }
    }
    if (bestCluster) {
      bestCluster.items.push(c);
      bestCluster.centerLat =
        bestCluster.items.reduce((s, item) => s + item.location.lat, 0) / bestCluster.items.length;
      bestCluster.centerLng =
        bestCluster.items.reduce((s, item) => s + item.location.lng, 0) / bestCluster.items.length;
    } else {
      clusters.push({
        centerLat: c.location.lat,
        centerLng: c.location.lng,
        items: [c],
      });
    }
  }

  const sevenDaysAgoMs = Date.now() - 7 * 86400 * 1000;

  const zones: HotspotZone[] = clusters.map((cluster, idx) => {
    const { items, centerLat, centerLng } = cluster;
    const openItems = items.filter((c) => !isTerminalStatus(c.status));
    const resolvedCount = items.filter((c) => isTerminalStatus(c.status) && c.status !== 'Rejected').length;
    const recent7dCount = items.filter((c) => new Date(c.createdAt).getTime() >= sevenDaysAgoMs).length;
    const criticalItems = openItems.filter((c) => c.severity === 'Critical');

    const districtCounts: Record<string, number> = {};
    const catCounts: Record<string, number> = {};
    for (const c of items) {
      const d = c.location.district || 'Unassigned Zone';
      districtCounts[d] = (districtCounts[d] || 0) + 1;
      catCounts[c.category] = (catCounts[c.category] || 0) + 1;
    }

    const dominantDistrict =
      Object.entries(districtCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Civic Zone';
    const recurringCategories = Object.entries(catCounts)
      .map(([category, count]) => ({ category: category as IssueCategory, count }))
      .sort((a, b) => b.count - a.count);

    const riskScore = Math.min(
      100,
      items.length * 14 + openItems.length * 12 + criticalItems.length * 22
    );

    return {
      id: `hs-${idx + 1}`,
      label: dominantDistrict.split('(')[0].trim(),
      district: dominantDistrict,
      centerLat: Math.round(centerLat * 100000) / 100000,
      centerLng: Math.round(centerLng * 100000) / 100000,
      complaintCount: items.length,
      openCount: openItems.length,
      resolvedCount,
      recent7dCount,
      criticalCount: criticalItems.length,
      recurringCategories,
      riskScore,
      complaintIds: items.map((c) => c.id),
    };
  });

  return zones.sort((a, b) => b.riskScore - a.riskScore || b.complaintCount - a.complaintCount);
}

export function computeLeaderboard(): LeaderboardEntry[] {
  const db = loadDb();
  const citizens = db.users
    .filter((u) => u.role === 'citizen' && u.active)
    .sort((a, b) => b.points - a.points);

  return citizens.map((u, idx) => ({
    userId: u.id,
    name: u.name,
    ward: u.ward || 'Bengaluru Civic Zone',
    points: u.points,
    monthlyPoints: u.monthlyPoints,
    verifiedContributions: u.verifiedContributions,
    badges: u.badges,
    rank: idx + 1,
  }));
}

export function computeAnalytics(dateRange?: {
  days?: number;
  from?: string;
  to?: string;
}): AnalyticsSummary {
  const db = loadDb();
  const complaints = filterComplaintsByDateRange(db.complaints, dateRange);
  const total = complaints.length;
  const pending = complaints.filter(
    (c) => c.status === 'Submitted' || c.status === 'AI Analyzed' || c.status === 'Verified' || c.status === 'Reopened'
  ).length;
  const assigned = complaints.filter((c) => c.status === 'Assigned').length;
  const open = complaints.filter((c) => !isTerminalStatus(c.status)).length;
  const inProgress = complaints.filter((c) => c.status === 'In Progress').length;
  const resolved = complaints.filter((c) => c.status === 'Resolved').length;
  const verifiedOrClosed = complaints.filter(
    (c) => c.status === 'Citizen Verified' || c.status === 'Closed'
  ).length;
  const criticalOpen = complaints.filter(
    (c) => c.severity === 'Critical' && !isTerminalStatus(c.status)
  ).length;
  const overdueCount = complaints.filter((c) => c.isOverdue).length;
  const aiAnalyzedCount = complaints.filter((c) => Boolean(c.aiAnalysis)).length;
  const beforeAfterVerifiedCount = complaints.filter((c) => Boolean(c.beforeAfterVerification)).length;

  const resolvedDurations = complaints
    .filter((c) => c.resolvedAt)
    .map((c) =>
      Math.max(
        0.5,
        (new Date(c.resolvedAt as string).getTime() - new Date(c.createdAt).getTime()) / (3600 * 1000)
      )
    );

  const avgResolutionHours =
    resolvedDurations.length > 0
      ? Math.round(
          (resolvedDurations.reduce((acc, h) => acc + h, 0) / resolvedDurations.length) * 10
        ) / 10
      : 0;

  const byCategory = ISSUE_CATEGORIES.map((category) => {
    const items = complaints.filter((c) => c.category === category);
    return {
      category,
      total: items.length,
      resolved: items.filter((c) => isTerminalStatus(c.status) && c.status !== 'Rejected').length,
      open: items.filter((c) => !isTerminalStatus(c.status)).length,
    };
  });

  const bySeverity = ISSUE_SEVERITIES.map((severity) => ({
    severity,
    count: complaints.filter((c) => c.severity === severity).length,
  }));

  const byStatus = ISSUE_STATUSES.map((status) => ({
    status,
    count: complaints.filter((c) => c.status === status).length,
  })).filter((s) => s.count > 0);

  const areaMap: Record<string, { total: number; resolved: number; open: number; overdue: number }> = {};
  for (const c of complaints) {
    const area = c.location?.district || 'Unassigned Zone';
    if (!areaMap[area]) {
      areaMap[area] = { total: 0, resolved: 0, open: 0, overdue: 0 };
    }
    areaMap[area].total += 1;
    if (c.isOverdue) areaMap[area].overdue += 1;
    if (isTerminalStatus(c.status) && c.status !== 'Rejected') {
      areaMap[area].resolved += 1;
    } else if (c.status !== 'Rejected') {
      areaMap[area].open += 1;
    }
  }
  const byArea = Object.entries(areaMap)
    .map(([area, a]) => ({ area, ...a }))
    .sort((a, b) => b.total - a.total);

  const deptMap: Record<
    string,
    { total: number; resolved: number; open: number; overdue: number; hoursSum: number; resolvedCount: number }
  > = {};

  for (const c of complaints) {
    if (!deptMap[c.department]) {
      deptMap[c.department] = {
        total: 0,
        resolved: 0,
        open: 0,
        overdue: 0,
        hoursSum: 0,
        resolvedCount: 0,
      };
    }
    const entry = deptMap[c.department];
    entry.total += 1;
    if (c.isOverdue) entry.overdue += 1;
    if (isTerminalStatus(c.status) && c.status !== 'Rejected') {
      entry.resolved += 1;
      if (c.resolvedAt) {
        const hrs = Math.max(
          0.5,
          (new Date(c.resolvedAt).getTime() - new Date(c.createdAt).getTime()) / (3600 * 1000)
        );
        entry.hoursSum += hrs;
        entry.resolvedCount += 1;
      }
    } else if (c.status !== 'Rejected') {
      entry.open += 1;
    }
  }

  const byDepartment = Object.entries(deptMap)
    .map(([department, d]) => ({
      department,
      total: d.total,
      resolved: d.resolved,
      open: d.open,
      overdue: d.overdue,
      avgHours: d.resolvedCount > 0 ? Math.round((d.hoursSum / d.resolvedCount) * 10) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // Build 6-month trend strictly from actual database complaint timestamps (zero hardcoded counts)
  const monthFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit' });
  const now = new Date();
  const buckets: Array<{ key: string; month: string; reported: number; resolved: number }> = [];
  for (let offset = 5; offset >= 0; offset--) {
    const dt = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
    buckets.push({ key, month: monthFormatter.format(dt), reported: 0, resolved: 0 });
  }
  const bucketByKey = new Map(buckets.map((b) => [b.key, b]));

  for (const c of complaints) {
    const created = new Date(c.createdAt);
    if (!Number.isNaN(created.getTime())) {
      const k = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`;
      const bucket = bucketByKey.get(k);
      if (bucket) bucket.reported += 1;
    }
    if (c.resolvedAt) {
      const resDt = new Date(c.resolvedAt);
      if (!Number.isNaN(resDt.getTime())) {
        const k = `${resDt.getFullYear()}-${String(resDt.getMonth() + 1).padStart(2, '0')}`;
        const bucket = bucketByKey.get(k);
        if (bucket) bucket.resolved += 1;
      }
    }
  }

  const monthlyTrend = buckets.map(({ month, reported, resolved: resCount }) => ({
    month,
    reported,
    resolved: resCount,
  }));

  return {
    total,
    pending,
    assigned,
    open,
    inProgress,
    resolved,
    verifiedOrClosed,
    criticalOpen,
    overdueCount,
    avgResolutionHours,
    aiAnalyzedCount,
    beforeAfterVerifiedCount,
    byCategory,
    bySeverity,
    byStatus,
    byArea,
    byDepartment,
    monthlyTrend,
  };
}
