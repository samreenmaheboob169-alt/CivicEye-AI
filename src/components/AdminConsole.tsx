import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  CopyCheck,
  Eye,
  EyeOff,
  GitMerge,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  ScrollText,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  createAdminUser,
  fetchAdminDuplicates,
  fetchAdminSettings,
  fetchAdminUsers,
  fetchAuditLogs,
  mergeAdminDuplicate,
  patchAdminUser,
  updateAdminSettings,
  updateComplaintWorkflow,
} from '../api';
import type {
  AppLanguage,
  AuditLogEntry,
  Complaint,
  DuplicatePair,
  IssueCategory,
  IssueSeverity,
  PublicUser,
  SystemSettings,
  UserRole,
} from '../types';
import {
  CITY_DISTRICTS,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  MUNICIPAL_DEPARTMENTS,
} from '../types';
import { formatRelativeTime, SeverityLabel, StatusLabel } from './CivicBadges';

interface AdminConsoleProps {
  complaints: Complaint[];
  currentUser: PublicUser | null;
  language: AppLanguage;
  onSelectComplaint: (complaint: Complaint) => void;
  onComplaintUpdated: (complaint: Complaint) => void;
  onOpenAuth: (mode?: 'login' | 'register' | 'staff') => void;
}

export function AdminConsole({
  complaints,
  currentUser,
  language,
  onSelectComplaint,
  onComplaintUpdated,
  onOpenAuth,
}: AdminConsoleProps) {
  const isAdmin = currentUser?.role === 'admin';

  const [tab, setTab] = useState<'users' | 'routing' | 'duplicates' | 'settings' | 'audit'>('users');
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [duplicatePairs, setDuplicatePairs] = useState<DuplicatePair[]>([]);
  const [mergingPairKey, setMergingPairKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // New user form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('authority');
  const [newDepartment, setNewDepartment] = useState(MUNICIPAL_DEPARTMENTS[0]);
  const [newWard, setNewWard] = useState(CITY_DISTRICTS[0]);
  const [creatingUser, setCreatingUser] = useState(false);
  const [formErrors, setFormErrors] = useState<Partial<Record<'name' | 'email' | 'password', string>>>({});
  const creatingUserRef = useRef(false);

  // Audit & complaint monitoring filters
  const [auditSearch, setAuditSearch] = useState('');
  const [complaintFilter, setComplaintFilter] = useState<'all' | 'unresolved' | 'overdue' | 'suspicious'>('all');
  const [savingSettings, setSavingSettings] = useState(false);
  const [routingBusyId, setRoutingBusyId] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showResetPwd, setShowResetPwd] = useState(false);

  const staffUsers = useMemo(
    () => users.filter((u) => u.active && (u.role === 'authority' || u.role === 'admin')),
    [users]
  );

  const isSuspiciousComplaint = (c: Complaint) =>
    Boolean(c.aiAnalysis?.requiresHumanReview) ||
    Boolean(c.beforeAfterVerification?.flaggedForHumanReview) ||
    (c.aiAnalysis ? c.aiAnalysis.confidence < 0.78 : false) ||
    c.status === 'Rejected';

  const monitoringSummary = useMemo(() => {
    const unresolved = complaints.filter(
      (c) => !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status)
    ).length;
    const overdue = complaints.filter((c) => c.isOverdue).length;
    const suspicious = complaints.filter(isSuspiciousComplaint).length;
    const authorityCount = users.filter((u) => u.role === 'authority' && u.active).length;
    return { unresolved, overdue, suspicious, authorityCount };
  }, [complaints, users]);

  const monitoredComplaints = useMemo(() => {
    return complaints.filter((c) => {
      if (complaintFilter === 'unresolved') {
        return !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status);
      }
      if (complaintFilter === 'overdue') return c.isOverdue;
      if (complaintFilter === 'suspicious') return isSuspiciousComplaint(c);
      return true;
    });
  }, [complaints, complaintFilter]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const [u, s, logs, dups] = await Promise.all([
        fetchAdminUsers(),
        fetchAdminSettings(),
        fetchAuditLogs(),
        fetchAdminDuplicates(),
      ]);
      setUsers(u);
      setSettings(s);
      setAuditLogs(logs);
      setDuplicatePairs(dups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin console data.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  if (!isAdmin) {
    return (
      <div className="max-w-2xl bg-white border border-slate-200 rounded-xl p-8 space-y-4">
        <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center">
          <Lock className="w-5 h-5 text-[#0b1f3a]" />
        </div>
        <h2 className="text-lg font-bold text-[#0b1f3a]">Administrator Access Only</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Account administration, department routing overrides, SLA policy configuration, and audit logs are strictly protected by server-side Administrator role verification.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onOpenAuth('staff')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded-lg transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-sky-400" />
            <span>Initialize or Sign In as Admin</span>
          </button>
        </div>
      </div>
    );
  }

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (creatingUserRef.current) return;

    setError(null);
    setMessage(null);

    const trimmedName = newName.trim();
    const trimmedEmail = newEmail.trim();
    const nextErrors: Partial<Record<'name' | 'email' | 'password', string>> = {};
    if (trimmedName.length < 2) {
      nextErrors.name = 'Enter full name (at least 2 characters).';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      nextErrors.password = 'Password must be at least 8 characters and include a letter and a number.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      setError('Please correct the highlighted fields in Provision New Account.');
      return;
    }

    setFormErrors({});
    creatingUserRef.current = true;
    setCreatingUser(true);
    try {
      const created = await createAdminUser({
        name: trimmedName,
        email: trimmedEmail,
        password: newPassword,
        role: newRole,
        department: newRole === 'authority' ? newDepartment : undefined,
        ward: newRole === 'citizen' ? newWard : undefined,
      });
      setUsers((prev) => [created, ...prev]);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setMessage(`Created ${created.role} account for ${created.name}.`);
      loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      creatingUserRef.current = false;
      setCreatingUser(false);
    }
  };

  const handleToggleUserActive = async (u: PublicUser) => {
    if (busyUserId === u.id) return;
    setBusyUserId(u.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await patchAdminUser(u.id, { active: !u.active });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      setMessage(`${updated.name} is now ${updated.active ? 'active' : 'suspended'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update account status.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleUpdateUserRole = async (u: PublicUser, role: UserRole) => {
    if (busyUserId === u.id) return;
    setBusyUserId(u.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await patchAdminUser(u.id, {
        role,
        department: role === 'authority' ? u.department || MUNICIPAL_DEPARTMENTS[0] : '',
      });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      setMessage(`Updated ${updated.name} role to ${role}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change user role.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleUpdateUserDepartment = async (u: PublicUser, department: string) => {
    if (busyUserId === u.id) return;
    setBusyUserId(u.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await patchAdminUser(u.id, { department });
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      setMessage(`Assigned ${updated.name} to ${department}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user department.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleAdminResetPassword = async (u: PublicUser) => {
    if (busyUserId === u.id) return;
    if (resetPwdValue.length < 8 || !/[A-Za-z]/.test(resetPwdValue) || !/[0-9]/.test(resetPwdValue)) {
      setError('Temporary password must be at least 8 characters with at least one letter and one number.');
      return;
    }
    setBusyUserId(u.id);
    setError(null);
    setMessage(null);
    try {
      await patchAdminUser(u.id, { newPassword: resetPwdValue });
      setResettingUserId(null);
      setResetPwdValue('');
      setMessage(`Password reset for ${u.name} (${u.email}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset account password.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleOverrideComplaint = async (
    complaint: Complaint,
    department: string,
    severity: IssueSeverity,
    assignedAuthorityId?: string | null
  ) => {
    setRoutingBusyId(complaint.id);
    setError(null);
    setMessage(null);
    try {
      const updated = await updateComplaintWorkflow(complaint.id, {
        department,
        severity,
        assignedAuthorityId,
        status: complaint.status === 'Submitted' || complaint.status === 'AI Analyzed' ? 'Assigned' : complaint.status,
        note: `Admin override: routed to ${department} (${severity} priority).`,
      });
      onComplaintUpdated(updated);
      setMessage(`Updated routing for ${complaint.id}.`);
      loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to override assignment.');
    } finally {
      setRoutingBusyId(null);
    }
  };

  const handleMergeDuplicatePair = async (pair: DuplicatePair) => {
    const key = `${pair.primary.id}:${pair.duplicate.id}`;
    if (mergingPairKey) return;
    setMergingPairKey(key);
    setError(null);
    setMessage(null);
    try {
      const merged = await mergeAdminDuplicate(pair.primary.id, pair.duplicate.id);
      onComplaintUpdated(merged.primary);
      onComplaintUpdated(merged.duplicate);
      setMessage(
        `Merged ${pair.duplicate.id} into primary ticket ${pair.primary.id}. Citizen record preserved and upvotes consolidated.`
      );
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to merge duplicate complaints.');
    } finally {
      setMergingPairKey(null);
    }
  };

  const handleSaveSettings = async () => {
    if (!settings) return;
    setSavingSettings(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await updateAdminSettings(settings);
      setSettings(updated);
      setMessage('Saved SLA deadlines and category-to-department routing policy.');
      loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save system settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredLogs = auditLogs.filter((log) => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      log.actorName.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      log.targetId.toLowerCase().includes(q) ||
      log.details.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {/* Admin System Monitoring KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total / Unresolved Tickets</p>
          <p className="text-xl font-bold font-mono text-[#0b1f3a] mt-1 tabular-nums">
            {complaints.length}{' '}
            <span className="text-sm font-normal text-amber-700">
              ({monitoringSummary.unresolved} open)
            </span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Overdue SLA Alerts</p>
          <p className="text-xl font-bold font-mono text-red-700 mt-1 tabular-nums">
            {monitoringSummary.overdue}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Suspicious / Flagged Review</p>
          <p className="text-xl font-bold font-mono text-orange-700 mt-1 tabular-nums">
            {monitoringSummary.suspicious}{' '}
            <span className="text-xs font-sans font-normal text-slate-500">
              + {duplicatePairs.length} dup pairs
            </span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Active Authorities / Accounts</p>
          <p className="text-xl font-bold font-mono text-sky-700 mt-1 tabular-nums">
            {monitoringSummary.authorityCount}{' '}
            <span className="text-xs font-sans font-normal text-slate-500">
              / {users.length} total users
            </span>
          </p>
        </div>
      </div>

      {/* Admin Sub-Navigation */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1">
          {[
            { id: 'users' as const, label: `Accounts (${users.length})`, icon: Users },
            { id: 'routing' as const, label: `Department Routing (${complaints.length})`, icon: ClipboardList },
            { id: 'duplicates' as const, label: `Duplicates (${duplicatePairs.length})`, icon: CopyCheck },
            { id: 'settings' as const, label: 'Categories & SLAs', icon: Settings },
            { id: 'audit' as const, label: `Audit Logs (${auditLogs.length})`, icon: ScrollText },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  tab === item.id ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={loadAdminData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-[#0b1f3a] border border-slate-200 rounded-lg cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {message && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* TAB 1: User & Authority Management */}
      {tab === 'users' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-[#0b1f3a]">
                Citizens, Municipal Authorities & Admins
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Adjust account roles, department assignments, or active access permissions
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                    <th className="py-2.5 pl-5 pr-3">Account</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Department / Ward</th>
                    <th className="py-2.5 px-3 text-right">Points</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pl-5 pr-3">
                        <p className="font-semibold text-[#0b1f3a]">{u.name}</p>
                        <p className="text-slate-500">{u.email}</p>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={u.role}
                          disabled={u.id === currentUser?.id || busyUserId === u.id}
                          onChange={(e) => handleUpdateUserRole(u, e.target.value as UserRole)}
                          className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white disabled:opacity-50"
                        >
                          <option value="citizen">Citizen</option>
                          <option value="authority">Authority</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        {u.role === 'authority' ? (
                          <select
                            value={u.department || MUNICIPAL_DEPARTMENTS[0]}
                            disabled={busyUserId === u.id}
                            onChange={(e) => handleUpdateUserDepartment(u, e.target.value)}
                            className="px-2 py-1 text-xs border border-slate-300 rounded-md bg-white disabled:opacity-50"
                          >
                            {MUNICIPAL_DEPARTMENTS.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        ) : (
                          u.department || u.ward || 'Central Operations'
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {u.points}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right space-y-1.5">
                        <div className="flex items-center justify-end gap-2.5">
                          <button
                            type="button"
                            disabled={busyUserId === u.id}
                            onClick={() => {
                              setResettingUserId(resettingUserId === u.id ? null : u.id);
                              setResetPwdValue('');
                              setError(null);
                            }}
                            className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer disabled:opacity-40"
                          >
                            Reset Pwd
                          </button>
                          <button
                            type="button"
                            disabled={u.id === currentUser?.id || busyUserId === u.id}
                            onClick={() => handleToggleUserActive(u)}
                            className={`text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                              u.active
                                ? 'text-emerald-700 hover:text-red-700'
                                : 'text-red-700 hover:text-emerald-700'
                            }`}
                          >
                            {u.active ? 'Active · Suspend' : 'Suspended · Restore'}
                          </button>
                        </div>
                        {resettingUserId === u.id && (
                          <div className="flex items-center justify-end gap-1.5 pt-1">
                            <div className="relative">
                              <input
                                type={showResetPwd ? 'text' : 'password'}
                                value={resetPwdValue}
                                onChange={(e) => setResetPwdValue(e.target.value)}
                                placeholder="8+ chars, letter+num"
                                className="w-36 pl-2 pr-7 py-1 text-[11px] border border-slate-300 rounded"
                              />
                              <button
                                type="button"
                                onClick={() => setShowResetPwd((v) => !v)}
                                aria-label={showResetPwd ? 'Hide password' : 'Show password'}
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                              >
                                {showResetPwd ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={busyUserId === u.id}
                              onClick={() => handleAdminResetPassword(u)}
                              className="px-2 py-1 text-[11px] font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded cursor-pointer"
                            >
                              Set
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-sky-700" />
              <h3 className="text-sm font-semibold text-[#0b1f3a]">Provision New Account</h3>
            </div>
            <form onSubmit={handleCreateAccount} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  aria-invalid={Boolean(formErrors.name)}
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setFormErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  placeholder="Kavitha Rao"
                  className={`w-full px-3 py-2 text-xs border rounded-lg ${
                    formErrors.name ? 'border-red-400' : 'border-slate-300'
                  }`}
                />
                {formErrors.name && <p className="mt-1 text-[11px] text-red-700">{formErrors.name}</p>}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email <span className="text-red-600">*</span>
                </label>
                <input
                  type="email"
                  required
                  aria-invalid={Boolean(formErrors.email)}
                  value={newEmail}
                  onChange={(e) => {
                    setNewEmail(e.target.value);
                    setFormErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  placeholder="officer@bbmp.gov.in"
                  className={`w-full px-3 py-2 text-xs border rounded-lg ${
                    formErrors.email ? 'border-red-400' : 'border-slate-300'
                  }`}
                />
                {formErrors.email && <p className="mt-1 text-[11px] text-red-700">{formErrors.email}</p>}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Temporary Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showNewPwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    aria-invalid={Boolean(formErrors.password)}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setFormErrors((prev) => ({ ...prev, password: undefined }));
                    }}
                    placeholder="Min 8 chars, letters & numbers"
                    className={`w-full pl-3 pr-8 py-2 text-xs border rounded-lg ${
                      formErrors.password ? 'border-red-400' : 'border-slate-300'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPwd((v) => !v)}
                    aria-label={showNewPwd ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showNewPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {formErrors.password && (
                  <p className="mt-1 text-[11px] text-red-700">{formErrors.password}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="authority">Municipal Authority</option>
                  <option value="admin">Administrator</option>
                  <option value="citizen">Citizen</option>
                </select>
              </div>
              {newRole === 'authority' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Department
                  </label>
                  <select
                    value={newDepartment}
                    onChange={(e) => setNewDepartment(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {MUNICIPAL_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {newRole === 'citizen' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ward</label>
                  <select
                    value={newWard}
                    onChange={(e) => setNewWard(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {CITY_DISTRICTS.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={creatingUser}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {creatingUser ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5 text-sky-400" />}
                <span>Create Account</span>
              </button>
            </form>
          </section>
        </div>
      )}

      {/* TAB 2: Complaint Department Assignment Override & Monitoring */}
      {tab === 'routing' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#0b1f3a]">
                All Complaints — Monitoring, Department Routing & Officer Assignment
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Monitor unresolved, overdue, or suspicious tickets, reassign departments, or assign specific authority officers
              </p>
            </div>
            <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1 text-xs">
              {[
                { id: 'all' as const, label: `All (${complaints.length})` },
                { id: 'unresolved' as const, label: `Unresolved (${monitoringSummary.unresolved})` },
                { id: 'overdue' as const, label: `Overdue (${monitoringSummary.overdue})` },
                { id: 'suspicious' as const, label: `Flagged / Suspicious (${monitoringSummary.suspicious})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setComplaintFilter(f.id)}
                  className={`px-2.5 py-1 font-semibold rounded-md cursor-pointer ${
                    complaintFilter === f.id ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                  <th className="py-2.5 pl-5 pr-3">Ticket</th>
                  <th className="py-2.5 px-3">Status & Flags</th>
                  <th className="py-2.5 px-3">Assigned Department</th>
                  <th className="py-2.5 px-3">Authority Officer</th>
                  <th className="py-2.5 px-3">Severity</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monitoredComplaints.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                      No complaints match this monitoring filter.
                    </td>
                  </tr>
                ) : (
                  monitoredComplaints.map((c) => {
                    const deptStaff = staffUsers.filter(
                      (u) => u.role === 'admin' || u.department === c.department
                    );
                    const suspicious = isSuspiciousComplaint(c);
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pl-5 pr-3 max-w-xs">
                          <p className="font-mono text-slate-500">{c.id}</p>
                          <p className="font-semibold text-[#0b1f3a] truncate">{c.title}</p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap space-y-1">
                          <div>
                            <StatusLabel status={c.status} language={language} />
                          </div>
                          {c.isOverdue && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700">
                              <AlertTriangle className="w-3 h-3" />
                              Overdue SLA
                            </span>
                          )}
                          {suspicious && (
                            <span className="block text-[10px] font-semibold text-orange-700">
                              Human review flagged
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <select
                            value={c.department}
                            disabled={routingBusyId === c.id}
                            onChange={(e) =>
                              handleOverrideComplaint(c, e.target.value, c.severity, null)
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                          >
                            {MUNICIPAL_DEPARTMENTS.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-3">
                          <select
                            aria-label={`Assign authority officer for ${c.id}`}
                            value={c.assignedAuthorityId || ''}
                            disabled={routingBusyId === c.id}
                            onChange={(e) =>
                              handleOverrideComplaint(
                                c,
                                c.department,
                                c.severity,
                                e.target.value || null
                              )
                            }
                            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                          >
                            <option value="">Unassigned</option>
                            {deptStaff.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.role})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2">
                            <select
                              value={c.severity}
                              disabled={routingBusyId === c.id}
                              onChange={(e) =>
                                handleOverrideComplaint(
                                  c,
                                  c.department,
                                  e.target.value as IssueSeverity,
                                  c.assignedAuthorityId
                                )
                              }
                              className="px-2 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                            >
                              {ISSUE_SEVERITIES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>
                            <SeverityLabel severity={c.severity} />
                          </div>
                        </td>
                        <td className="py-3 pl-3 pr-5 text-right">
                          <button
                            type="button"
                            onClick={() => onSelectComplaint(c)}
                            className="font-semibold text-sky-700 hover:underline cursor-pointer"
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2B: Potential Duplicate Complaint Review & Merge */}
      {tab === 'duplicates' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#0b1f3a]">
              Potential Duplicate Complaints — Review & Merge
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Detected by geographic proximity, matching category, text similarity, and submission window. Merging preserves both citizen records while consolidating upvotes and linking timelines.
            </p>
          </div>
          {duplicatePairs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No active potential duplicate complaint pairs detected right now.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {duplicatePairs.map((pair) => {
                const pairKey = `${pair.primary.id}:${pair.duplicate.id}`;
                const busy = mergingPairKey === pairKey;
                return (
                  <div key={pairKey} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-amber-900 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                          {Math.round(pair.similarityScore * 100)}% similarity · {pair.distanceMeters}m apart
                        </span>
                        <span className="text-slate-500">{pair.reason}</span>
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(mergingPairKey)}
                        onClick={() => handleMergeDuplicatePair(pair)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <GitMerge className="w-3.5 h-3.5 text-sky-400" />
                        )}
                        <span>Merge {pair.duplicate.id} into {pair.primary.id}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="p-3.5 rounded-lg border border-sky-200 bg-sky-50/40 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#0b1f3a]">
                            Primary · {pair.primary.id}
                          </span>
                          <StatusLabel status={pair.primary.status} language={language} />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const full = complaints.find((c) => c.id === pair.primary.id);
                            if (full) onSelectComplaint(full);
                          }}
                          className="text-left font-semibold text-[#0b1f3a] hover:text-sky-700 cursor-pointer"
                        >
                          {pair.primary.title}
                        </button>
                        <p className="text-slate-600">{pair.primary.address}</p>
                        <p className="text-slate-500">
                          {pair.primary.category} · {pair.primary.upvotes} upvotes ·{' '}
                          {formatRelativeTime(pair.primary.createdAt)}
                        </p>
                      </div>

                      <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-700">
                            Duplicate · {pair.duplicate.id}
                          </span>
                          <StatusLabel status={pair.duplicate.status} language={language} />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const full = complaints.find((c) => c.id === pair.duplicate.id);
                            if (full) onSelectComplaint(full);
                          }}
                          className="text-left font-semibold text-[#0b1f3a] hover:text-sky-700 cursor-pointer"
                        >
                          {pair.duplicate.title}
                        </button>
                        <p className="text-slate-600">{pair.duplicate.address}</p>
                        <p className="text-slate-500">
                          {pair.duplicate.category} · {pair.duplicate.upvotes} upvotes ·{' '}
                          {formatRelativeTime(pair.duplicate.createdAt)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: Configurable SLA Deadlines & Category Routing */}
      {tab === 'settings' && settings && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#0b1f3a]">SLA Deadlines by Severity</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Target resolution window (in hours) before overdue escalation triggers
              </p>
            </div>
            <div className="space-y-3">
              {ISSUE_SEVERITIES.map((sev) => (
                <div key={sev} className="flex items-center justify-between gap-4">
                  <SeverityLabel severity={sev} />
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={settings.slaHoursBySeverity[sev]}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          slaHoursBySeverity: {
                            ...settings.slaHoursBySeverity,
                            [sev]: Math.max(1, Number(e.target.value) || 24),
                          },
                        })
                      }
                      className="w-24 px-3 py-1.5 text-xs font-mono text-right border border-slate-300 rounded-lg"
                    />
                    <span className="text-xs text-slate-500">hours</span>
                  </div>
                </div>
              ))}
            </div>

            <label className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 text-xs font-medium text-slate-700 cursor-pointer">
              <span>Automatic Overdue Escalation Notifications</span>
              <input
                type="checkbox"
                checked={settings.escalationEnabled}
                onChange={(e) =>
                  setSettings({ ...settings, escalationEnabled: e.target.checked })
                }
                className="w-4 h-4 accent-[#0b1f3a]"
              />
            </label>
          </section>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#0b1f3a]">
                  Smart Category → Department Routing
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Default municipal bureau auto-assigned when a new complaint is filed
                </p>
              </div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={handleSaveSettings}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {savingSettings ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5 text-sky-400" />
                )}
                <span>Save Policy</span>
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {ISSUE_CATEGORIES.map((cat: IssueCategory) => (
                <div
                  key={cat}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <span className="text-xs font-semibold text-[#0b1f3a]">{cat}</span>
                  <select
                    value={settings.categoryDepartmentMap[cat] || MUNICIPAL_DEPARTMENTS[0]}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        categoryDepartmentMap: {
                          ...settings.categoryDepartmentMap,
                          [cat]: e.target.value,
                        },
                      })
                    }
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {MUNICIPAL_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: Live Audit Logs */}
      {tab === 'audit' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#0b1f3a]">System Audit Trail</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Immutable log of complaint submissions, department routing, repairs, and admin changes
              </p>
            </div>
            <input
              type="text"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter logs by actor, action, or ticket ID..."
              className="w-64 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                  <th className="py-2.5 pl-5 pr-3">Time</th>
                  <th className="py-2.5 px-3">Actor</th>
                  <th className="py-2.5 px-3">Action</th>
                  <th className="py-2.5 px-3">Target</th>
                  <th className="py-2.5 pl-3 pr-5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 pl-5 pr-3 font-mono text-slate-500 whitespace-nowrap">
                      {formatRelativeTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-semibold text-[#0b1f3a]">{log.actorName}</span>
                      <span className="text-slate-400"> · {log.actorRole}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-sky-800 whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                      {log.targetId}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-slate-600">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
