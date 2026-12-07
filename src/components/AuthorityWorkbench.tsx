import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  Play,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { updateComplaintWorkflow } from '../api';
import type { AppLanguage, Complaint, PublicUser } from '../types';
import { MUNICIPAL_DEPARTMENTS } from '../types';
import {
  formatDeadlineRemaining,
  IssuePhoto,
  SeverityLabel,
  StatusLabel,
} from './CivicBadges';

interface AuthorityWorkbenchProps {
  complaints: Complaint[];
  currentUser: PublicUser | null;
  language: AppLanguage;
  onSelectComplaint: (complaint: Complaint, options?: { openResolve?: boolean }) => void;
  onComplaintUpdated: (complaint: Complaint) => void;
  onOpenAuth: (mode?: 'login' | 'register' | 'staff') => void;
}

export function AuthorityWorkbench({
  complaints,
  currentUser,
  language,
  onSelectComplaint,
  onComplaintUpdated,
  onOpenAuth,
}: AuthorityWorkbenchProps) {
  const isStaff = currentUser?.role === 'authority' || currentUser?.role === 'admin';
  const busyRef = useRef(false);

  const [deptFilter, setDeptFilter] = useState<string>(
    currentUser?.role === 'authority' && currentUser.department
      ? currentUser.department
      : 'All'
  );
  const [queueTab, setQueueTab] = useState<'pending' | 'active' | 'overdue' | 'resolved'>('active');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (currentUser?.role === 'authority' && currentUser.department) {
      setDeptFilter(currentUser.department);
    } else if (currentUser?.role === 'admin') {
      setDeptFilter('All');
    }
  }, [currentUser?.id, currentUser?.role, currentUser?.department]);

  const scopedComplaints = useMemo(() => {
    if (deptFilter === 'All') return complaints;
    return complaints.filter((c) => c.department === deptFilter);
  }, [complaints, deptFilter]);

  const counts = useMemo(() => {
    const pending = scopedComplaints.filter(
      (c) =>
        c.assignmentAccepted === 'pending' &&
        !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status)
    ).length;
    const active = scopedComplaints.filter(
      (c) => !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status)
    ).length;
    const overdue = scopedComplaints.filter((c) => c.isOverdue).length;
    const resolved = scopedComplaints.filter((c) =>
      ['Resolved', 'Citizen Verified', 'Closed'].includes(c.status)
    ).length;
    return { pending, active, overdue, resolved };
  }, [scopedComplaints]);

  const visibleComplaints = useMemo(() => {
    return scopedComplaints.filter((c) => {
      if (queueTab === 'pending') {
        return (
          c.assignmentAccepted === 'pending' &&
          !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status)
        );
      }
      if (queueTab === 'overdue') return c.isOverdue;
      if (queueTab === 'resolved') {
        return ['Resolved', 'Citizen Verified', 'Closed'].includes(c.status);
      }
      return !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status);
    });
  }, [scopedComplaints, queueTab]);

  if (!isStaff) {
    return (
      <div className="max-w-2xl bg-white border border-slate-200 rounded-xl p-8 space-y-4">
        <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center">
          <Lock className="w-5 h-5 text-[#0b1f3a]" />
        </div>
        <h2 className="text-lg font-bold text-[#0b1f3a]">
          Municipal Authority Role Required
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Role-based access control restricts assignment acceptance, field dispatch updates, and after-repair photo submissions to authenticated Municipal Authority officers and Administrators. Citizens cannot modify work orders.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onOpenAuth('staff')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded-lg transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-sky-400" />
            <span>Authority / Staff Access</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
          >
            Sign In with Existing Staff Account
          </button>
        </div>
      </div>
    );
  }

  const handleVerifyEvidence = async (c: Complaint) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(c.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await updateComplaintWorkflow(c.id, {
        status: 'Verified',
        note: `Evidence verified by ${currentUser?.name || 'Authority Officer'} (${c.department}).`,
      });
      onComplaintUpdated(updated);
      setSuccessMsg(`Verified complaint evidence for ${updated.id}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify complaint.');
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  const handleAccept = async (c: Complaint) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(c.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await updateComplaintWorkflow(c.id, {
        assignmentAccepted: 'accepted',
        status: c.status === 'Submitted' || c.status === 'AI Analyzed' ? 'Assigned' : c.status,
        note: `Assignment accepted by ${currentUser?.name || 'Authority Officer'} (${c.department}).`,
      });
      onComplaintUpdated(updated);
      setSuccessMsg(`Accepted work order ${updated.id} (${updated.department}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept assignment.');
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  const handleStartWork = async (c: Complaint) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyId(c.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await updateComplaintWorkflow(c.id, {
        assignmentAccepted: 'accepted',
        status: 'In Progress',
        note: `Field crew dispatched and repair work initiated by ${currentUser?.name || 'Authority Officer'}.`,
      });
      onComplaintUpdated(updated);
      setSuccessMsg(`Field repair started for ${updated.id}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start work order.');
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  const handleReject = async (c: Complaint) => {
    if (busyRef.current) return;
    if (rejectReason.trim().length < 5) {
      setError('Please enter a brief rejection reason (at least 5 characters).');
      return;
    }
    busyRef.current = true;
    setBusyId(c.id);
    setError(null);
    setSuccessMsg(null);
    try {
      const updated = await updateComplaintWorkflow(c.id, {
        assignmentAccepted: 'rejected',
        status: 'Rejected',
        rejectionReason: rejectReason.trim(),
        note: `Assignment rejected: ${rejectReason.trim()}`,
      });
      onComplaintUpdated(updated);
      setRejectingId(null);
      setRejectReason('');
      setSuccessMsg(`Assignment ${updated.id} rejected with reason logged.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject assignment.');
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Authority KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Pending Acceptance</p>
          <p className="text-2xl font-bold font-mono text-sky-700 mt-1 tabular-nums">
            {counts.pending}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Active Work Orders</p>
          <p className="text-2xl font-bold font-mono text-[#0b1f3a] mt-1 tabular-nums">
            {counts.active}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Overdue SLA Alerts</p>
          <p className="text-2xl font-bold font-mono text-red-700 mt-1 tabular-nums">
            {counts.overdue}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Completed Repairs</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 mt-1 tabular-nums">
            {counts.resolved}
          </p>
        </div>
      </div>

      {/* Filter & Queue Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg border border-slate-200 gap-1">
          {[
            { id: 'active' as const, label: `Active (${counts.active})` },
            { id: 'pending' as const, label: `Pending Acceptance (${counts.pending})` },
            { id: 'overdue' as const, label: `Overdue SLA (${counts.overdue})` },
            { id: 'resolved' as const, label: `Resolved (${counts.resolved})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setQueueTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                queueTab === tab.id ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-600">Department:</label>
          {currentUser?.role === 'authority' && currentUser.department ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0b1f3a] bg-sky-50 border border-sky-200 rounded-lg">
              <Lock className="w-3 h-3 text-sky-700" />
              <span>{currentUser.department}</span>
            </span>
          ) : (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="All">All Municipal Bureaus</option>
              {MUNICIPAL_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {successMsg && (
        <div
          role="status"
          className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2"
        >
          <span className="font-medium">{successMsg}</span>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-xs font-semibold text-emerald-800 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Work Order Cards */}
      <div className="space-y-3">
        {visibleComplaints.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            No complaints in this authority queue.
          </div>
        ) : (
          visibleComplaints.map((item) => {
            const dlText = formatDeadlineRemaining(item.deadlineAt, item.isOverdue);
            const isBusy = busyId === item.id;
            const isClosed = ['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(
              item.status
            );

            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row gap-4 justify-between"
              >
                <div className="flex items-start gap-4 min-w-0 flex-1">
                  <IssuePhoto
                    src={item.imageUrl}
                    alt={item.title}
                    category={item.category}
                    className="w-24 h-20 rounded-lg shrink-0"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono font-semibold text-slate-500">{item.id}</span>
                      <span className="text-slate-300">·</span>
                      <SeverityLabel severity={item.severity} />
                      <span className="text-slate-300">·</span>
                      <StatusLabel status={item.status} language={language} />
                      <span className="text-slate-300">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono font-semibold ${
                          item.isOverdue ? 'text-red-700' : 'text-slate-600'
                        }`}
                      >
                        {item.isOverdue ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {dlText}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectComplaint(item)}
                      className="text-left text-sm font-bold text-[#0b1f3a] hover:text-sky-700 transition-colors cursor-pointer"
                    >
                      {item.title}
                    </button>

                    <p className="text-xs text-slate-600">
                      {item.department} · {item.location.address} ({item.location.district})
                    </p>
                    <p className="text-xs text-slate-500 line-clamp-2">{item.description}</p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                      <span>
                        GPS: {item.location.lat.toFixed(5)}, {item.location.lng.toFixed(5)}
                        {item.location.accuracyMeters ? ` (±${item.location.accuracyMeters}m)` : ''}
                      </span>
                      {item.aiAnalysis && (
                        <span className="font-sans text-sky-800">
                          AI: {item.aiAnalysis.category} ({Math.round(item.aiAnalysis.confidence * 100)}% est.)
                          {item.aiAnalysis.requiresHumanReview ? ' · Review needed' : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="flex flex-col justify-center gap-2 lg:w-64 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-100 pt-3 lg:pt-0 lg:pl-4">
                  {!isClosed && ['Submitted', 'AI Analyzed', 'Reopened'].includes(item.status) && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleVerifyEvidence(item)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 rounded-lg cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Verify Evidence</span>
                    </button>
                  )}

                  {!isClosed && item.assignmentAccepted === 'pending' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAccept(item)}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setError(null);
                          setRejectReason('');
                          setRejectingId(rejectingId === item.id ? null : item.id);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-red-700 border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  )}

                  {rejectingId === item.id && (
                    <div className="space-y-2 p-2.5 bg-red-50/70 border border-red-200 rounded-lg">
                      <textarea
                        rows={2}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="State reason for rejecting assignment..."
                        className="w-full px-2.5 py-1.5 text-xs border border-red-200 rounded-md bg-white"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReject(item)}
                        className="w-full py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                      >
                        Confirm Rejection
                      </button>
                    </div>
                  )}

                  {!isClosed && item.status !== 'In Progress' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStartWork(item)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-lg cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Start Field Repair</span>
                    </button>
                  )}

                  {!isClosed && (
                    <button
                      type="button"
                      onClick={() => onSelectComplaint(item, { openResolve: true })}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0b1f3a] bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5 text-sky-700" />
                      <span>Upload After-Photo & Resolve</span>
                    </button>
                  )}

                  {isClosed && (
                    <button
                      type="button"
                      onClick={() => onSelectComplaint(item)}
                      className="w-full px-3 py-2 text-xs font-semibold text-sky-700 border border-sky-200 hover:bg-sky-50 rounded-lg cursor-pointer"
                    >
                      Inspect Before & After Report
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
