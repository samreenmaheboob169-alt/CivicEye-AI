import type { AppLanguage, IssueStatus } from './types';

export interface TranslationStrings {
  brand: string;
  navOverview: string;
  navReport: string;
  navMap: string;
  navHotspots: string;
  navComplaints: string;
  navRewards: string;
  navAnalytics: string;
  navAuthority: string;
  navAdmin: string;
  navNotifications: string;
  navProfile: string;
  reportCta: string;
  signIn: string;
  signOut: string;
  overviewTitle: string;
  overviewSubtitle: string;
  reportTitle: string;
  reportSubtitle: string;
  mapTitle: string;
  mapSubtitle: string;
  hotspotsTitle: string;
  hotspotsSubtitle: string;
  complaintsTitle: string;
  complaintsSubtitle: string;
  rewardsTitle: string;
  rewardsSubtitle: string;
  analyticsTitle: string;
  analyticsSubtitle: string;
  authorityTitle: string;
  authoritySubtitle: string;
  adminTitle: string;
  adminSubtitle: string;
  notificationsTitle: string;
  notificationsSubtitle: string;
  profileTitle: string;
  profileSubtitle: string;
  speakStatus: string;
  stopSpeaking: string;
  voiceRecordStart: string;
  voiceRecordStop: string;
  modelEstimateNote: string;
}

const EN: TranslationStrings = {
  brand: 'CivicEye AI',
  navOverview: 'Overview',
  navReport: 'Report Issue',
  navMap: 'Live Issue Map',
  navHotspots: 'AI Hotspots',
  navComplaints: 'Complaints',
  navRewards: 'Civic Hero',
  navAnalytics: 'Analytics',
  navAuthority: 'Authority Desk',
  navAdmin: 'Admin Console',
  navNotifications: 'Notifications',
  navProfile: 'My Profile',
  reportCta: 'Report Issue',
  signIn: 'Sign In',
  signOut: 'Sign Out',
  overviewTitle: 'Smart City Command Overview',
  overviewSubtitle: 'Live infrastructure intake, SLA deadlines, and municipal dispatch queue.',
  reportTitle: 'Report Public Infrastructure Issue',
  reportSubtitle: 'Upload a field photo or speak in English / Kannada for Gemini Vision triage and duplicate detection.',
  mapTitle: 'Live Civic Issue Map',
  mapSubtitle: 'Interactive severity-coded map with date, category, department, and nearby complaint discovery.',
  hotspotsTitle: 'AI Civic Hotspot Detection',
  hotspotsSubtitle: 'Spatial density heatmap, recurring failure clusters, and Gemini preventive maintenance insights.',
  complaintsTitle: 'Smart Complaint Registry',
  complaintsSubtitle: 'Track every complaint from Submitted and AI Analyzed through Before-and-After Verification and Closure.',
  rewardsTitle: 'Civic Hero Rewards & Leaderboard',
  rewardsSubtitle: 'Earn verified contribution points and badges for reporting issues, preventing duplicates, and confirming repairs.',
  analyticsTitle: 'Civic Performance & Department Analytics',
  analyticsSubtitle: 'Resolution velocity, category demand, SLA compliance, and municipal department performance.',
  authorityTitle: 'Municipal Authority Workbench',
  authoritySubtitle: 'Accept or reject assignments, monitor overdue deadlines, and submit After-Repair photos for AI verification.',
  adminTitle: 'Central Administrator Console',
  adminSubtitle: 'Manage citizen & authority accounts, override department routing, configure SLAs, and inspect audit logs.',
  notificationsTitle: 'Notifications & Escalation Alerts',
  notificationsSubtitle: 'Real-time updates for submissions, assignments, overdue escalations, repairs, and reopenings.',
  profileTitle: 'Citizen Profile & My Complaints',
  profileSubtitle: 'Your verified contribution score, earned Civic Hero badges, and personal complaint history.',
  speakStatus: 'Listen',
  stopSpeaking: 'Stop Audio',
  voiceRecordStart: 'Speak Issue (Voice)',
  voiceRecordStop: 'Stop Recording',
  modelEstimateNote: 'AI model estimate — not guaranteed accuracy; human verification required.',
};

