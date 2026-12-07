import nodemailer from 'nodemailer';

export interface EmailConfigStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | null;
  from: string | null;
  missingVars: string[];
}

export interface SendEmailResult {
  delivered: boolean;
  provider: 'smtp' | 'resend' | null;
  error?: string;
  setupHint?: string;
}

export function getEmailConfigStatus(): EmailConfigStatus {
  const resendKey = process.env.RESEND_API_KEY?.trim() || '';
  const smtpHost = process.env.SMTP_HOST?.trim() || '';
  const smtpUser = process.env.SMTP_USER?.trim() || '';
  const smtpPass = process.env.SMTP_PASS?.trim() || '';
  const from =
    process.env.SMTP_FROM?.trim() ||
    (smtpUser ? `CivicEye AI <${smtpUser}>` : null);

  if (smtpHost && smtpUser && smtpPass) {
    return {
      configured: true,
      provider: 'smtp',
      from: from || `CivicEye AI <${smtpUser}>`,
      missingVars: [],
    };
  }

  if (resendKey) {
    return {
      configured: true,
      provider: 'resend',
      from: process.env.SMTP_FROM?.trim() || 'CivicEye AI <onboarding@resend.dev>',
      missingVars: [],
    };
  }

  return {
    configured: false,
    provider: null,
    from: null,
    missingVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM (or RESEND_API_KEY)'],
  };
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<SendEmailResult> {
  const status = getEmailConfigStatus();
  if (!status.configured || !status.provider) {
    return {
      delivered: false,
      provider: null,
      error: 'No email service is configured on the server.',
      setupHint:
        'Configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM (or RESEND_API_KEY) in your server environment to enable real email delivery.',
    };
  }

  if (status.provider === 'smtp') {
    try {
      const port = Number(process.env.SMTP_PORT || '587');
      const secure =
        process.env.SMTP_SECURE === 'true' || port === 465;
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST!.trim(),
        port: Number.isFinite(port) ? port : 587,
        secure,
        auth: {
          user: process.env.SMTP_USER!.trim(),
          pass: process.env.SMTP_PASS!.trim(),
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
      });

      await transporter.sendMail({
        from: status.from!,
        to: input.to,
        subject: input.subject,
        text: input.text,
        html: input.html,
      });

      return { delivered: true, provider: 'smtp' };
    } catch (err) {
      return {
        delivered: false,
        provider: 'smtp',
        error: err instanceof Error ? err.message : 'SMTP delivery failed.',
      };
    }
  }

  // Resend REST API
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: status.from!,
        to: [input.to],
        subject: input.subject,
        text: input.text,
        html: input.html,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      return {
        delivered: false,
        provider: 'resend',
        error: body?.message || `Email provider returned HTTP ${res.status}.`,
      };
    }
    return { delivered: true, provider: 'resend' };
  } catch (err) {
    return {
      delivered: false,
      provider: 'resend',
      error: err instanceof Error ? err.message : 'Resend email delivery failed.',
    };
  }
}

export function resolvePublicAppUrl(reqOrigin?: string): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL' && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  if (reqOrigin && /^https?:\/\//i.test(reqOrigin)) {
    return reqOrigin.replace(/\/+$/, '');
  }
  const port = Number(process.env.PORT) || 3000;
  return `http://localhost:${port}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildVerificationEmailContent(params: {
  name: string;
  verifyUrl: string;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.name);
  const safeUrl = escapeHtml(params.verifyUrl);
  return {
    subject: 'Verify your CivicEye AI account email',
    text: `Hello ${params.name},\n\nPlease verify your CivicEye AI email address by opening this link:\n${params.verifyUrl}\n\nThis link expires in 24 hours. If you did not register, you can ignore this email.`,
    html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
      <h2 style="color:#0b1f3a">Verify your CivicEye AI email</h2>
      <p>Hello ${safeName},</p>
      <p>Click the button below to confirm your email address and activate verified citizen reporting:</p>
      <p style="margin:24px 0">
        <a href="${safeUrl}" style="background:#0b1f3a;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">Verify Email Address</a>
      </p>
      <p style="font-size:12px;color:#475569">Or copy this link: ${safeUrl}</p>
      <p style="font-size:12px;color:#64748b">This verification link expires in 24 hours.</p>
    </div>`,
  };
}

export function buildPasswordResetEmailContent(params: {
  name: string;
  resetUrl: string;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.name);
  const safeUrl = escapeHtml(params.resetUrl);
  return {
    subject: 'Reset your CivicEye AI password',
    text: `Hello ${params.name},\n\nWe received a request to reset your CivicEye AI password. Open this link to set a new password:\n${params.resetUrl}\n\nThis link expires in 1 hour. If you did not request a reset, ignore this email.`,
    html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
      <h2 style="color:#0b1f3a">Reset your CivicEye AI password</h2>
      <p>Hello ${safeName},</p>
      <p>Use the link below to choose a new password for your CivicEye AI account:</p>
      <p style="margin:24px 0">
        <a href="${safeUrl}" style="background:#0b1f3a;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">Reset Password</a>
      </p>
      <p style="font-size:12px;color:#475569">Or copy this link: ${safeUrl}</p>
      <p style="font-size:12px;color:#64748b">This link expires in 1 hour.</p>
    </div>`,
  };
}

export function buildComplaintEventEmailContent(params: {
  recipientName: string;
  complaintId: string;
  complaintTitle: string;
  eventTitle: string;
  eventMessage: string;
  appUrl: string;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.recipientName);
  const safeId = escapeHtml(params.complaintId);
  const safeTitle = escapeHtml(params.complaintTitle);
  const safeEventTitle = escapeHtml(params.eventTitle);
  const safeMsg = escapeHtml(params.eventMessage);
  const safeAppUrl = escapeHtml(params.appUrl);
  return {
    subject: `[CivicEye AI] ${params.eventTitle}`,
    text: `Hello ${params.recipientName},\n\nTicket: ${params.complaintId} — ${params.complaintTitle}\nUpdate: ${params.eventMessage}\n\nOpen CivicEye AI: ${params.appUrl}`,
    html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
      <h2 style="color:#0b1f3a">${safeEventTitle}</h2>
      <p>Hello ${safeName},</p>
      <p><strong>Ticket:</strong> ${safeId} — ${safeTitle}</p>
      <p>${safeMsg}</p>
      <p style="margin-top:20px">
        <a href="${safeAppUrl}" style="background:#0284c7;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">View in CivicEye AI</a>
      </p>
    </div>`,
  };
}
