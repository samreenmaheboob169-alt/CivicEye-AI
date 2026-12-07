import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

interface CapturedEmail {
  to: string[];
  raw: string;
}

function startMockSmtpServer(): Promise<{
  port: number;
  emails: CapturedEmail[];
  close: () => Promise<void>;
}> {
  const emails: CapturedEmail[] = [];
  const sockets = new Set<net.Socket>();
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => {
        // Ignore client disconnects during server shutdown
      });
      socket.once('close', () => {
        sockets.delete(socket);
      });
      let rcptTo: string[] = [];
      let inData = false;
      let dataLines: string[] = [];
      let buffer = '';

      socket.write('220 localhost ESMTP MockSMTP\r\n');

      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        while (true) {
          const idx = buffer.indexOf('\r\n');
          if (idx === -1) break;
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);

          if (inData) {
            if (line === '.') {
              inData = false;
              emails.push({ to: [...rcptTo], raw: dataLines.join('\n') });
              dataLines = [];
              socket.write('250 2.0.0 OK queued\r\n');
            } else {
              dataLines.push(line.startsWith('..') ? line.slice(1) : line);
            }
            continue;
          }

          const upper = line.toUpperCase();
          if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
            socket.write('250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 OK\r\n');
          } else if (upper.startsWith('AUTH ')) {
            socket.write('235 2.7.0 Authentication successful\r\n');
          } else if (upper.startsWith('MAIL FROM:')) {
            rcptTo = [];
            socket.write('250 2.1.0 Ok\r\n');
          } else if (upper.startsWith('RCPT TO:')) {
            rcptTo.push(line.slice(8).trim());
            socket.write('250 2.1.5 Ok\r\n');
          } else if (upper === 'DATA') {
            inData = true;
            dataLines = [];
            socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          } else if (upper === 'QUIT') {
            socket.write('221 2.0.0 Bye\r\n');
            socket.end();
          } else {
            socket.write('250 OK\r\n');
          }
        }
      });
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind mock SMTP port'));
        return;
      }
      resolve({
        port: addr.port,
        emails,
        close: () =>
          new Promise((res) => {
            for (const s of sockets) {
              s.destroy();
            }
            server.close(() => res());
          }),
      });
    });
  });
}

