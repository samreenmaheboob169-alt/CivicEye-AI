import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Award,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  MailCheck,
  Plus,
  RefreshCw,
  Star,
  UserCircle2,
  UserPlus,
} from 'lucide-react';
import { changeMyPassword, resendVerificationEmail, setAuthToken } from '../api';
import type { AppLanguage, Complaint, PublicUser } from '../types';
import {
  formatDeadlineRemaining,
  formatRelativeTime,
  IssuePhoto,
  SeverityLabel,
  StatusLabel,
} from './CivicBadges';

interface CitizenProfileViewProps {
  currentUser: PublicUser | null;
  complaints: Complaint[];
  language: AppLanguage;
  onSelectComplaint: (complaint: Complaint) => void;
  onOpenAuth: (mode?: 'login' | 'register' | 'staff') => void;
  onNavigateReport: () => void;
}

export function CitizenProfileView({
  currentUser,
  complaints,
  language,
  onSelectComplaint,
  onOpenAuth,
  onNavigateReport,
}: CitizenProfileViewProps) {
  const myComplaints = useMemo(() => {
    if (!currentUser) return [];
    return complaints.filter((c) => c.reporterId === currentUser.id);
  }, [complaints, currentUser]);

  const awaitingVerification = useMemo(
    () => myComplaints.filter((c) => c.status === 'Resolved'),
    [myComplaints]
  );

  const [showPwdForm, setShowPwdForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPwdChars, setShowPwdChars] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);
  const [resendingEmail, setResendingEmail] = useState(false);

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    setPwdErr(null);
    if (currentPassword.length < 6) {
      setPwdErr('Enter your current password (at least 6 characters).');
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setPwdErr('New password must be at least 8 characters and include a letter and a number.');
      return;
    }
    setSavingPwd(true);
    try {
      const res = await changeMyPassword({ currentPassword, newPassword });
      if (res.token) {
        setAuthToken(res.token);
      }
      setCurrentPassword('');
      setNewPassword('');
      setPwdMsg('Password updated successfully.');
      setShowPwdForm(false);
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleResendEmail = async () => {
    if (!currentUser || resendingEmail) return;
    setResendingEmail(true);
    setPwdMsg(null);
    setPwdErr(null);
    try {
      const res = await resendVerificationEmail(currentUser.email);
      setPwdMsg(res.message);
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : 'Unable to resend verification email.');
    } finally {
      setResendingEmail(false);
    }
  };

  if (!currentUser) {
    return (
      <div className="max-w-2xl bg-white border border-slate-200 rounded-xl p-8 space-y-4">
        <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center">
          <UserCircle2 className="w-6 h-6 text-[#0b1f3a]" />
        </div>
        <h2 className="text-lg font-bold text-[#0b1f3a]">Sign In to View Your Citizen Profile</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Track your personal complaint history, verify completed repairs with star ratings, receive escalation updates, and earn Civic Hero points and badges.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onOpenAuth('register')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded-lg cursor-pointer"
          >
            <UserPlus className="w-4 h-4 text-sky-400" />
            <span>Register Citizen Account</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Profile Summary Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-xl bg-[#0b1f3a] text-sky-400 flex items-center justify-center font-display text-xl font-bold shrink-0">
            {currentUser.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-[#0b1f3a]">{currentUser.name}</h2>
              {currentUser.emailVerified ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full">
                  <MailCheck className="w-3 h-3" />
                  <span>Verified Email</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={resendingEmail}
                  onClick={handleResendEmail}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 rounded-full cursor-pointer disabled:opacity-60"
                >
                  {resendingEmail ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3 h-3" />
                  )}
                  <span>Email Unverified · Resend Verification</span>
                </button>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {currentUser.email} ·{' '}
              <span className="font-semibold text-slate-700 capitalize">{currentUser.role}</span>
              {currentUser.ward ? ` · ${currentUser.ward}` : ''}
              {currentUser.department ? ` · ${currentUser.department}` : ''}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-sky-800">
              {currentUser.badges.length > 0 ? (
                currentUser.badges.map((b) => (
                  <span key={b} className="inline-flex items-center gap-1 font-semibold">
                    <Award className="w-3.5 h-3.5 text-amber-600" />
                    {b}
                  </span>
                ))
              ) : (
                <span className="text-slate-500">Submit your first verified issue to unlock badges</span>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4 border-t lg:border-t-0 lg:border-l border-slate-200 pt-4 lg:pt-0 lg:pl-6">
          <div>
            <p className="text-xs text-slate-500">Civic Hero Pts</p>
            <p className="text-2xl font-bold font-mono text-[#0b1f3a] tabular-nums">
              {currentUser.points}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">My Reports</p>
            <p className="text-2xl font-bold font-mono text-sky-700 tabular-nums">
              {myComplaints.length}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500">Verified</p>
            <p className="text-2xl font-bold font-mono text-emerald-700 tabular-nums">
              {currentUser.verifiedContributions}
            </p>
          </div>
        </div>
      </section>

      {/* Account Security / Change Password */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-sky-700" />
            <h3 className="text-sm font-semibold text-[#0b1f3a]">Account Security</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowPwdForm((v) => !v);
              setPwdErr(null);
            }}
            className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
          >
            {showPwdForm ? 'Cancel' : 'Change Password'}
          </button>
        </div>

        {pwdMsg && (
          <div role="status" className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium">
            {pwdMsg}
          </div>
        )}
        {pwdErr && (
          <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {pwdErr}
          </div>
        )}

        {showPwdForm && (
          <form onSubmit={handleChangePassword} noValidate className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="relative">
              <input
                type={showPwdChars ? 'text' : 'password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="w-full pl-3 pr-9 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={() => setShowPwdChars((v) => !v)}
                aria-label={showPwdChars ? 'Hide passwords' : 'Show passwords'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showPwdChars ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
            <input
              type={showPwdChars ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (8+ chars, letter & number)"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              disabled={savingPwd}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {savingPwd && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Update Password</span>
            </button>
          </form>
        )}
      </section>

      {/* Pending Citizen Verification Prompt */}
      {awaitingVerification.length > 0 && (
        <section className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-950">
                {awaitingVerification.length} repaired issue(s) awaiting your verification
              </p>
              <p className="text-xs text-emerald-800">
                Inspect the Before-and-After photos, rate the repair, or reopen with a reason if incomplete (+20 pts).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSelectComplaint(awaitingVerification[0])}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap cursor-pointer"
          >
            Review Repair Now
          </button>
        </section>
      )}

      {/* Personal Complaint History */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-sky-700" />
            <h3 className="text-base font-semibold text-[#0b1f3a]">My Submitted Complaints</h3>
          </div>
          <button
            type="button"
            onClick={onNavigateReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-sky-400" />
            <span>New Report</span>
          </button>
        </div>

        {myComplaints.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-slate-600">You have not filed any complaints under this account yet.</p>
            <p className="text-xs text-slate-400">
              Upload a field photo or record your voice to report an infrastructure hazard and earn +40 Civic Hero points.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {myComplaints.map((c) => {
              const dlText = formatDeadlineRemaining(c.deadlineAt, c.isOverdue);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectComplaint(c)}
                  className="w-full text-left p-4 sm:px-5 hover:bg-slate-50 transition-colors flex items-start gap-4 cursor-pointer"
                >
                  <IssuePhoto
                    src={c.imageUrl}
                    alt={c.title}
                    category={c.category}
                    className="w-20 h-16 rounded-lg shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono text-slate-500">{c.id}</span>
                      <span className="text-slate-300">·</span>
                      <SeverityLabel severity={c.severity} />
                      <span className="text-slate-300">·</span>
                      <StatusLabel status={c.status} language={language} />
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-500">{formatRelativeTime(c.createdAt)}</span>
                    </div>
                    <p className="text-sm font-semibold text-[#0b1f3a] truncate">{c.title}</p>
                    <p className="text-xs text-slate-500">
                      {c.department} · {c.location.address} ·{' '}
                      <span className={c.isOverdue ? 'text-red-700 font-semibold' : ''}>{dlText}</span>
                    </p>
                    {c.citizenFeedback && (
                      <p className="text-xs text-emerald-700 inline-flex items-center gap-1 pt-0.5">
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                        <span>
                          Rated {c.citizenFeedback.rating}/5 — "{c.citizenFeedback.comment}"
                        </span>
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
