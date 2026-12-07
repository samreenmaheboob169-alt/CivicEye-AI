import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  forgotPassword,
  loginAccount,
  registerCitizen,
  requestStaffAccess,
  resendVerificationEmail,
  resetPasswordWithToken,
  setAuthToken,
} from '../api';
import type { PublicUser } from '../types';
import { CITY_DISTRICTS, MUNICIPAL_DEPARTMENTS } from '../types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export type AuthModalMode = 'login' | 'register' | 'staff' | 'forgot' | 'reset' | 'verifyPending';

interface AuthModalProps {
  open: boolean;
  initialMode: 'login' | 'register' | 'staff' | 'reset';
  initialResetToken?: string | null;
  adminClaimRequired: boolean;
  emailConfigured: boolean;
  onClose: () => void;
  onAuthenticated: (user: PublicUser, notice?: string) => void;
  onResetComplete?: () => void;
}

type AuthFieldKey = 'name' | 'email' | 'password' | 'confirmPassword' | 'passcode' | 'resetToken';

export function AuthModal({
  open,
  initialMode,
  initialResetToken,
  adminClaimRequired,
  emailConfigured,
  onClose,
  onAuthenticated,
  onResetComplete,
}: AuthModalProps) {
  const submittingRef = useRef(false);
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetTokenInput, setResetTokenInput] = useState(initialResetToken || '');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);
  const [accountNotFound, setAccountNotFound] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [pendingEmail, setPendingEmail] = useState('');
  const [ward, setWard] = useState(CITY_DISTRICTS[0]);
  const [staffRole, setStaffRole] = useState<'authority' | 'admin'>(
    adminClaimRequired ? 'admin' : 'authority'
  );
  const [department, setDepartment] = useState(MUNICIPAL_DEPARTMENTS[0]);
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AuthFieldKey, string>>>({});

  const clearFieldError = (field: AuthFieldKey) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setResetTokenInput(initialResetToken || '');
      setStaffRole(adminClaimRequired ? 'admin' : 'authority');
      setError(null);
      setInfoMessage(null);
      setFieldErrors({});
      setAccountNotFound(false);
      setNeedsVerification(false);
      setShowPassword(false);
      setShowConfirmPassword(false);
      setShowPasscode(false);
    }
  }, [open, initialMode, initialResetToken, adminClaimRequired]);

  if (!open) return null;

  const switchMode = (nextMode: AuthModalMode) => {
    setMode(nextMode);
    setError(null);
    setInfoMessage(null);
    setFieldErrors({});
    setAccountNotFound(false);
    setNeedsVerification(false);
  };

  const handleResendVerification = async (targetEmail: string) => {
    const cleanEmail = targetEmail.trim();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError('Enter a valid email address first to resend the verification email.');
      return;
    }
    setResendingVerification(true);
    setError(null);
    setInfoMessage(null);
    try {
      const res = await resendVerificationEmail(cleanEmail);
      setInfoMessage(res.message);
      setNeedsVerification(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setResendingVerification(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim();
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setFieldErrors({ email: 'Enter a valid registered email address.' });
      setError('Please enter a valid email address.');
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setLoading(true);
    try {
      const res = await forgotPassword(trimmedEmail);
      setInfoMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);
    setInfoMessage(null);

    const nextErrors: Partial<Record<AuthFieldKey, string>> = {};
    const cleanToken = resetTokenInput.trim();
    if (cleanToken.length < 16) {
      nextErrors.resetToken = 'Paste the valid password reset token from your email link.';
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      nextErrors.password =
        'New password must be at least 8 characters and include both letters and numbers.';
    }
    if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setError('Please fix the highlighted fields before resetting your password.');
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setLoading(true);
    try {
      const res = await resetPasswordWithToken({ token: cleanToken, newPassword: password });
      setPassword('');
      setConfirmPassword('');
      setResetTokenInput('');
      onResetComplete?.();
      setMode('login');
      setInfoMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    setError(null);
    setInfoMessage(null);
    setAccountNotFound(false);
    setNeedsVerification(false);
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedPasscode = passcode.trim();

    const nextErrors: Partial<Record<AuthFieldKey, string>> = {};
    if (mode !== 'login' && trimmedName.length < 2) {
      nextErrors.name = 'Enter your full name (at least 2 characters).';
    }
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (mode === 'login') {
      if (password.length < 6) {
        nextErrors.password = 'Enter your password (at least 6 characters).';
      }
    } else if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      nextErrors.password =
        'Password must be at least 8 characters and include at least one letter and one number.';
    }
    if (mode === 'staff' && trimmedPasscode.length < 4) {
      nextErrors.passcode = 'Agency staff passcode must be at least 4 characters.';
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setError('Please correct the highlighted fields and try again.');
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setLoading(true);
    try {
      if (mode === 'login') {
        const result = await loginAccount({ email: trimmedEmail, password });
        setAuthToken(result.token);
        setPassword('');
        onAuthenticated(result.user);
        onClose();
      } else if (mode === 'register') {
        const result = await registerCitizen({
          name: trimmedName,
          email: trimmedEmail,
          password,
          ward,
        });
        setPassword('');
        if (result.verificationRequired) {
          setPendingEmail(result.user.email);
          setMode('verifyPending');
          if (result.emailDelivered) {
            setInfoMessage(
              `Verification link sent to ${result.user.email}. Open the link in your inbox before signing in.`
            );
          } else {
            setError(
              `Account created for ${result.user.email}, but the verification email could not be delivered: ${result.emailError || 'Unknown email provider error.'}`
            );
          }
          return;
        }
        if (result.token) {
          setAuthToken(result.token);
        }
        const notice = !result.emailConfigured
          ? `Account created for ${result.user.name}. Email verification is inactive because SMTP / Resend is not configured on the server.`
          : undefined;
        onAuthenticated(result.user, notice);
        onClose();
      } else if (mode === 'staff') {
        const result = await requestStaffAccess({
          name: trimmedName,
          email: trimmedEmail,
          password,
          passcode: trimmedPasscode,
          role: staffRole,
          department: staffRole === 'authority' ? department : undefined,
        });
        setAuthToken(result.token);
        setPassword('');
        setPasscode('');
        onAuthenticated(result.user);
        onClose();
      }
    } catch (err) {
      const apiErr = err as Error & { code?: string };
      if (mode === 'login' && apiErr?.code === 'ACCOUNT_NOT_FOUND') {
        setAccountNotFound(true);
      }
      if (mode === 'login' && apiErr?.code === 'EMAIL_NOT_VERIFIED') {
        setNeedsVerification(true);
      }
      setError(
        apiErr instanceof Error ? apiErr.message : 'Authentication failed. Please check your credentials.'
      );
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  const showPrimaryTabs = mode === 'login' || mode === 'register' || mode === 'staff';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#071426]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Account access"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-[#0b1f3a] text-white flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">
              {mode === 'forgot'
                ? 'Reset Account Password'
                : mode === 'reset'
                  ? 'Choose a New Password'
                  : mode === 'verifyPending'
                    ? 'Verify Your Email Address'
                    : 'CivicEye AI Role-Based Access'}
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              {mode === 'forgot'
                ? 'Request a secure email password reset link'
                : mode === 'reset'
                  ? 'Set a strong password for your CivicEye AI account'
                  : mode === 'verifyPending'
                    ? 'Activate your citizen reporting account'
                    : 'Citizen, Municipal Authority, and Administrator authentication'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {showPrimaryTabs && (
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'login' ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'register' ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
                }`}
              >
                Citizen
              </button>
              <button
                type="button"
                onClick={() => switchMode('staff')}
                className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  mode === 'staff' ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
                }`}
              >
                Authority / Admin
              </button>
            </div>
          )}

          {infoMessage && (
            <div
              role="status"
              className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {/* Verify Email Pending Screen */}
          {mode === 'verifyPending' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 space-y-2 leading-relaxed">
                <p className="font-semibold flex items-center gap-1.5 text-sm">
                  <MailCheck className="w-4 h-4 text-sky-700" />
                  <span>Check {pendingEmail || email}</span>
                </p>
                <p>
                  Click the verification link sent to your email address to verify your account, then sign in.
                </p>
              </div>

              {error && (
                <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={resendingVerification}
                  onClick={() => handleResendVerification(pendingEmail || email)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {resendingVerification ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                  )}
                  <span>Resend Verification Email</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="w-full py-2 text-xs font-semibold text-slate-600 hover:text-[#0b1f3a] cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            </div>
          )}

          {/* Forgot Password Screen */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} noValidate className="space-y-4">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>

              {!emailConfigured && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1.5 leading-relaxed">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>Email service not configured on server</span>
                  </p>
                  <p>
                    Configure <code className="font-mono">SMTP_HOST</code>,{' '}
                    <code className="font-mono">SMTP_PORT</code>,{' '}
                    <code className="font-mono">SMTP_USER</code>,{' '}
                    <code className="font-mono">SMTP_PASS</code>, and{' '}
                    <code className="font-mono">SMTP_FROM</code> (or{' '}
                    <code className="font-mono">RESEND_API_KEY</code>) in your server{' '}
                    <code className="font-mono">.env</code> to send automated password reset emails.
                  </p>
                  <p className="text-amber-900">
                    Alternatively, an Administrator can set a temporary password in{' '}
                    <strong>Admin Console → Accounts</strong>.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Registered Email Address <span className="text-red-600">*</span>
                </label>
                <input
                  type="email"
                  required
                  aria-invalid={Boolean(fieldErrors.email)}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearFieldError('email');
                  }}
                  placeholder="name@civic.gov.in"
                  className={`w-full px-3.5 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                    fieldErrors.email
                      ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                      : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                  }`}
                />
                {fieldErrors.email && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.email}</p>
                )}
              </div>

              {error && (
                <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4 text-sky-400" />
                )}
                <span>{loading ? 'Sending...' : 'Send Password Reset Email'}</span>
              </button>

              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="w-full text-center text-xs font-medium text-slate-500 hover:text-sky-700 cursor-pointer"
              >
                Already have a reset token? Enter it here
              </button>
            </form>
          )}

          {/* Reset Password Screen */}
          {mode === 'reset' && (
            <form onSubmit={handleResetPasswordSubmit} noValidate className="space-y-4">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Sign In</span>
              </button>

              {!initialResetToken && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Reset Token <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={resetTokenInput}
                    onChange={(e) => {
                      setResetTokenInput(e.target.value);
                      clearFieldError('resetToken');
                    }}
                    placeholder="Paste reset token from your email"
                    className="w-full px-3.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                  {fieldErrors.resetToken && (
                    <p className="mt-1 text-xs text-red-700">{fieldErrors.resetToken}</p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  New Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      clearFieldError('password');
                    }}
                    placeholder="Min 8 characters (letters & numbers)"
                    className="w-full pl-3.5 pr-10 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.password && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.password}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Confirm New Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      clearFieldError('confirmPassword');
                    }}
                    placeholder="Re-enter your new password"
                    className="w-full pl-3.5 pr-10 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {fieldErrors.confirmPassword && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.confirmPassword}</p>
                )}
              </div>

              {error && (
                <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <KeyRound className="w-4 h-4 text-sky-400" />
                )}
                <span>{loading ? 'Updating Password...' : 'Update Password & Sign In'}</span>
              </button>
            </form>
          )}

          {/* Login / Citizen Registration / Staff Onboarding */}
          {showPrimaryTabs && (
            <>
              {mode === 'staff' && (
                <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-950 leading-relaxed">
                  {adminClaimRequired ? (
                    <span>
                      <strong>First-Run Staff Setup:</strong> Choose a staff passcode below to initialize Administrator or Municipal Authority access for this deployment.
                    </span>
                  ) : (
                    <span>
                      Enter your agency staff passcode to onboard or elevate a Municipal Authority or Administrator account.
                    </span>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
                {mode !== 'login' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name <span className="text-red-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      aria-invalid={Boolean(fieldErrors.name)}
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        clearFieldError('name');
                      }}
                      placeholder="Ananya Deshmukh"
                      className={`w-full px-3.5 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                        fieldErrors.name
                          ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                          : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                      }`}
                    />
                    {fieldErrors.name && (
                      <p className="mt-1 text-xs text-red-700">{fieldErrors.name}</p>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Email Address <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    aria-invalid={Boolean(fieldErrors.email)}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearFieldError('email');
                      setAccountNotFound(false);
                      setNeedsVerification(false);
                    }}
                    placeholder="name@civic.gov.in"
                    className={`w-full px-3.5 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                      fieldErrors.email
                        ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                        : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                    }`}
                  />
                  {fieldErrors.email && (
                    <p className="mt-1 text-xs text-red-700">{fieldErrors.email}</p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Password <span className="text-red-600">*</span>
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs font-medium text-sky-700 hover:text-sky-900 hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'login' ? 6 : 8}
                      aria-invalid={Boolean(fieldErrors.password)}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearFieldError('password');
                      }}
                      placeholder={
                        mode === 'login'
                          ? 'Enter your password'
                          : 'Min 8 characters (letters & numbers)'
                      }
                      className={`w-full pl-3.5 pr-10 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                        fieldErrors.password
                          ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                          : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {fieldErrors.password && (
                    <p className="mt-1 text-xs text-red-700">{fieldErrors.password}</p>
                  )}
                </div>

                {mode === 'register' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Municipal Ward
                    </label>
                    <select
                      value={ward}
                      onChange={(e) => setWard(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {CITY_DISTRICTS.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {mode === 'staff' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Staff Role
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setStaffRole('authority')}
                          className={`py-2 px-3 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                            staffRole === 'authority'
                              ? 'bg-[#0b1f3a] text-white border-[#0b1f3a]'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          Municipal Authority
                        </button>
                        <button
                          type="button"
                          onClick={() => setStaffRole('admin')}
                          className={`py-2 px-3 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                            staffRole === 'admin'
                              ? 'bg-[#0b1f3a] text-white border-[#0b1f3a]'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          Administrator
                        </button>
                      </div>
                    </div>

                    {staffRole === 'authority' && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Municipal Department
                        </label>
                        <select
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          {MUNICIPAL_DEPARTMENTS.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {adminClaimRequired ? 'Create Agency Staff Passcode' : 'Agency Staff Passcode'}{' '}
                        <span className="text-red-600">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type={showPasscode ? 'text' : 'password'}
                          required
                          minLength={4}
                          aria-invalid={Boolean(fieldErrors.passcode)}
                          value={passcode}
                          onChange={(e) => {
                            setPasscode(e.target.value);
                            clearFieldError('passcode');
                          }}
                          placeholder={
                            adminClaimRequired
                              ? 'Set a passcode (4+ chars) to secure staff access'
                              : 'Enter agency staff passcode'
                          }
                          className={`w-full pl-3.5 pr-10 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                            fieldErrors.passcode
                              ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                              : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPasscode((v) => !v)}
                          aria-label={showPasscode ? 'Hide staff passcode' : 'Show staff passcode'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {fieldErrors.passcode && (
                        <p className="mt-1 text-xs text-red-700">{fieldErrors.passcode}</p>
                      )}
                    </div>
                  </>
                )}

                {error && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-2"
                  >
                    <p>{error}</p>
                    {accountNotFound && (
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="inline-flex items-center gap-1 font-semibold text-[#0b1f3a] underline hover:text-sky-700 cursor-pointer"
                      >
                        Create a Citizen account with {email.trim()} →
                      </button>
                    )}
                    {needsVerification && (
                      <button
                        type="button"
                        disabled={resendingVerification}
                        onClick={() => handleResendVerification(email)}
                        className="inline-flex items-center gap-1.5 font-semibold text-[#0b1f3a] underline hover:text-sky-700 cursor-pointer disabled:opacity-60"
                      >
                        {resendingVerification && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>Resend Verification Email →</span>
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : mode === 'staff' ? (
                    <ShieldCheck className="w-4 h-4 text-sky-400" />
                  ) : (
                    <UserPlus className="w-4 h-4 text-sky-400" />
                  )}
                  <span>
                    {loading
                      ? 'Please wait...'
                      : mode === 'login'
                        ? 'Sign In'
                        : mode === 'register'
                          ? 'Create Citizen Account'
                          : adminClaimRequired
                            ? `Initialize ${staffRole === 'admin' ? 'Administrator' : 'Authority'} Account`
                            : `Register & Enter ${staffRole === 'admin' ? 'Admin' : 'Authority'} Console`}
                  </span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
