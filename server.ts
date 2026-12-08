import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  createSessionToken,
  generateOneTimeToken,
  hashOneTimeToken,
  hashPassword,
  timingSafeStringCompare,
  validatePasswordStrength,
  verifyPassword,
  verifySessionToken,
} from './server/auth.ts';
import type { SessionClaims } from './server/auth.ts';
import {
  analyzeCivicIssueImage,
  generateDispatchBrief,
  generateHotspotTrends,
  synthesizeAnnouncement,
  transcribeVoiceComplaint,
  verifyBeforeAfterRepair,
} from './server/gemini.ts';
import {
  buildComplaintEventEmailContent,
  buildPasswordResetEmailContent,
  buildVerificationEmailContent,
  getEmailConfigStatus,
  resolvePublicAppUrl,
  sendEmail,
} from './server/mailer.ts';
import {
  addCitizenComment,
  adminUpdateUser,
  assignOrUpdateComplaint,
  citizenVerifyResolution,
  computeAnalytics,
  computeHotspots,
  computeLeaderboard,
  createComplaint,
  createUser,
  deleteComplaint,
  findDuplicateCandidates,
  findUserByEmail,
  findUserById,
  getAdminAuthStatus,
  getComplaintById,
  getSystemSettings,
  listAllUsers,
  listAuditLogs,
  listComplaints,
  listNotificationsForViewer,
  listPotentialDuplicatePairs,
  markAllNotificationsReadForViewer,
  markNotificationReadForViewer,
  mergeDuplicateComplaints,
  recordAuditLog,
  reopenComplaint,
  resetUserPasswordByTokenHash,
  resolveComplaintWithPhoto,
  sanitizeComplaintForViewer,
  setAdminPasscodeHash,
  setUserResetToken,
  setUserVerificationToken,
  supportExistingComplaint,
  toPublicUser,
  updateSystemSettings,
  updateUserPassword,
  verifyUserByTokenHash,
} from './server/store.ts';
import type {
  AppLanguage,
  IssueCategory,
  IssueSeverity,
  IssueStatus,
  UserRole,
} from './src/types.ts';
import {
  CITY_DISTRICTS,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
  MUNICIPAL_DEPARTMENTS,
} from './src/types.ts';

interface AuthenticatedRequest extends Request {
  session?: SessionClaims;
}

const DATA_ROOT = process.env.CIVICEYE_DATA_DIR
  ? path.resolve(process.env.CIVICEYE_DATA_DIR)
  : process.env.VERCEL
    ? path.join(os.tmpdir(), 'civiceye-data')
    : path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_ROOT, 'uploads');
const PUBLIC_ASSETS_IMAGES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/mp3',
  'audio/mpeg',
  'audio/ogg',
  'audio/mp4',
  'audio/aac',
  'audio/x-m4a',
]);

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const SESSION_COOKIE_NAME = 'civiceye_session';
const SESSION_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 7;

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function parseCookie(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string' && xfProto.split(',')[0].trim() === 'https') return true;
  return false;
}