const KN: TranslationStrings = {
  brand: 'ಸಿವಿಕ್‌ಐ AI',
  navOverview: 'ಅವಲೋಕನ',
  navReport: 'ದೂರು ಸಲ್ಲಿಸಿ',
  navMap: 'ಲೈವ್ ನಕ್ಷೆ',
  navHotspots: 'AI ಹಾಟ್‌ಸ್ಪಾಟ್‌ಗಳು',
  navComplaints: 'ದೂರುಗಳ ಪಟ್ಟಿ',
  navRewards: 'ಸಿವಿಕ್ ಹೀರೋ',
  navAnalytics: 'ವಿಶ್ಲೇಷಣೆ',
  navAuthority: 'ಅಧಿಕಾರಿ ಕೇಂದ್ರ',
  navAdmin: 'ಆಡಳಿತ ಕನ್ಸೋಲ್',
  navNotifications: 'ಸೂಚನೆಗಳು',
  navProfile: 'ನನ್ನ ಪ್ರೊಫೈಲ್',
  reportCta: 'ದೂರು ಸಲ್ಲಿಸಿ',
  signIn: 'ಲಾಗಿನ್ ಆಗಿ',
  signOut: 'ಲಾಗ್ ಔಟ್',
  overviewTitle: 'ಸ್ಮಾರ್ಟ್ ಸಿಟಿ ನಿಯಂತ್ರಣ ಅವಲೋಕನ',
  overviewSubtitle: 'ನೇರ ಮೂಲಸೌಕರ್ಯ ದೂರುಗಳು, ಗಡುವುಗಳು ಮತ್ತು ನಗರಪಾಲಿಕೆ ಕಾರ್ಯಪಡೆ ಮೇಲ್ವಿಚಾರಣೆ.',
  reportTitle: 'ಸಾರ್ವಜನಿಕ ಸಮಸ್ಯೆ ದೂರು ಸಲ್ಲಿಸಿ',
  reportSubtitle: 'ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ ಅಥವಾ ಕನ್ನಡ / ಇಂಗ್ಲಿಷ್‌ನಲ್ಲಿ ಮಾತನಾಡಿ Gemini AI ವಿಶ್ಲೇಷಣೆ ಪಡೆಯಿರಿ.',
  mapTitle: 'ಲೈವ್ ಸಾರ್ವಜನಿಕ ಸಮಸ್ಯೆಗಳ ನಕ್ಷೆ',
  mapSubtitle: 'ತೀವ್ರತೆ, ವರ್ಗ, ದಿನಾಂಕ, ಇಲಾಖೆ ಮತ್ತು ಹತ್ತಿರದ ದೂರುಗಳ ನಕ್ಷೆ ನೋಟ.',
  hotspotsTitle: 'AI ಸಿವಿಕ್ ಹಾಟ್‌ಸ್ಪಾಟ್ ಪತ್ತೆ',
  hotspotsSubtitle: 'ಮರುಕಳಿಸುವ ಸಮಸ್ಯೆಗಳ ಸಾಂದ್ರತೆಯ ನಕ್ಷೆ ಮತ್ತು AI ನಿರ್ವಹಣಾ ಶಿಫಾರಸುಗಳು.',
  complaintsTitle: 'ಸ್ಮಾರ್ಟ್ ದೂರುಗಳ ದಾಖಲಾತಿ',
  complaintsSubtitle: 'ದೂರು ಸಲ್ಲಿಕೆಯಿಂದ AI ವಿಶ್ಲೇಷಣೆ, ದುರಸ್ತಿ ಪರಿಶೀಲನೆ ಮತ್ತು ಮುಕ್ತಾಯದವರೆಗೆ ಟ್ರ್ಯಾಕ್ ಮಾಡಿ.',
  rewardsTitle: 'ಸಿವಿಕ್ ಹೀರೋ ಪುರಸ್ಕಾರಗಳು',
  rewardsSubtitle: 'ಮಾನ್ಯ ದೂರುಗಳು, ಫೋಟೋ ಪುರಾವೆ ಮತ್ತು ದುರಸ್ತಿ ದೃಢೀಕರಣಕ್ಕಾಗಿ ಅಂಕಗಳು ಮತ್ತು ಬ್ಯಾಡ್ಜ್‌ಗಳನ್ನು ಗಳಿಸಿ.',
  analyticsTitle: 'ನಗರ ಕಾರ್ಯಕ್ಷಮತೆ ಮತ್ತು ಇಲಾಖೆ ವಿಶ್ಲೇಷಣೆ',
  analyticsSubtitle: 'ಪರಿಹಾರ ದರ, ವಿಭಾಗವಾರು ದೂರುಗಳು ಮತ್ತು ಇಲಾಖೆಗಳ ಕಾರ್ಯಕ್ಷಮತೆ.',
  authorityTitle: 'ನಗರಪಾಲಿಕೆ ಅಧಿಕಾರಿ ಕಾರ್ಯಕ್ಷೇತ್ರ',
  authoritySubtitle: 'ನಿಯೋಜನೆಗಳನ್ನು ಸ್ವೀಕರಿಸಿ/ತಿರಸ್ಕರಿಸಿ, ಗಡುವು ಗಮನಿಸಿ ಮತ್ತು ದುರಸ್ತಿ ನಂತರದ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
  adminTitle: 'ಕೇಂದ್ರ ಆಡಳಿತಾಧಿಕಾರಿ ಕನ್ಸೋಲ್',
  adminSubtitle: 'ಬಳಕೆದಾರರ ಖಾತೆಗಳು, ಇಲಾಖೆ ನಿಯೋಜನೆ, ಗಡುವು ನಿಯಮಗಳು ಮತ್ತು ಆಡಿಟ್ ಲಾಗ್‌ಗಳನ್ನು ನಿರ್ವಹಿಸಿ.',
  notificationsTitle: 'ಸೂಚನೆಗಳು ಮತ್ತು ಎಚ್ಚರಿಕೆಗಳು',
  notificationsSubtitle: 'ದೂರು ಸಲ್ಲಿಕೆ, ನಿಯೋಜನೆ, ವಿಳಂಬ ಎಚ್ಚರಿಕೆ ಮತ್ತು ಪರಿಹಾರದ ನೇರ ಮಾಹಿತಿ.',
  profileTitle: 'ನಾಗರಿಕ ಪ್ರೊಫೈಲ್ ಮತ್ತು ನನ್ನ ದೂರುಗಳು',
  profileSubtitle: 'ನಿಮ್ಮ ಸಿವಿಕ್ ಹೀರೋ ಅಂಕಗಳು, ಬ್ಯಾಡ್ಜ್‌ಗಳು ಮತ್ತು ವೈಯಕ್ತಿಕ ದೂರುಗಳ ಇತಿಹಾಸ.',
  speakStatus: 'ಆಲಿಸಿ',
  stopSpeaking: 'ನಿಲ್ಲಿಸಿ',
  voiceRecordStart: 'ಧ್ವನಿ ಮೂಲಕ ವಿವರಿಸಿ',
  voiceRecordStop: 'ರೆಕಾರ್ಡಿಂಗ್ ನಿಲ್ಲಿಸಿ',
  modelEstimateNote: 'AI ಮಾದರಿ ಅಂದಾಜು — ಸಂಪೂರ್ಣ ನಿಖರತೆಯ ಖಾತರಿಯಲ್ಲ; ಮಾನವ ಪರಿಶೀಲನೆ ಅಗತ್ಯ.',
};

export const STATUS_KN: Record<IssueStatus, string> = {
  Submitted: 'ಸಲ್ಲಿಸಲಾಗಿದೆ',
  'AI Analyzed': 'AI ವಿಶ್ಲೇಷಿಸಲಾಗಿದೆ',
  Verified: 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ',
  Assigned: 'ನಿಯೋಜಿಸಲಾಗಿದೆ',
  'In Progress': 'ಪ್ರಗತಿಯಲ್ಲಿದೆ',
  Resolved: 'ಪರಿಹರಿಸಲಾಗಿದೆ',
  'Citizen Verified': 'ನಾಗರಿಕ ದೃಢೀಕರಿಸಲಾಗಿದೆ',
  Closed: 'ಮುಕ್ತಾಯವಾಗಿದೆ',
  Rejected: 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ',
  Reopened: 'ಮತ್ತೆ ತೆರೆಯಲಾಗಿದೆ',
};

export function getTranslations(lang: AppLanguage): TranslationStrings {
  return lang === 'kn' ? KN : EN;
}

export function localizeStatus(status: IssueStatus, lang: AppLanguage): string {
  return lang === 'kn' ? STATUS_KN[status] || status : status;
}