async function waitForServerReady(
  baseUrl: string,
  proc: ChildProcessWithoutNullStreams,
  getLogs: () => string
): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if (proc.exitCode !== null) {
      throw new Error(`Test server exited early with code ${proc.exitCode}. Logs:\n${getLogs()}`);
    }
    try {
      const r = await fetch(`${baseUrl}/api/auth/me`);
      if (r.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for CivicEye AI test server. Logs:\n${getLogs()}`);
}

async function apiJson(
  baseUrl: string,
  endpoint: string,
  options: { method?: string; body?: unknown; token?: string | null } = {}
): Promise<{ status: number; data: Record<string, unknown> }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

function extractTokenParam(rawEmail: string, paramName: string): string | null {
  const unfolded = rawEmail.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
  const match = unfolded.match(new RegExp(`${paramName}=([A-Za-z0-9_%-]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

describe('CivicEye AI End-to-End Integration Suite', () => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'civiceye-e2e-'));
  const port = 3097;
  const baseUrl = `http://127.0.0.1:${port}`;
  let smtpPort = 0;
  let smtpServer: Awaited<ReturnType<typeof startMockSmtpServer>>;
  let serverProc: ChildProcessWithoutNullStreams;

  let citizen1Token = '';
  let citizen1Id = '';
  let citizen2Token = '';
  let authorityRoadToken = '';
  let authorityElecToken = '';
  let adminToken = '';
  let createdComplaintId = '';

  let serverLogs = '';

  before(async () => {
    smtpServer = await startMockSmtpServer();
    smtpPort = smtpServer.port;

    const tsxCli = path.resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');

    serverProc = spawn(process.execPath, [tsxCli, 'server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: 'production',
        CIVICEYE_DATA_DIR: tmpDataDir,
        APP_URL: baseUrl,
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtpPort),
        SMTP_SECURE: 'false',
        SMTP_USER: 'mailer@civiceye.local',
        SMTP_PASS: 'test-smtp-pass',
        SMTP_FROM: 'CivicEye AI <no-reply@civiceye.local>',
        GEMINI_API_KEY: '',
        VITE_GOOGLE_MAPS_API_KEY: '',
      },
      stdio: 'pipe',
    });

    serverProc.stdout.on('data', (chunk) => {
      serverLogs += chunk.toString('utf8');
    });
    serverProc.stderr.on('data', (chunk) => {
      serverLogs += chunk.toString('utf8');
    });

    await waitForServerReady(baseUrl, serverProc, () => serverLogs);
  });

  after(async () => {
    if (serverProc && serverProc.exitCode === null) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2000);
        serverProc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        serverProc.kill();
      });
    }
    if (smtpServer) {
      await smtpServer.close();
    }
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
  });

  it('1. Rejects invalid registration inputs and registers citizen with real verification email', async () => {
    const badEmail = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Test User', email: 'not-an-email', password: 'Password123' },
    });
    assert.equal(badEmail.status, 400);

    const weakPwd = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Test User', email: 'test1@example.com', password: 'weak' },
    });
    assert.equal(weakPwd.status, 400);

    const reg = await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Asha Citizen',
        email: 'asha@example.com',
        password: 'CivicUser123',
        ward: 'Koramangala (Ward 151)',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.verificationRequired, true);
    assert.equal(reg.data.emailDelivered, true);
    assert.equal(reg.data.token, undefined);

    // Login before verification must be blocked
    const unverifiedLogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'asha@example.com', password: 'CivicUser123' },
    });
    assert.equal(unverifiedLogin.status, 403);
    assert.equal(unverifiedLogin.data.code, 'EMAIL_NOT_VERIFIED');

    // Resend verification must send a fresh email
    const resend = await apiJson(baseUrl, '/api/auth/resend-verification', {
      method: 'POST',
      body: { email: 'asha@example.com' },
    });
    assert.equal(resend.status, 200);
    assert.equal(resend.data.emailDelivered, true);
    assert.ok(smtpServer.emails.length >= 2);

    const latestEmail = smtpServer.emails[smtpServer.emails.length - 1].raw;
    const verifyToken = extractTokenParam(latestEmail, 'verifyToken');
    assert.ok(verifyToken && verifyToken.length >= 16);

    const verified = await apiJson(baseUrl, '/api/auth/verify-email', {
      method: 'POST',
      body: { token: verifyToken },
    });
    assert.equal(verified.status, 200);
    assert.ok(typeof verified.data.token === 'string');
    citizen1Token = String(verified.data.token);
    citizen1Id = String((verified.data.user as { id: string }).id);
  });

  it('2. Handles incorrect login, forgot password, password reset, and old-token revocation', async () => {
    const unknown = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'missing@example.com', password: 'CivicUser123' },
    });
    assert.equal(unknown.status, 404);
    assert.equal(unknown.data.code, 'ACCOUNT_NOT_FOUND');

    const badPass = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'asha@example.com', password: 'WrongPassword99' },
    });
    assert.equal(badPass.status, 401);
    assert.equal(badPass.data.code, 'INVALID_PASSWORD');

    const forgot = await apiJson(baseUrl, '/api/auth/forgot-password', {
      method: 'POST',
      body: { email: 'asha@example.com' },
    });
    assert.equal(forgot.status, 200);
    assert.equal(forgot.data.emailDelivered, true);

    const resetEmailRaw = smtpServer.emails[smtpServer.emails.length - 1].raw;
    const resetToken = extractTokenParam(resetEmailRaw, 'resetToken');
    assert.ok(resetToken && resetToken.length >= 16);

    const oldSessionToken = citizen1Token;
    const resetRes = await apiJson(baseUrl, '/api/auth/reset-password', {
      method: 'POST',
      body: { token: resetToken, newPassword: 'NewCivicUser456' },
    });
    assert.equal(resetRes.status, 200);

    // Old token must be rejected after password reset
    const meWithOldToken = await apiJson(baseUrl, '/api/auth/me', { token: oldSessionToken });
    assert.equal(meWithOldToken.data.user, null);

    // Login with new password succeeds
    const relogin = await apiJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'asha@example.com', password: 'NewCivicUser456' },
    });
    assert.equal(relogin.status, 200);
    citizen1Token = String(relogin.data.token);
  });

  it('3. Validates image uploads, rejects fake MIME bytes, and reports honest AI config error', async () => {
    const fakePng = Buffer.from('<html><script>alert(1)</script></html>', 'utf8').toString('base64');
    const badMagic = await apiJson(baseUrl, '/api/ai/analyze-issue', {
      method: 'POST',
      body: { imageBase64: fakePng, mimeType: 'image/png' },
    });
    assert.equal(badMagic.status, 400);

    // Without GEMINI_API_KEY, /api/ai/analyze-issue must fail honestly with 502 (never fake analysis)
    const noKeyAi = await apiJson(baseUrl, '/api/ai/analyze-issue', {
      method: 'POST',
      body: { imageBase64: TINY_PNG_BASE64, mimeType: 'image/png' },
    });
    assert.equal(noKeyAi.status, 502);
    assert.match(String(noKeyAi.data.error), /GEMINI_API_KEY/i);
  });

  it('4. Enforces auth on complaint creation, creates complaint, protects private notes, and detects duplicates', async () => {
    const unauthSubmit = await apiJson(baseUrl, '/api/complaints', {
      method: 'POST',
      body: {
        title: 'Unauthenticated pothole',
        description: 'Should fail without authentication.',
        category: 'Pothole & Road Damage',
        severity: 'High',
        location: { address: 'Test Rd', district: 'Koramangala (Ward 151)', lat: 12.936, lng: 77.626, source: 'manual' },
      },
    });
    assert.equal(unauthSubmit.status, 401);

    // Disguised image upload rejected
    const badUpload = await apiJson(baseUrl, '/api/complaints', {
      method: 'POST',
      token: citizen1Token,
      body: {
        title: 'Broken street drain cover',
        description: 'Drainage cover cracked near elementary school gate.',
        category: 'Blocked Drainage & Sewage',
        severity: 'High',
        location: { address: '12th Main, Indiranagar', district: 'Indiranagar (Ward 80)', lat: 12.972, lng: 77.641, source: 'gps' },
        imageBase64: Buffer.from('not-an-image').toString('base64'),
        imageMimeType: 'image/jpeg',
      },
    });
    assert.equal(badUpload.status, 400);

    const created = await apiJson(baseUrl, '/api/complaints', {
      method: 'POST',
      token: citizen1Token,
      body: {
        title: 'Broken footpath slab near Koramangala BDA',
        description: 'Concrete footpath slab collapsed creating deep gap for pedestrians.',
        citizenNotes: 'Private phone note: call near gate 2 after 5pm',
        category: 'Pothole & Road Damage',
        severity: 'High',
        location: {
          address: '3rd Block, Koramangala BDA Complex',
          district: 'Koramangala (Ward 151)',
          lat: 12.9331,
          lng: 77.6289,
          accuracyMeters: 15,
          source: 'gps',
        },
        imageBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        imageMimeType: 'image/png',
      },
    });
    assert.equal(created.status, 201);
    const complaint = created.data.complaint as { id: string; reporterId: string; status: string };
    createdComplaintId = complaint.id;
    assert.equal(complaint.status, 'Submitted');
    assert.equal(complaint.reporterId, citizen1Id);
    // Without AI verification, initial pointsAwarded is 0 until authority verifies
    assert.equal(created.data.pointsAwarded, 0);

    // Register & verify a second citizen to check private field redaction & duplicate checks
    await apiJson(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: { name: 'Ravi Second', email: 'ravi2@example.com', password: 'CivicUser789' },
    });
    const raviTokenEmail = smtpServer.emails[smtpServer.emails.length - 1].raw;
    const raviVerifyTok = extractTokenParam(raviTokenEmail, 'verifyToken');
    const raviVerified = await apiJson(baseUrl, '/api/auth/verify-email', {
      method: 'POST',
      body: { token: raviVerifyTok },
    });
    citizen2Token = String(raviVerified.data.token);

    // Citizen 2 cannot see Citizen 1's private citizenNotes or reporterId
    const listAsOther = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}`, {
      token: citizen2Token,
    });
    assert.equal(listAsOther.status, 200);
    const otherView = listAsOther.data.complaint as { citizenNotes?: string; reporterId?: string | null };
    assert.equal(otherView.citizenNotes, undefined);
    assert.equal(otherView.reporterId, null);

    // Duplicate detection finds nearby complaint
    const dups = await apiJson(baseUrl, '/api/complaints/check-duplicates', {
      method: 'POST',
      body: {
        category: 'Pothole & Road Damage',
        lat: 12.9332,
        lng: 77.629,
        title: 'Broken footpath slab near BDA',
        description: 'Concrete footpath slab collapsed',
      },
    });
    assert.equal(dups.status, 200);
    const matches = dups.data.duplicates as Array<{ complaintId: string }>;
    assert.ok(matches.some((m) => m.complaintId === createdComplaintId));

    // Support duplicate once -> awards 15 pts; second vote by same user -> 0 pts
    const vote1 = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}/upvote`, {
      method: 'POST',
      token: citizen2Token,
      body: { preventDuplicateBonus: true },
    });
    assert.equal(vote1.status, 200);
    assert.equal(vote1.data.pointsAwarded, 15);
    const vote2 = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}/upvote`, {
      method: 'POST',
      token: citizen2Token,
      body: { preventDuplicateBonus: true },
    });
    assert.equal(vote2.status, 200);
    assert.equal(vote2.data.alreadySupported, true);
    assert.equal(vote2.data.pointsAwarded, 0);
  });

  it('5. Enforces staff onboarding validation order, role RBAC, full complaint lifecycle, and admin controls', async () => {
    // First-run staff onboarding with weak password must fail WITHOUT locking the admin passcode!
    const badAdminInit = await apiJson(baseUrl, '/api/auth/staff-access', {
      method: 'POST',
      body: {
        name: 'Admin User',
        email: 'admin@civiceye.gov',
        password: '123456',
        passcode: 'GOV-PASS-2026',
        role: 'admin',
      },
    });
    assert.equal(badAdminInit.status, 400);

    // Retry with valid password and a DIFFERENT passcode works because failed request didn't persist passcode
    const adminInit = await apiJson(baseUrl, '/api/auth/staff-access', {
      method: 'POST',
      body: {
        name: 'Chief Admin',
        email: 'admin@civiceye.gov',
        password: 'AdminUser123',
        passcode: 'REAL-PASS-2026',
        role: 'admin',
      },
    });
    assert.equal(adminInit.status, 201);
    adminToken = String(adminInit.data.token);

    // Onboard Road Maintenance authority & Electrical authority
    const roadAuth = await apiJson(baseUrl, '/api/auth/staff-access', {
      method: 'POST',
      body: {
        name: 'Road Officer',
        email: 'road@civiceye.gov',
        password: 'StaffUser123',
        passcode: 'REAL-PASS-2026',
        role: 'authority',
        department: 'Road Maintenance',
      },
    });
    assert.equal(roadAuth.status, 201);
    authorityRoadToken = String(roadAuth.data.token);

    const elecAuth = await apiJson(baseUrl, '/api/auth/staff-access', {
      method: 'POST',
      body: {
        name: 'Electrical Officer',
        email: 'elec@civiceye.gov',
        password: 'StaffUser123',
        passcode: 'REAL-PASS-2026',
        role: 'authority',
        department: 'Electrical Department',
      },
    });
    assert.equal(elecAuth.status, 201);
    authorityElecToken = String(elecAuth.data.token);

    // Citizen cannot access admin endpoints or update ticket status
    const citizenAdmin = await apiJson(baseUrl, '/api/admin/users', { token: citizen1Token });
    assert.equal(citizenAdmin.status, 403);
    const citizenPatch = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}`, {
      method: 'PATCH',
      token: citizen1Token,
      body: { status: 'Verified' },
    });
    assert.equal(citizenPatch.status, 403);

    // Electrical authority CANNOT update Road Maintenance complaint
    const crossDept = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}`, {
      method: 'PATCH',
      token: authorityElecToken,
      body: { status: 'Verified' },
    });
    assert.equal(crossDept.status, 403);

    // Road authority transitions: Submitted -> Verified -> Assigned -> In Progress -> Request Info -> Resolved
    const verifyStep = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}`, {
      method: 'PATCH',
      token: authorityRoadToken,
      body: { status: 'Verified', note: 'Verified photo evidence.' },
    });
    assert.equal(verifyStep.status, 200);
    assert.equal((verifyStep.data.complaint as { status: string }).status, 'Verified');

    // Citizen 1 should now have earned +40 points upon verification!
    const c1MeAfterVerify = await apiJson(baseUrl, '/api/auth/me', { token: citizen1Token });
    assert.equal((c1MeAfterVerify.data.user as { points: number }).points, 40);

    const assignStep = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}`, {
      method: 'PATCH',
      token: authorityRoadToken,
      body: { status: 'Assigned', assignmentAccepted: 'accepted', assignedCrew: 'Crew Delta' },
    });
    assert.equal(assignStep.status, 200);

    const inProgStep = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}`, {
      method: 'PATCH',
      token: authorityRoadToken,
      body: { status: 'In Progress', note: 'Crew on site replacing slab.' },
    });
    assert.equal(inProgStep.status, 200);

    const reqInfo = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}`, {
      method: 'PATCH',
      token: authorityRoadToken,
      body: { requestInfo: true, note: 'Confirm pedestrian ramp clearance.' },
    });
    assert.equal(reqInfo.status, 200);

    const resolveStep = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}/resolve`, {
      method: 'POST',
      token: authorityRoadToken,
      body: {
        afterImageBase64: `data:image/png;base64,${TINY_PNG_BASE64}`,
        afterImageMimeType: 'image/png',
        note: 'Replaced footpath slab and leveled surface.',
      },
    });
    assert.equal(resolveStep.status, 200);
    assert.equal((resolveStep.data.complaint as { status: string }).status, 'Resolved');

    // Citizen 2 CANNOT verify Citizen 1's complaint
    const otherVerify = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}/verify`, {
      method: 'POST',
      token: citizen2Token,
      body: { rating: 5, comment: 'Trying to steal verify pts' },
    });
    assert.equal(otherVerify.status, 403);

    // Citizen 1 verifies resolution -> +20 pts -> Closed by admin
    const c1Verify = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}/verify`, {
      method: 'POST',
      token: citizen1Token,
      body: { rating: 5, comment: 'Cleanly repaired!' },
    });
    assert.equal(c1Verify.status, 200);
    assert.equal(c1Verify.data.pointsAwarded, 20);
    assert.equal((c1Verify.data.complaint as { status: string }).status, 'Citizen Verified');

    const closeStep = await apiJson(baseUrl, `/api/complaints/${createdComplaintId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'Closed', note: 'Archived after citizen verification.' },
    });
    assert.equal(closeStep.status, 200);
    assert.equal((closeStep.data.complaint as { status: string }).status, 'Closed');

    // Admin self-suspension must be rejected
    const adminMe = await apiJson(baseUrl, '/api/auth/me', { token: adminToken });
    const adminId = (adminMe.data.user as { id: string }).id;
    const selfSuspend = await apiJson(baseUrl, `/api/admin/users/${adminId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { active: false },
    });
    assert.equal(selfSuspend.status, 400);

    // Analytics, hotspots, leaderboard, and audit logs return real DB data
    const analytics = await apiJson(baseUrl, '/api/analytics?days=30');
    assert.equal(analytics.status, 200);
    assert.ok((analytics.data.analytics as { total: number }).total >= 9);

    const hotspots = await apiJson(baseUrl, '/api/hotspots?days=30');
    assert.equal(hotspots.status, 200);
    assert.ok(Array.isArray(hotspots.data.hotspots));

    const logs = await apiJson(baseUrl, '/api/admin/audit-logs', { token: adminToken });
    assert.equal(logs.status, 200);
    assert.ok((logs.data.auditLogs as unknown[]).length >= 5);
  });
});