function getRequestOrigin(req: Request): string | undefined {
  if (typeof req.headers.origin === 'string' && /^https?:\/\//i.test(req.headers.origin)) {
    return req.headers.origin;
  }
  const xfHost = req.headers['x-forwarded-host'];
  const rawHost =
    (typeof xfHost === 'string' ? xfHost.split(',')[0].trim() : '') || req.get('host');
  if (!rawHost) return undefined;
  const proto = isSecureRequest(req) ? 'https' : req.protocol || 'http';
  return `${proto}://${rawHost}`;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isSecureRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${SESSION_COOKIE_MAX_AGE_SEC}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    ...(secure ? ['Secure'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function createRateLimiter(options: { windowMs: number; max: number; label: string }) {
  const buckets = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
      req.socket.remoteAddress ||
      'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const prev = (buckets.get(clientIp) || []).filter((ts) => ts > cutoff);
    if (prev.length >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((prev[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many ${options.label} requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }
    prev.push(now);
    buckets.set(clientIp, prev);
    if (buckets.size > 5000) {
      for (const [key, list] of buckets.entries()) {
        if (list.every((ts) => ts <= cutoff)) buckets.delete(key);
      }
    }
    next();
  };
}

function matchCityDistrict(addressText: string): string | undefined {
  const lower = addressText.toLowerCase();
  const keywordMap: Array<[string, string]> = [
    ['koramangala', 'Koramangala (Ward 151)'],
    ['indiranagar', 'Indiranagar (Ward 80)'],
    ['jayanagar', 'Jayanagar 4th Block (Ward 168)'],
    ['whitefield', 'Whitefield (Ward 84)'],
    ['hsr layout', 'HSR Layout (Ward 174)'],
    ['hsr ', 'HSR Layout (Ward 174)'],
    ['mg road', 'MG Road & CBD (Ward 111)'],
    ['brigade road', 'MG Road & CBD (Ward 111)'],
    ['shivajinagar', 'MG Road & CBD (Ward 111)'],
    ['malleshwaram', 'Malleshwaram (Ward 45)'],
    ['electronic city', 'Electronic City (Ward 192)'],
    ['hebbal', 'Hebbal (Ward 21)'],
    ['bannerghatta', 'Bannerghatta Road (Ward 195)'],
  ];
  for (const [needle, district] of keywordMap) {
    if (lower.includes(needle)) return district;
  }
  return CITY_DISTRICTS.find((d) => lower.includes(d.split('(')[0].trim().toLowerCase()));
}

function attachSession(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req) || parseCookie(req, SESSION_COOKIE_NAME);
  const claims = verifySessionToken(token);
  if (claims) {
    const user = findUserById(claims.sub);
    if (user && user.active && (claims.tv ?? 0) === (user.tokenVersion ?? 0)) {
      req.session = {
        ...claims,
        role: user.role,
        department: user.department,
      };
    }
  }
  next();
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.session) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.session) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    if (!roles.includes(req.session.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action.' });
      return;
    }
    next();
  };
}

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function matchesImageSignature(buffer: Buffer, mimeType: string): boolean {
  const normalized = mimeType.toLowerCase();
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (normalized === 'image/png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (normalized === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function decodeAndValidateImage(dataUrlOrBase64: string, mimeType: string): { buffer: Buffer; ext: string; normalizedMime: string } {
  const lower = mimeType.toLowerCase();
  const ext = ALLOWED_MIME_EXT[lower];
  if (!ext) {
    throw new Error('Unsupported image format. Please upload a JPEG, PNG, or WebP photograph.');
  }
  const cleanBase64 = dataUrlOrBase64.includes(',')
    ? dataUrlOrBase64.split(',')[1]
    : dataUrlOrBase64;
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Uploaded image must be non-empty and under 5 MB.');
  }
  if (!matchesImageSignature(buffer, lower)) {
    throw new Error('Image file content does not match the declared JPEG, PNG, or WebP format.');
  }
  return {
    buffer,
    ext,
    normalizedMime: lower === 'image/jpg' ? 'image/jpeg' : lower,
  };
}

function saveBase64Upload(dataUrlOrBase64: string, mimeType: string): { url: string; sha256: string } {
  const { buffer, ext } = decodeAndValidateImage(dataUrlOrBase64, mimeType);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const filename = `civic_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  fs.writeFileSync(targetPath, buffer);
  return { url: `/api/uploads/${filename}`, sha256 };
}

function computeBase64Sha256(dataUrlOrBase64: string): string | null {
  try {
    const clean = dataUrlOrBase64.includes(',') ? dataUrlOrBase64.split(',')[1] : dataUrlOrBase64;
    if (!clean) return null;
    const buf = Buffer.from(clean, 'base64');
    if (buf.length === 0) return null;
    return crypto.createHash('sha256').update(buf).digest('hex');
  } catch {
    return null;
  }
}

function readStoredImageBase64(imageUrl: string | null): { base64: string; mimeType: string } | null {
  if (!imageUrl || typeof imageUrl !== 'string') return null;

  if (imageUrl.startsWith('/src/assets/images/')) {
    const filename = path.basename(imageUrl);
    const resolved = path.resolve(PUBLIC_ASSETS_IMAGES_DIR, filename);
    if (!resolved.startsWith(PUBLIC_ASSETS_IMAGES_DIR + path.sep) || !fs.existsSync(resolved)) {
      return null;
    }
    const ext = path.extname(resolved).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { base64: fs.readFileSync(resolved).toString('base64'), mimeType };
  }

  if (imageUrl.startsWith('/api/uploads/')) {
    const filename = path.basename(imageUrl);
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      return null;
    }
    const ext = path.extname(resolved).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { base64: fs.readFileSync(resolved).toString('base64'), mimeType };
  }

  return null;
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const origin = req.headers.origin;
    const rawAppUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
    const appUrl = rawAppUrl && rawAppUrl !== 'MY_APP_URL' ? rawAppUrl : '';
    const selfOrigin = `${isSecureRequest(req) ? 'https' : req.protocol || 'http'}://${req.get('host') || ''}`;
    if (
      origin &&
      (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
        (appUrl && origin === appUrl) ||
        origin === selfOrigin)
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '14mb' }));
  app.use(attachSession);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'civiceye-ai',
      timestamp: new Date().toISOString(),
    });
  });

  // Serve uploaded images with strict path confinement
  app.get('/api/uploads/:filename', (req: Request, res: Response) => {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!/^[a-zA-Z0-9._-]+$/.test(safeName)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const resolved = path.resolve(UPLOADS_DIR, safeName);
    if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.sendFile(resolved);
  });

  // --- Authentication & Role Onboarding ---
  function isMapsConfigured(): boolean {
    const key = process.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';
    return Boolean(key && key !== 'MY_GOOGLE_MAPS_API_KEY');
  }

  app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
    const status = getAdminAuthStatus();
    const emailStatus = getEmailConfigStatus();
    const mapsConfigured = isMapsConfigured();
    if (!req.session) {
      res.json({
        user: null,
        adminClaimRequired: status.adminClaimRequired,
        envPasscodeConfigured: status.envPasscodeConfigured,
        emailConfigured: emailStatus.configured,
        emailProvider: emailStatus.provider,
        mapsConfigured,
      });
      return;
    }
    const user = findUserById(req.session.sub);
    res.json({
      user: user ? toPublicUser(user) : null,
      adminClaimRequired: status.adminClaimRequired,
      envPasscodeConfigured: status.envPasscodeConfigured,
      emailConfigured: emailStatus.configured,
      emailProvider: emailStatus.provider,
      mapsConfigured,
    });
  });

  app.get('/api/settings/public', (_req: Request, res: Response) => {
    const s = getSystemSettings();
    res.json({
      categoryDepartmentMap: s.categoryDepartmentMap,
      slaHoursBySeverity: s.slaHoursBySeverity,
    });
  });

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const authRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    label: 'authentication',
  });
  const aiRateLimit = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 40,
    label: 'AI analysis',
  });
  const utilRateLimit = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 80,
    label: 'lookup',
  });

  app.post('/api/auth/register', authRateLimit, async (req: Request, res: Response) => {
    const { name, email, password, ward } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !EMAIL_REGEX.test(email.trim())
    ) {
      res.status(400).json({
        error: 'Provide a valid full name (min 2 chars) and email address.',
      });
      return;
    }
    const pwdError = validatePasswordStrength(password);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }
    if (findUserByEmail(email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const { rawToken, tokenHash } = generateOneTimeToken();
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();

    const user = createUser({
      name: name.trim().slice(0, 80),
      email: email.trim().toLowerCase().slice(0, 120),
      passwordHash: hashPassword(password),
      role: 'citizen',
      ward: typeof ward === 'string' && ward.trim() ? ward.trim().slice(0, 80) : undefined,
      emailVerified: false,
      verificationTokenHash: tokenHash,
      verificationTokenExpiresAt: expiresAt,
    });

    recordAuditLog({
      actorId: user.id,
      actorName: user.name,
      actorRole: 'citizen',
      action: 'CITIZEN_REGISTERED',
      targetId: user.id,
      details: `New citizen account created (${user.email}).`,
    });

    const emailStatus = getEmailConfigStatus();
    const appUrl = resolvePublicAppUrl(getRequestOrigin(req));
    const verifyUrl = `${appUrl}/?verifyToken=${encodeURIComponent(rawToken)}`;
    const mailContent = buildVerificationEmailContent({ name: user.name, verifyUrl });
    const mailResult = await sendEmail({
      to: user.email,
      subject: mailContent.subject,
      text: mailContent.text,
      html: mailContent.html,
    });

    // Only require clicking the verification link before signing in when an email service is actually configured
    if (emailStatus.configured) {
      res.status(201).json({
        user: toPublicUser(user),
        verificationRequired: true,
        emailConfigured: true,
        emailDelivered: mailResult.delivered,
        emailError: mailResult.error,
      });
      return;
    }

    const token = createSessionToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      tv: user.tokenVersion ?? 0,
    });
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: toPublicUser(user),
      verificationRequired: false,
      emailConfigured: false,
      emailDelivered: false,
      emailError: mailResult.error,
      emailSetupHint: mailResult.setupHint,
    });
  });

  app.post('/api/auth/verify-email', authRateLimit, (req: Request, res: Response) => {
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!rawToken || rawToken.length < 16) {
      res.status(400).json({ error: 'A valid verification token is required.' });
      return;
    }
    const result = verifyUserByTokenHash(hashOneTimeToken(rawToken));
    if (result.error || !result.user) {
      res.status(400).json({ error: result.error || 'Verification failed.' });
      return;
    }

    recordAuditLog({
      actorId: result.user.id,
      actorName: result.user.name,
      actorRole: result.user.role,
      action: 'EMAIL_VERIFIED',
      targetId: result.user.id,
      details: `Email address verified (${result.user.email}).`,
    });

    const token = createSessionToken({
      sub: result.user.id,
      email: result.user.email,
      name: result.user.name,
      role: result.user.role,
      department: result.user.department,
      tv: result.user.tokenVersion ?? 0,
    });
    setSessionCookie(req, res, token);
    res.json({ token, user: toPublicUser(result.user) });
  });

  app.post('/api/auth/resend-verification', authRateLimit, async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const user = findUserByEmail(email);
    if (!user || !user.passwordHash) {
      res.status(404).json({ error: 'No registered account found for this email.' });
      return;
    }
    if (user.emailVerified) {
      res.json({ alreadyVerified: true, emailDelivered: false, message: 'This email address is already verified.' });
      return;
    }

    const emailStatus = getEmailConfigStatus();
    if (!emailStatus.configured) {
      res.status(503).json({
        error:
          'Email delivery is not configured on the server (missing SMTP_HOST/SMTP_USER/SMTP_PASS or RESEND_API_KEY). Cannot send verification email.',
        emailConfigured: false,
      });
      return;
    }

    const { rawToken, tokenHash } = generateOneTimeToken();
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    setUserVerificationToken(user.id, tokenHash, expiresAt);

    const appUrl = resolvePublicAppUrl(getRequestOrigin(req));
    const verifyUrl = `${appUrl}/?verifyToken=${encodeURIComponent(rawToken)}`;
    const mailContent = buildVerificationEmailContent({ name: user.name, verifyUrl });
    const mailResult = await sendEmail({
      to: user.email,
      subject: mailContent.subject,
      text: mailContent.text,
      html: mailContent.html,
    });

    if (!mailResult.delivered) {
      res.status(502).json({
        error: `Failed to send verification email: ${mailResult.error || 'Unknown email provider error.'}`,
      });
      return;
    }

    res.json({
      emailDelivered: true,
      provider: mailResult.provider,
      message: `Verification email sent to ${user.email}.`,
    });
  });

  app.post('/api/auth/forgot-password', authRateLimit, async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (!EMAIL_REGEX.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const emailStatus = getEmailConfigStatus();
    if (!emailStatus.configured) {
      res.status(503).json({
        error:
          'Password reset email cannot be sent because no email service is configured on the server (configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM or RESEND_API_KEY).',
        emailConfigured: false,
      });
      return;
    }

    const user = findUserByEmail(email);
    if (!user || !user.passwordHash) {
      res.status(404).json({ error: 'No registered account found for this email address.' });
      return;
    }

    const { rawToken, tokenHash } = generateOneTimeToken();
    const expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
    setUserResetToken(user.id, tokenHash, expiresAt);

    const appUrl = resolvePublicAppUrl(getRequestOrigin(req));
    const resetUrl = `${appUrl}/?resetToken=${encodeURIComponent(rawToken)}`;
    const mailContent = buildPasswordResetEmailContent({ name: user.name, resetUrl });
    const mailResult = await sendEmail({
      to: user.email,
      subject: mailContent.subject,
      text: mailContent.text,
      html: mailContent.html,
    });

    if (!mailResult.delivered) {
      res.status(502).json({
        error: `Password reset email delivery failed: ${mailResult.error || 'Unknown email provider error.'}`,
      });
      return;
    }

    recordAuditLog({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'PASSWORD_RESET_REQUESTED',
      targetId: user.id,
      details: `Password reset link emailed to ${user.email}.`,
    });

    res.json({
      emailDelivered: true,
      provider: mailResult.provider,
      message: `Password reset link sent to ${user.email}. Please check your inbox.`,
    });
  });

  app.post('/api/auth/reset-password', authRateLimit, (req: Request, res: Response) => {
    const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const newPassword = req.body?.newPassword;
    if (!rawToken || rawToken.length < 16) {
      res.status(400).json({ error: 'A valid password reset token is required.' });
      return;
    }
    const pwdError = validatePasswordStrength(newPassword);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    const result = resetUserPasswordByTokenHash(hashOneTimeToken(rawToken), hashPassword(newPassword));
    if (result.error || !result.user) {
      res.status(400).json({ error: result.error || 'Could not reset password.' });
      return;
    }

    recordAuditLog({
      actorId: result.user.id,
      actorName: result.user.name,
      actorRole: result.user.role,
      action: 'PASSWORD_RESET_COMPLETED',
      targetId: result.user.id,
      details: `Password reset completed via secure email token (${result.user.email}).`,
    });

    res.json({ ok: true, message: 'Password has been reset. You can now sign in with your new password.' });
  });

  app.post('/api/auth/login', authRateLimit, (req: Request, res: Response) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    const user = findUserByEmail(email);
    if (!user || !user.passwordHash) {
      res.status(404).json({
        error:
          'No registered account found for this email. Register under the Citizen tab (or Authority / Admin for staff) first.',
        code: 'ACCOUNT_NOT_FOUND',
      });
      return;
    }
    if (!verifyPassword(password, user.passwordHash)) {
      res.status(401).json({
        error: 'Incorrect password for this account. Please check your password and try again.',
        code: 'INVALID_PASSWORD',
      });
      return;
    }
    if (!user.active) {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }
    const emailStatus = getEmailConfigStatus();
    if (emailStatus.configured && !user.emailVerified) {
      res.status(403).json({
        error: 'Please verify your email address before signing in. Check your inbox or click Resend Verification Email.',
        code: 'EMAIL_NOT_VERIFIED',
      });
      return;
    }

    const token = createSessionToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      department: user.department,
      tv: user.tokenVersion ?? 0,
    });
    setSessionCookie(req, res, token);
    recordAuditLog({
      actorId: user.id,
      actorName: user.name,
      actorRole: user.role,
      action: 'USER_LOGIN',
      targetId: user.id,
      details: `${user.role} signed in (${user.email}).`,
    });
    res.json({ token, user: toPublicUser(user) });
  });

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res: Response) => {
    if (req.session) {
      recordAuditLog({
        actorId: req.session.sub,
        actorName: req.session.name,
        actorRole: req.session.role,
        action: 'USER_LOGOUT',
        targetId: req.session.sub,
        details: `${req.session.role} signed out (${req.session.email}).`,
      });
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post(
    '/api/auth/change-password',
    authRateLimit,
    requireAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const { currentPassword, newPassword } = req.body ?? {};
      if (typeof currentPassword !== 'string' || currentPassword.length < 6) {
        res.status(400).json({ error: 'Please enter your current password.' });
        return;
      }
      const pwdError = validatePasswordStrength(newPassword);
      if (pwdError) {
        res.status(400).json({ error: pwdError });
        return;
      }
      const user = findUserById(req.session!.sub);
      if (!user || !user.passwordHash) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (!verifyPassword(currentPassword, user.passwordHash)) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
      updateUserPassword(user.id, hashPassword(newPassword));
      const refreshedUser = findUserById(user.id);
      const nextToken = createSessionToken({
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        department: user.department,
        tv: refreshedUser?.tokenVersion ?? ((user.tokenVersion ?? 0) + 1),
      });
      setSessionCookie(req, res, nextToken);
      recordAuditLog({
        actorId: user.id,
        actorName: user.name,
        actorRole: user.role,
        action: 'PASSWORD_CHANGED',
        targetId: user.id,
        details: 'User updated account password.',
      });
      res.json({ ok: true, token: nextToken });
    }
  );

  // Authority or Administrator onboarding via passcode (with first-run bootstrap)
  app.post('/api/auth/staff-access', authRateLimit, (req: Request, res: Response) => {
    const { name, email, password, passcode, role, department } = req.body ?? {};
    const targetRole: UserRole = role === 'admin' ? 'admin' : 'authority';

    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !EMAIL_REGEX.test(email.trim()) ||
      typeof password !== 'string' ||
      password.length < 6 ||
      typeof passcode !== 'string' ||
      passcode.trim().length < 4
    ) {
      res.status(400).json({
        error: 'Provide a valid name, email, password, and agency passcode (4+ chars).',
      });
      return;
    }

    const status = getAdminAuthStatus();
    const envPasscode = process.env.ADMIN_PASSCODE?.trim() || '';

    if (status.envPasscodeConfigured) {
      if (!timingSafeStringCompare(passcode.trim(), envPasscode)) {
        res.status(403).json({ error: 'Agency passcode is incorrect.' });
        return;
      }
    } else if (status.adminClaimRequired) {
      // Passcode will be persisted only after user/password validation succeeds below
    } else if (status.adminPasscodeHash) {
      if (!verifyPassword(passcode.trim(), status.adminPasscodeHash)) {
        res.status(403).json({ error: 'Agency passcode is incorrect.' });
        return;
      }
    } else {
      res.status(403).json({ error: 'Staff onboarding is locked. Contact an administrator.' });
      return;
    }

    const safeDept =
      targetRole === 'authority'
        ? MUNICIPAL_DEPARTMENTS.includes(department)
          ? department
          : MUNICIPAL_DEPARTMENTS[0]
        : 'Central Civic Administration';

    const existing = findUserByEmail(email);
    if (existing) {
      if (!existing.passwordHash || !verifyPassword(password, existing.passwordHash)) {
        res.status(401).json({ error: 'An account with this email exists with a different password.' });
        return;
      }
      if (!existing.active) {
        res.status(403).json({ error: 'Account is suspended.' });
        return;
      }
      if (status.adminClaimRequired && !status.envPasscodeConfigured) {
        setAdminPasscodeHash(hashPassword(passcode.trim()));
      }
      // Upgrade existing account role/department after verifying both password and valid agency passcode
      const upgraded =
        existing.role !== targetRole || (targetRole === 'authority' && existing.department !== safeDept)
          ? adminUpdateUser(existing.id, { role: targetRole, department: safeDept }) || toPublicUser(existing)
          : toPublicUser(existing);

      const latestUser = findUserById(upgraded.id);
      const token = createSessionToken({
        sub: upgraded.id,
        email: upgraded.email,
        name: upgraded.name,
        role: upgraded.role,
        department: upgraded.department,
        tv: latestUser?.tokenVersion ?? 0,
      });
      setSessionCookie(req, res, token);
      res.json({ token, user: upgraded });
      return;
    }

    const pwdError = validatePasswordStrength(password);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }

    if (status.adminClaimRequired && !status.envPasscodeConfigured) {
      setAdminPasscodeHash(hashPassword(passcode.trim()));
    }

    const user = createUser({
      name: name.trim().slice(0, 80),
      email: email.trim().toLowerCase().slice(0, 120),
      passwordHash: hashPassword(password),
      role: targetRole,
      department: safeDept,
      emailVerified: true,
    });

    recordAuditLog({
      actorId: user.id,
      actorName: user.name,
      actorRole: targetRole,
      action: targetRole === 'admin' ? 'ADMIN_ACCOUNT_INITIALIZED' : 'AUTHORITY_ACCOUNT_CREATED',
      targetId: user.id,
      details: `${targetRole} account provisioned for ${safeDept}.`,
    });

    const token = createSessionToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      department: user.department,
      tv: user.tokenVersion ?? 0,
    });
    setSessionCookie(req, res, token);
    res.status(201).json({ token, user: toPublicUser(user) });
  });

  // --- Server-Side Reverse Geocoding Proxy (Google Maps Geocoding -> Nominatim fallback) ---
  app.get('/api/geocode/reverse', utilRateLimit, async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid numeric lat (-90..90) and lng (-180..180) query parameters are required.' });
      return;
    }

    const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY?.trim() || '';
    if (mapsKey && mapsKey !== 'MY_GOOGLE_MAPS_API_KEY') {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const googleRes = await fetch(
          `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${lat},${lng}`)}&language=en&key=${encodeURIComponent(mapsKey)}`,
          { signal: controller.signal }
        );
        clearTimeout(timer);
        if (googleRes.ok) {
          const data = (await googleRes.json()) as {
            status?: string;
            results?: Array<{
              formatted_address?: string;
              address_components?: Array<{ long_name?: string; types?: string[] }>;
            }>;
          };
          if (data.status === 'OK' && data.results?.[0]?.formatted_address) {
            const address = data.results[0].formatted_address.trim();
            const comps = data.results[0].address_components || [];
            const fallbackArea =
              comps.find((c) => c.types?.includes('sublocality_level_1'))?.long_name ||
              comps.find((c) => c.types?.includes('sublocality'))?.long_name ||
              comps.find((c) => c.types?.includes('locality'))?.long_name ||
              comps.find((c) => c.types?.includes('administrative_area_level_2'))?.long_name;
            res.json({
              address,
              district: matchCityDistrict(address) || fallbackArea || undefined,
              provider: 'google',
            });
            return;
          }
        }
      } catch {
        // Fall back cleanly to Nominatim below
      }
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const nomRes = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&zoom=18&addressdetails=1`,
        {
          headers: {
            'User-Agent': 'CivicEyeAI-SmartCity/1.0 (civic-issue-reporting)',
            'Accept-Language': 'en',
          },
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (nomRes.ok) {
        const data = (await nomRes.json()) as {
          display_name?: string;
          address?: Record<string, string | undefined>;
        };
        const a = data.address || {};
        const primaryParts = [
          a.house_number && a.road ? `${a.house_number} ${a.road}` : a.road || a.amenity || a.building,
          a.neighbourhood || a.suburb || a.residential || a.quarter,
          a.city || a.town || a.village || a.state_district,
        ].filter((v): v is string => Boolean(v && v.trim()));
        const address = (primaryParts.length >= 2 ? primaryParts.join(', ') : data.display_name || '').trim();
        if (address) {
          const fallbackArea =
            [a.suburb || a.neighbourhood || a.city_district, a.city || a.town || a.village || a.state_district]
              .filter(Boolean)
              .join(', ') || undefined;
          res.json({
            address: address.slice(0, 200),
            district: matchCityDistrict(`${address} ${data.display_name || ''}`) || fallbackArea,
            provider: 'osm',
          });
          return;
        }
      }
    } catch {
      // Handled below
    }

    res.status(502).json({
      error:
        'Could not resolve a street address for these coordinates right now. Your GPS coordinates are preserved — please enter the street address or nearby landmark manually.',
    });
  });

  async function notifyReporterByEmailIfConfigured(params: {
    reporterId: string | null;
    complaintId: string;
    complaintTitle: string;
    eventTitle: string;
    eventMessage: string;
    reqOrigin?: string;
  }): Promise<void> {
    if (!params.reporterId || params.reporterId.startsWith('hero-')) return;
    const emailStatus = getEmailConfigStatus();
    if (!emailStatus.configured) return;
    const reporter = findUserById(params.reporterId);
    if (!reporter || !reporter.emailVerified || !reporter.email) return;
    const appUrl = resolvePublicAppUrl(params.reqOrigin);
    const mail = buildComplaintEventEmailContent({
      recipientName: reporter.name,
      complaintId: params.complaintId,
      complaintTitle: params.complaintTitle,
      eventTitle: params.eventTitle,
      eventMessage: params.eventMessage,
      appUrl,
    });
    const mailResult = await sendEmail({ to: reporter.email, subject: mail.subject, text: mail.text, html: mail.html });
    if (!mailResult.delivered && mailResult.error) {
      recordAuditLog({
        actorId: null,
        actorName: 'CivicEye Mailer',
        actorRole: 'system',
        action: 'EMAIL_DELIVERY_FAILED',
        targetId: params.complaintId,
        details: `Notification email to ${reporter.email} failed: ${mailResult.error}`,
      });
    }
  }

  // --- Complaints CRUD & Workflows ---
  app.get('/api/complaints', (req: AuthenticatedRequest, res: Response) => {
    const days = req.query.days ? Number(req.query.days) : undefined;
    const viewer = req.session
      ? { id: req.session.sub, role: req.session.role, department: req.session.department }
      : null;
    const complaints = listComplaints({
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      department: typeof req.query.department === 'string' ? req.query.department : undefined,
      district: typeof req.query.district === 'string' ? req.query.district : undefined,
      reporterId: typeof req.query.reporterId === 'string' ? req.query.reporterId : undefined,
      days: Number.isFinite(days) ? days : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    }).map((c) => sanitizeComplaintForViewer(c, viewer));
    res.json({ complaints });
  });

  app.get('/api/complaints/:id', (req: AuthenticatedRequest, res: Response) => {
    const complaint = getComplaintById(String(req.params.id || ''));
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    const viewer = req.session
      ? { id: req.session.sub, role: req.session.role, department: req.session.department }
      : null;
    res.json({ complaint: sanitizeComplaintForViewer(complaint, viewer) });
  });

  app.post('/api/complaints/check-duplicates', utilRateLimit, (req: Request, res: Response) => {
    const { category, lat, lng, title, description, imageBase64, imageSha256: providedSha } = req.body ?? {};
    const numLat = Number(lat);
    const numLng = Number(lng);
    if (!ISSUE_CATEGORIES.includes(category) || !Number.isFinite(numLat) || !Number.isFinite(numLng)) {
      res.status(400).json({ error: 'Valid category and GPS coordinates required for duplicate check.' });
      return;
    }
    const validProvidedSha =
      typeof providedSha === 'string' && /^[a-f0-9]{64}$/i.test(providedSha.trim())
        ? providedSha.trim().toLowerCase()
        : null;
    const imageSha256 =
      validProvidedSha ||
      (typeof imageBase64 === 'string' && imageBase64.length > 0 ? computeBase64Sha256(imageBase64) : null);
    const candidates = findDuplicateCandidates({
      category,
      lat: numLat,
      lng: numLng,
      title: typeof title === 'string' ? title : '',
      description: typeof description === 'string' ? description : '',
      imageSha256,
    });
    res.json({ duplicates: candidates });
  });

  app.post('/api/complaints', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const category = body.category as IssueCategory;
    const severity = body.severity as IssueSeverity;

    if (title.length < 4 || title.length > 150) {
      res.status(400).json({ error: 'Complaint title must be between 4 and 150 characters.' });
      return;
    }
    if (description.length < 10 || description.length > 2000) {
      res.status(400).json({ error: 'Description must be between 10 and 2000 characters.' });
      return;
    }
    if (!ISSUE_CATEGORIES.includes(category)) {
      res.status(400).json({ error: 'Invalid issue category.' });
      return;
    }
    if (!ISSUE_SEVERITIES.includes(severity)) {
      res.status(400).json({ error: 'Invalid severity level.' });
      return;
    }

    const loc = body.location ?? {};
    const lat = Number(loc.lat);
    const lng = Number(loc.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid geographic coordinates are required.' });
      return;
    }
    const address = typeof loc.address === 'string' ? loc.address.trim() : '';
    if (address.length < 3) {
      res.status(400).json({ error: 'Street address or landmark is required.' });
      return;
    }

    let imageUrl: string | null = null;
    let imageSha256: string | null = null;
    try {
      if (typeof body.imageBase64 === 'string' && body.imageBase64.length > 0 && typeof body.imageMimeType === 'string') {
        const saved = saveBase64Upload(body.imageBase64, body.imageMimeType);
        imageUrl = saved.url;
        imageSha256 = saved.sha256;
      } else if (typeof body.sampleImageUrl === 'string' && body.sampleImageUrl.startsWith('/src/assets/images/')) {
        const sample = readStoredImageBase64(body.sampleImageUrl);
        if (sample) {
          imageUrl = body.sampleImageUrl;
          imageSha256 = computeBase64Sha256(sample.base64);
        }
      }
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid image upload.' });
      return;
    }

    const rawAi = body.aiAnalysis && typeof body.aiAnalysis === 'object' ? body.aiAnalysis : null;
    const sanitizedAi = rawAi
      ? {
          isCivicInfrastructure: true,
          title: String(rawAi.title || title).slice(0, 120),
          category: ISSUE_CATEGORIES.includes(rawAi.category) ? (rawAi.category as IssueCategory) : category,
          severity: ISSUE_SEVERITIES.includes(rawAi.severity) ? (rawAi.severity as IssueSeverity) : severity,
          severityReasoning: String(rawAi.severityReasoning || '').slice(0, 400),
          confidence: Math.min(0.99, Math.max(0.1, Number(rawAi.confidence) || 0.85)),
          requiresHumanReview: Boolean(rawAi.requiresHumanReview),
          humanReviewReason:
            typeof rawAi.humanReviewReason === 'string' && rawAi.humanReviewReason.trim()
              ? rawAi.humanReviewReason.trim().slice(0, 240)
              : undefined,
          description: String(rawAi.description || description).slice(0, 600),
          visibleDamage: String(rawAi.visibleDamage || '').slice(0, 300),
          affectedInfrastructure: String(rawAi.affectedInfrastructure || '').slice(0, 200),
          department: MUNICIPAL_DEPARTMENTS.includes(rawAi.department)
            ? String(rawAi.department)
            : MUNICIPAL_DEPARTMENTS[0],
          urgency: (['Immediate', 'Urgent', 'Standard', 'Scheduled'].includes(rawAi.urgency)
            ? rawAi.urgency
            : 'Standard') as 'Immediate' | 'Urgent' | 'Standard' | 'Scheduled',
          recommendedAction: String(rawAi.recommendedAction || '').slice(0, 320),
          summaryLocalized: String(rawAi.summaryLocalized || '').slice(0, 500),
          language: (rawAi.language === 'kn' ? 'kn' : 'en') as AppLanguage,
          estimatedResolutionHours: Math.min(240, Math.max(1, Math.round(Number(rawAi.estimatedResolutionHours) || 12))),
          analyzedAt: typeof rawAi.analyzedAt === 'string' ? rawAi.analyzedAt.slice(0, 40) : new Date().toISOString(),
        }
      : null;

    const reporterName = req.session!.name;

    const rawAccuracy = Number(loc.accuracyMeters);
    const accuracyMeters =
      Number.isFinite(rawAccuracy) && rawAccuracy > 0 && rawAccuracy < 100000
        ? Math.round(rawAccuracy)
        : undefined;

    const complaint = createComplaint({
      title,
      description,
      citizenNotes: typeof body.citizenNotes === 'string' ? body.citizenNotes.trim().slice(0, 600) : undefined,
      category,
      severity,
      location: {
        address: address.slice(0, 200),
        district:
          typeof loc.district === 'string' && loc.district.trim()
            ? loc.district.trim().slice(0, 100)
            : 'Koramangala (Ward 151)',
        lat: Math.round(lat * 100000) / 100000,
        lng: Math.round(lng * 100000) / 100000,
        accuracyMeters,
        source: loc.source === 'manual' || loc.source === 'gps' ? loc.source : 'map',
      },
      imageUrl,
      imageSha256,
      aiAnalysis: sanitizedAi,
      reporterName,
      reporterId: req.session!.sub,
    });

    void notifyReporterByEmailIfConfigured({
      reporterId: req.session!.sub,
      complaintId: complaint.id,
      complaintTitle: complaint.title,
      eventTitle: `Complaint Submitted: ${complaint.id}`,
      eventMessage: `Your report at ${complaint.location.address} has been logged and routed to ${complaint.department}.`,
      reqOrigin: getRequestOrigin(req),
    });

    const pointsAwarded =
      complaint.aiAnalysis?.isCivicInfrastructure && complaint.imageUrl ? 40 : 0;

    res.status(201).json({
      complaint: sanitizeComplaintForViewer(complaint, {
        id: req.session!.sub,
        role: req.session!.role,
        department: req.session!.department,
      }),
      pointsAwarded,
    });
  });

  // Authority & Admin workflow updates (verify, accept/reject, assign, request info, start progress, close)
  app.patch(
    '/api/complaints/:id',
    requireRole('authority', 'admin'),
    (req: AuthenticatedRequest, res: Response) => {
      const id = String(req.params.id || '');
      const existing = getComplaintById(id);
      if (!existing) {
        res.status(404).json({ error: 'Complaint not found.' });
        return;
      }

      // Enforce strict department RBAC for Municipal Authorities
      if (
        req.session?.role === 'authority' &&
        req.session.department &&
        existing.department !== req.session.department
      ) {
        res.status(403).json({
          error: `Department restriction: your account (${req.session.department}) can only manage complaints assigned to ${req.session.department}.`,
        });
        return;
      }

      const {
        status,
        severity,
        department,
        assignedCrew,
        assignedAuthorityId,
        assignmentAccepted,
        rejectionReason,
        note,
        deadlineHoursOverride,
        requestInfo,
      } = req.body ?? {};

      // Enforce that authorities cannot override admin-only department reassignments unless admin
      if (req.session?.role === 'authority' && department && department !== existing.department) {
        res.status(403).json({ error: 'Only Administrators can reassign complaints to another department.' });
        return;
      }

      if (department !== undefined && !MUNICIPAL_DEPARTMENTS.includes(String(department).trim())) {
        res.status(400).json({ error: 'Invalid municipal department.' });
        return;
      }

      if (existing.status === 'Closed' && status !== 'Reopened') {
        res.status(400).json({
          error: 'Closed complaints cannot be modified directly. Reopen the ticket first if follow-up is required.',
        });
        return;
      }

      if (status === 'Resolved') {
        res.status(400).json({
          error: 'Marking a complaint Resolved requires an after-repair photo via /api/complaints/:id/resolve.',
        });
        return;
      }

      if (status === 'Closed' && !['Resolved', 'Citizen Verified'].includes(existing.status) && req.session?.role !== 'admin') {
        res.status(400).json({
          error: 'Authorities can only close a complaint after resolution and citizen verification.',
        });
        return;
      }

      if (status !== undefined && !ISSUE_STATUSES.includes(status as IssueStatus)) {
        res.status(400).json({ error: 'Invalid status value.' });
        return;
      }
      if (severity !== undefined && !ISSUE_SEVERITIES.includes(severity as IssueSeverity)) {
        res.status(400).json({ error: 'Invalid severity value.' });
        return;
      }
      if ((status === 'Rejected' || assignmentAccepted === 'rejected') && (!rejectionReason || String(rejectionReason).trim().length < 5)) {
        res.status(400).json({ error: 'Please provide a clear reason when rejecting an assignment.' });
        return;
      }
      if (requestInfo && (!note || String(note).trim().length < 5)) {
        res.status(400).json({ error: 'Please specify what additional information is requested (min 5 characters).' });
        return;
      }

      let resolvedAuthorityId: string | null | undefined;
      if (req.session?.role === 'admin' && assignedAuthorityId !== undefined) {
        if (assignedAuthorityId === null || assignedAuthorityId === '') {
          resolvedAuthorityId = null;
        } else if (typeof assignedAuthorityId === 'string') {
          const staffUser = findUserById(assignedAuthorityId);
          if (!staffUser || (staffUser.role !== 'authority' && staffUser.role !== 'admin')) {
            res.status(400).json({ error: 'Assigned authority must be an active staff account.' });
            return;
          }
          resolvedAuthorityId = staffUser.id;
        }
      }

      const updated = assignOrUpdateComplaint(
        id,
        {
          status: status as IssueStatus | undefined,
          severity: severity as IssueSeverity | undefined,
          department: typeof department === 'string' ? department.trim().slice(0, 100) : undefined,
          assignedCrew: typeof assignedCrew === 'string' ? assignedCrew.trim().slice(0, 100) : undefined,
          assignedAuthorityId: resolvedAuthorityId,
          assignmentAccepted:
            assignmentAccepted === 'accepted' || assignmentAccepted === 'rejected' || assignmentAccepted === 'pending'
              ? assignmentAccepted
              : undefined,
          rejectionReason: typeof rejectionReason === 'string' ? rejectionReason.trim().slice(0, 400) : undefined,
          note: typeof note === 'string' ? note.slice(0, 800) : undefined,
          deadlineHoursOverride:
            req.session?.role === 'admin' && deadlineHoursOverride ? Number(deadlineHoursOverride) : undefined,
          requestInfo: Boolean(requestInfo),
        },
        {
          id: req.session!.sub,
          name: req.session!.name,
          role: req.session!.role,
        }
      );

      if (updated) {
        void notifyReporterByEmailIfConfigured({
          reporterId: updated.reporterId,
          complaintId: updated.id,
          complaintTitle: updated.title,
          eventTitle: requestInfo
            ? `Additional Information Requested: ${updated.id}`
            : `Complaint Status Updated: ${updated.id} → ${updated.status}`,
          eventMessage:
            typeof note === 'string' && note.trim()
              ? note.trim()
              : `Status is now ${updated.status} under ${updated.department}.`,
          reqOrigin: getRequestOrigin(req),
        });
      }

      res.json({
        complaint: updated
          ? sanitizeComplaintForViewer(updated, {
              id: req.session!.sub,
              role: req.session!.role,
              department: req.session!.department,
            })
          : null,
      });
    }
  );

  // Before-and-After AI Verification Resolution Endpoint (Authority / Admin)
  app.post(
    '/api/complaints/:id/resolve',
    requireRole('authority', 'admin'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const id = String(req.params.id || '');
        const complaint = getComplaintById(id);
        if (!complaint) {
          res.status(404).json({ error: 'Complaint not found.' });
          return;
        }
        if (
          req.session?.role === 'authority' &&
          req.session.department &&
          complaint.department !== req.session.department
        ) {
          res.status(403).json({
            error: `Department restriction: your account (${req.session.department}) can only resolve complaints assigned to ${req.session.department}.`,
          });
          return;
        }

        if (['Closed', 'Rejected'].includes(complaint.status)) {
          res.status(400).json({ error: `Cannot resolve a complaint in ${complaint.status} state.` });
          return;
        }

        const { afterImageBase64, afterImageMimeType, sampleAfterImageUrl, note } = req.body ?? {};
        let afterImageUrl = '';
        let afterBase64 = '';
        let afterMime = 'image/jpeg';

        if (typeof afterImageBase64 === 'string' && afterImageBase64.length > 0 && typeof afterImageMimeType === 'string') {
          try {
            afterImageUrl = saveBase64Upload(afterImageBase64, afterImageMimeType).url;
          } catch (uploadErr) {
            res.status(400).json({
              error: uploadErr instanceof Error ? uploadErr.message : 'Invalid completion photo.',
            });
            return;
          }
          afterBase64 = afterImageBase64.includes(',') ? afterImageBase64.split(',')[1] : afterImageBase64;
          afterMime = afterImageMimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : afterImageMimeType.toLowerCase();
        } else if (typeof sampleAfterImageUrl === 'string' && sampleAfterImageUrl.startsWith('/src/assets/images/')) {
          const sample = readStoredImageBase64(sampleAfterImageUrl);
          if (!sample) {
            res.status(400).json({ error: 'Sample repair photo not found.' });
            return;
          }
          afterImageUrl = sampleAfterImageUrl;
          afterBase64 = sample.base64;
          afterMime = sample.mimeType;
        } else {
          res.status(400).json({ error: 'An after-repair completion photograph is required to mark Resolved.' });
          return;
        }

        const beforeImg = readStoredImageBase64(complaint.imageUrl);
        let verification: Awaited<ReturnType<typeof verifyBeforeAfterRepair>> | undefined;
        let aiVerificationWarning: string | undefined;

        try {
          verification = await verifyBeforeAfterRepair({
            beforeBase64: beforeImg?.base64 ?? null,
            beforeMimeType: beforeImg?.mimeType ?? null,
            afterBase64,
            afterMimeType: afterMime,
            complaintTitle: complaint.title,
            category: complaint.category,
            resolutionNote: typeof note === 'string' ? note : 'Repair completed.',
          });
        } catch (aiErr) {
          aiVerificationWarning =
            aiErr instanceof Error
              ? aiErr.message
              : 'Automated AI visual verification was temporarily unavailable.';
        }

        const updated = resolveComplaintWithPhoto(
          id,
          {
            afterImageUrl,
            note: typeof note === 'string' && note.trim() ? note.trim() : 'Repair completed and documented.',
            verification,
            aiUnavailableReason: aiVerificationWarning,
          },
          {
            id: req.session!.sub,
            name: req.session!.name,
            role: req.session!.role,
          }
        );

        if (updated) {
          void notifyReporterByEmailIfConfigured({
            reporterId: updated.reporterId,
            complaintId: updated.id,
            complaintTitle: updated.title,
            eventTitle: `Complaint Resolved — Please Verify: ${updated.id}`,
            eventMessage: `${updated.title} has been marked Resolved with an after-repair photo. Please inspect and verify in CivicEye AI.`,
            reqOrigin: getRequestOrigin(req),
          });
        }

        res.json({
          complaint: updated
            ? sanitizeComplaintForViewer(updated, {
                id: req.session!.sub,
                role: req.session!.role,
                department: req.session!.department,
              })
            : null,
          ...(aiVerificationWarning ? { aiVerificationWarning } : {}),
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Before-and-After verification failed.';
        res.status(502).json({ error: message });
      }
    }
  );

  // Citizen Verification & Rating (never auto-closes solely from AI)
  app.post('/api/complaints/:id/verify', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const complaint = getComplaintById(id);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (complaint.status !== 'Resolved') {
      res.status(400).json({ error: 'Only Resolved complaints can be verified by citizens.' });
      return;
    }
    // Enforce RBAC: citizen can verify their own report or seeded public demo reports (reporterId starts with hero-)
    if (
      req.session!.role === 'citizen' &&
      (!complaint.reporterId ||
        (!complaint.reporterId.startsWith('hero-') && complaint.reporterId !== req.session!.sub))
    ) {
      res.status(403).json({ error: 'Citizens can only verify resolution on their own complaints.' });
      return;
    }

    const rating = Number(req.body?.rating);
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.slice(0, 600) : '';
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      res.status(400).json({ error: 'Please select a star rating between 1 and 5.' });
      return;
    }

    const wasVerifiedBefore = Boolean(complaint.citizenFeedback?.verifiedResolved);
    const updated = citizenVerifyResolution(
      id,
      { rating, comment, closeImmediately: Boolean(req.body?.closeImmediately) },
      { id: req.session!.sub, name: req.session!.name, role: req.session!.role }
    );
    const pointsAwarded = !wasVerifiedBefore && req.session!.role === 'citizen' ? 20 : 0;
    res.json({
      complaint: updated
        ? sanitizeComplaintForViewer(updated, {
            id: req.session!.sub,
            role: req.session!.role,
            department: req.session!.department,
          })
        : null,
      pointsAwarded,
    });
  });

  // Citizen / Admin Reopen Resolved Complaint
  app.post('/api/complaints/:id/reopen', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const complaint = getComplaintById(id);
    if (!complaint) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    if (
      req.session!.role === 'citizen' &&
      (!complaint.reporterId ||
        (!complaint.reporterId.startsWith('hero-') && complaint.reporterId !== req.session!.sub))
    ) {
      res.status(403).json({ error: 'Citizens can only reopen their own complaints.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5) {
      res.status(400).json({ error: 'Please explain why the issue remains unresolved (min 5 characters).' });
      return;
    }
    const updated = reopenComplaint(id, reason.slice(0, 500), {
      id: req.session!.sub,
      name: req.session!.name,
      role: req.session!.role,
    });
    res.json({
      complaint: updated
        ? sanitizeComplaintForViewer(updated, {
            id: req.session!.sub,
            role: req.session!.role,
            department: req.session!.department,
          })
        : null,
    });
  });

  app.post('/api/complaints/:id/comments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (note.length < 2 || note.length > 600) {
      res.status(400).json({ error: 'Comment must be between 2 and 600 characters.' });
      return;
    }
    const updated = addCitizenComment(id, note, {
      id: req.session!.sub,
      name: req.session!.name,
      role: req.session!.role,
    });
    if (!updated) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    res.json({
      complaint: sanitizeComplaintForViewer(updated, {
        id: req.session!.sub,
        role: req.session!.role,
        department: req.session!.department,
      }),
    });
  });

  app.post('/api/complaints/:id/upvote', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const preventDuplicateBonus = Boolean(req.body?.preventDuplicateBonus);
    const result = supportExistingComplaint(
      String(req.params.id || ''),
      req.session!.sub,
      preventDuplicateBonus
    );
    if (!result) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    res.json({
      ...result,
      complaint: sanitizeComplaintForViewer(result.complaint, {
        id: req.session!.sub,
        role: req.session!.role,
        department: req.session!.department,
      }),
    });
  });

  app.delete('/api/complaints/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const deleted = deleteComplaint(String(req.params.id || ''), {
      id: req.session!.sub,
      name: req.session!.name,
      role: req.session!.role,
    });
    if (!deleted) {
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  // --- Analytics, Hotspots, Rewards & Notifications ---
  app.get('/api/analytics', (req: Request, res: Response) => {
    const days = req.query.days ? Number(req.query.days) : undefined;
    const from = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
    const to = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;
    res.json({
      analytics: computeAnalytics({
        days: days && Number.isFinite(days) ? days : undefined,
        from,
        to,
      }),
    });
  });

  app.get('/api/hotspots', (req: Request, res: Response) => {
    const category =
      typeof req.query.category === 'string' && req.query.category.trim() && req.query.category !== 'All'
        ? req.query.category.trim()
        : undefined;
    const days = req.query.days ? Number(req.query.days) : undefined;
    const from = typeof req.query.from === 'string' && req.query.from.trim() ? req.query.from.trim() : undefined;
    const to = typeof req.query.to === 'string' && req.query.to.trim() ? req.query.to.trim() : undefined;
    res.json({
      hotspots: computeHotspots(category, {
        days: days && Number.isFinite(days) ? days : undefined,
        from,
        to,
      }),
    });
  });

  app.get('/api/rewards/leaderboard', (_req: Request, res: Response) => {
    res.json({ leaderboard: computeLeaderboard() });
  });

  app.get('/api/notifications', (req: AuthenticatedRequest, res: Response) => {
    const viewer = req.session
      ? { id: req.session.sub, role: req.session.role, department: req.session.department }
      : null;
    res.json({ notifications: listNotificationsForViewer(viewer) });
  });

  app.patch('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const item = markNotificationReadForViewer(String(req.params.id || ''), {
      id: req.session!.sub,
      role: req.session!.role,
      department: req.session!.department,
    });
    if (!item) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ notification: item });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    markAllNotificationsReadForViewer({
      id: req.session!.sub,
      role: req.session!.role,
      department: req.session!.department,
    });
    res.json({ ok: true });
  });

  // --- Admin-Only Endpoints (Strict RBAC) ---
  app.get('/api/admin/users', requireRole('admin'), (_req: Request, res: Response) => {
    res.json({ users: listAllUsers() });
  });

  app.post('/api/admin/users', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const { name, email, password, role, department, ward } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !EMAIL_REGEX.test(email.trim()) ||
      !['citizen', 'authority', 'admin'].includes(role)
    ) {
      res.status(400).json({ error: 'Provide valid name, email, and role.' });
      return;
    }
    const pwdError = validatePasswordStrength(password);
    if (pwdError) {
      res.status(400).json({ error: pwdError });
      return;
    }
    if (findUserByEmail(email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const safeDepartment =
      role === 'authority'
        ? typeof department === 'string' && MUNICIPAL_DEPARTMENTS.includes(department.trim())
          ? department.trim()
          : MUNICIPAL_DEPARTMENTS[0]
        : undefined;
    const created = createUser({
      name: name.trim().slice(0, 80),
      email: email.trim().toLowerCase().slice(0, 120),
      passwordHash: hashPassword(password),
      role: role as UserRole,
      department: safeDepartment,
      ward: typeof ward === 'string' ? ward.trim().slice(0, 80) : undefined,
      emailVerified: true,
    });
    recordAuditLog({
      actorId: req.session!.sub,
      actorName: req.session!.name,
      actorRole: 'admin',
      action: 'ADMIN_CREATED_USER',
      targetId: created.id,
      details: `Provisioned ${created.role} account for ${created.email}.`,
    });
    res.status(201).json({ user: toPublicUser(created) });
  });

  app.patch('/api/admin/users/:id', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const id = String(req.params.id || '');
    const { role, department, active, newPassword } = req.body ?? {};
    if (id === req.session!.sub) {
      if (active === false) {
        res.status(400).json({ error: 'Administrators cannot suspend their own active account.' });
        return;
      }
      if (role !== undefined && role !== 'admin') {
        res.status(400).json({ error: 'Administrators cannot demote their own active role.' });
        return;
      }
    }
    if (newPassword !== undefined) {
      const pwdError = validatePasswordStrength(newPassword);
      if (pwdError) {
        res.status(400).json({ error: pwdError });
        return;
      }
    }
    if (role !== undefined && !['citizen', 'authority', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Invalid user role.' });
      return;
    }
    if (department !== undefined && department !== '' && department !== null) {
      if (typeof department !== 'string' || !MUNICIPAL_DEPARTMENTS.includes(department.trim())) {
        res.status(400).json({ error: 'Invalid municipal department.' });
        return;
      }
    }
    const updated = adminUpdateUser(id, {
      role: ['citizen', 'authority', 'admin'].includes(role) ? (role as UserRole) : undefined,
      department:
        department === null || department === ''
          ? null
          : typeof department === 'string'
            ? department.trim().slice(0, 100)
            : undefined,
      active: typeof active === 'boolean' ? active : undefined,
      passwordHash: typeof newPassword === 'string' ? hashPassword(newPassword) : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    recordAuditLog({
      actorId: req.session!.sub,
      actorName: req.session!.name,
      actorRole: 'admin',
      action: newPassword ? 'ADMIN_RESET_PASSWORD' : 'ADMIN_UPDATED_USER',
      targetId: id,
      details: newPassword
        ? `Administrator reset password for ${updated.email}.`
        : `Updated role=${updated.role}, active=${updated.active}, dept=${updated.department || 'none'}.`,
    });
    res.json({ user: updated });
  });

  app.get('/api/admin/settings', requireRole('admin'), (_req: Request, res: Response) => {
    res.json({ settings: getSystemSettings() });
  });

  app.patch('/api/admin/settings', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const updated = updateSystemSettings(req.body ?? {});
    recordAuditLog({
      actorId: req.session!.sub,
      actorName: req.session!.name,
      actorRole: 'admin',
      action: 'ADMIN_UPDATED_SETTINGS',
      targetId: 'system-settings',
      details: 'Updated SLA resolution deadlines and department routing rules.',
    });
    res.json({ settings: updated });
  });

  app.get('/api/admin/audit-logs', requireRole('admin'), (_req: Request, res: Response) => {
    res.json({ auditLogs: listAuditLogs() });
  });

  app.get('/api/admin/duplicates', requireRole('admin'), (_req: Request, res: Response) => {
    res.json({ pairs: listPotentialDuplicatePairs() });
  });

  app.post('/api/admin/duplicates/merge', requireRole('admin'), (req: AuthenticatedRequest, res: Response) => {
    const primaryId = typeof req.body?.primaryId === 'string' ? req.body.primaryId.trim() : '';
    const duplicateId = typeof req.body?.duplicateId === 'string' ? req.body.duplicateId.trim() : '';
    if (!primaryId || !duplicateId || primaryId === duplicateId) {
      res.status(400).json({ error: 'Select two distinct complaint IDs to merge.' });
      return;
    }
    const merged = mergeDuplicateComplaints(primaryId, duplicateId, {
      id: req.session!.sub,
      name: req.session!.name,
      role: req.session!.role,
    });
    if (!merged) {
      res.status(404).json({ error: 'One or both complaints could not be found.' });
      return;
    }
    res.json(merged);
  });

  // --- Server-Side Gemini AI Routes ---
  app.post('/api/ai/analyze-issue', aiRateLimit, async (req: Request, res: Response) => {
    try {
      const { imageBase64, mimeType, sampleImageUrl, notes, language } = req.body ?? {};
      let resolvedBase64 = '';
      let resolvedMime = '';

      if (typeof imageBase64 === 'string' && imageBase64.length > 0 && typeof mimeType === 'string') {
        try {
          const decoded = decodeAndValidateImage(imageBase64, mimeType);
          resolvedBase64 = decoded.buffer.toString('base64');
          resolvedMime = decoded.normalizedMime;
        } catch (imgErr) {
          res.status(400).json({
            error: imgErr instanceof Error ? imgErr.message : 'Invalid image upload.',
          });
          return;
        }
      } else if (typeof sampleImageUrl === 'string') {
        const sample = readStoredImageBase64(sampleImageUrl);
        if (!sample) {
          res.status(400).json({ error: 'Sample inspection photograph could not be located.' });
          return;
        }
        resolvedBase64 = sample.base64;
        resolvedMime = sample.mimeType;
      } else {
        res.status(400).json({ error: 'Please upload a civic photograph before running AI analysis.' });
        return;
      }

      const analysis = await analyzeCivicIssueImage({
        imageBase64: resolvedBase64,
        mimeType: resolvedMime,
        notes: typeof notes === 'string' ? notes : undefined,
        language: language === 'kn' ? 'kn' : 'en',
      });

      res.json({ analysis });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gemini Vision analysis failed.',
      });
    }
  });

  app.post('/api/ai/dispatch-brief', aiRateLimit, async (req: Request, res: Response) => {
    try {
      const lang: AppLanguage = req.body?.language === 'kn' ? 'kn' : 'en';
      const brief = await generateDispatchBrief(listComplaints(), lang);
      res.json({ brief });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to generate AI dispatch brief.',
      });
    }
  });

  app.post('/api/ai/hotspot-summary', aiRateLimit, async (req: Request, res: Response) => {
    try {
      const lang: AppLanguage = req.body?.language === 'kn' ? 'kn' : 'en';
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim() && req.body.category !== 'All'
          ? req.body.category.trim()
          : undefined;
      const days = req.body?.days ? Number(req.body.days) : undefined;
      const from = typeof req.body?.from === 'string' && req.body.from.trim() ? req.body.from.trim() : undefined;
      const to = typeof req.body?.to === 'string' && req.body.to.trim() ? req.body.to.trim() : undefined;
      const validDays = days && Number.isFinite(days) ? days : undefined;
      const hotspots = computeHotspots(category, {
        days: validDays,
        from,
        to,
      });
      const summary = await generateHotspotTrends(hotspots, listComplaints({ days: validDays }), lang);
      res.json({ summary });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to generate AI hotspot trend summary.',
      });
    }
  });

  app.post('/api/ai/transcribe', aiRateLimit, async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType, language } = req.body ?? {};
      if (typeof audioBase64 !== 'string' || !audioBase64 || typeof mimeType !== 'string') {
        res.status(400).json({ error: 'Audio recording data is required.' });
        return;
      }
      const baseMime = mimeType.split(';')[0].trim().toLowerCase();
      if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
        res.status(400).json({ error: 'Unsupported audio format.' });
        return;
      }
      const cleanBase64 = audioBase64.includes(',') ? audioBase64.split(',')[1] : audioBase64;
      const audioBuf = Buffer.from(cleanBase64, 'base64');
      if (audioBuf.length === 0 || audioBuf.length > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Audio recording must be non-empty and under 10 MB.' });
        return;
      }
      const langParam = language === 'kn' ? 'kn' : language === 'hi' ? 'hi' : 'en';
      const result = await transcribeVoiceComplaint({
        audioBase64: cleanBase64,
        mimeType: baseMime,
        language: langParam,
      });
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Audio transcription failed.',
      });
    }
  });

  app.post('/api/ai/speak', aiRateLimit, async (req: Request, res: Response) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      if (text.length < 2) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }
      const audio = await synthesizeAnnouncement(text);
      res.json(audio);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Speech synthesis failed.',
      });
    }
  });

  // Catch unknown /api routes with JSON 404 instead of HTML fallback
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global JSON error handler (handles PayloadTooLargeError, malformed JSON, unexpected errors)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
    if (e?.type === 'entity.too.large' || e?.status === 413) {
      res.status(413).json({ error: 'Uploaded file is too large. Maximum supported image size is 5 MB.' });
      return;
    }
    if (e?.type === 'entity.parse.failed' || (err instanceof SyntaxError && e?.status === 400)) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    if (req.path.startsWith('/api/')) {
      res.status(e?.statusCode || e?.status || 500).json({
        error: e?.message || 'An unexpected server error occurred. Please try again.',
      });
      return;
    }
    next(err);
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CivicEye AI server running on http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start CivicEye AI server:', err);
    process.exit(1);
  });
}
