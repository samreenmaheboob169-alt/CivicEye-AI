import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteComplaintById,
  postComplaintComment,
  reopenComplaintIssue,
  resolveComplaintWithPhoto,
  updateComplaintWorkflow,
  verifyComplaintResolution,
} from '../api';
import { getTranslations, localizeStatus } from '../i18n';
import type {
  AppLanguage,
  Complaint,
  IssueSeverity,
  IssueStatus,
  PublicUser,
} from '../types';
import { ISSUE_SEVERITIES, MUNICIPAL_DEPARTMENTS } from '../types';
import {
  formatDeadlineRemaining,
  formatRelativeTime,
  IssuePhoto,
  SeverityLabel,
  StatusLabel,
} from './CivicBadges';
import { SpeakAnnouncementButton } from './VoiceInputButton';

const WORKFLOW_STEPS: IssueStatus[] = [
  'Submitted',
  'AI Analyzed',
  'Verified',
  'Assigned',
  'In Progress',
  'Resolved',
  'Citizen Verified',
  'Closed',
];

const SAMPLE_REPAIR_PHOTOS = [
  {
    label: 'Repaired Asphalt Road',
    url: '/src/assets/images/repaired_pothole_asphalt_1796490217595.jpg',
  },
  {
    label: 'Cleared Clean Sidewalk',
    url: '/src/assets/images/repaired_clean_sidewalk_1796490220341.jpg',
  },
];

interface ComplaintDetailDrawerProps {
  complaint: Complaint | null;
  currentUser: PublicUser | null;
  language: AppLanguage;
  openResolveOnOpen?: boolean;
  onClose: () => void;
  onUpdated: (complaint: Complaint) => void;
  onDeleted: (id: string) => void;
  onUpvote: (id: string) => void;
  onOpenAuth: (defaultMode?: 'login' | 'register' | 'staff') => void;
}

export function ComplaintDetailDrawer({
  complaint,
  currentUser,
  language,
  openResolveOnOpen = false,
  onClose,
  onUpdated,
  onDeleted,
  onUpvote,
  onOpenAuth,
}: ComplaintDetailDrawerProps) {
  const t = getTranslations(language);
  const afterFileRef = useRef<HTMLInputElement | null>(null);
  const busyRef = useRef(false);

  // Authority / Admin workflow form
  const [department, setDepartment] = useState(MUNICIPAL_DEPARTMENTS[0]);
  const [severity, setSeverity] = useState<IssueSeverity>('Medium');
  const [assignedCrew, setAssignedCrew] = useState('');
  const [staffNote, setStaffNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [showRequestInfoBox, setShowRequestInfoBox] = useState(false);
  const [requestInfoText, setRequestInfoText] = useState('');

  // Before-and-After resolution upload
  const [showResolveBox, setShowResolveBox] = useState(false);
  const [afterPreview, setAfterPreview] = useState<string | null>(null);
  const [afterBase64, setAfterBase64] = useState<string | null>(null);
  const [afterMime, setAfterMime] = useState<string | null>(null);
  const [sampleAfterUrl, setSampleAfterUrl] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [resolving, setResolving] = useState(false);

  // Citizen verification & rating / reopen
  const [rating, setRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [showReopenBox, setShowReopenBox] = useState(false);

  // General state
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const complaintId = complaint?.id ?? null;
  const complaintDepartment = complaint?.department ?? MUNICIPAL_DEPARTMENTS[0];
  const complaintSeverity = complaint?.severity ?? 'Medium';
  const complaintCrew = complaint?.assignedCrew ?? '';

  // Only reset transient forms & feedback banners when switching to a DIFFERENT ticket
  useEffect(() => {
    if (!complaintId) return;
    setStaffNote('');
    setRejectReason('');
    setShowRejectBox(false);
    setShowRequestInfoBox(false);
    setRequestInfoText('');
    setShowResolveBox(openResolveOnOpen);
    setAfterPreview(null);
    setAfterBase64(null);
    setAfterMime(null);
    setSampleAfterUrl(null);
    setResolveNote('');
    setRating(5);
    setFeedbackComment('');
    setReopenReason('');
    setShowReopenBox(false);
    setActionMsg(null);
    setActionErr(null);
    setCommentText('');
    setConfirmDelete(false);
    setDeleting(false);
  }, [complaintId, openResolveOnOpen]);

  // Keep assignment dropdowns synced with the latest saved values without clearing status feedback
  useEffect(() => {
    if (!complaintId) return;
    setDepartment(complaintDepartment);
    setSeverity(complaintSeverity);
    setAssignedCrew(complaintCrew);
  }, [complaintId, complaintDepartment, complaintSeverity, complaintCrew]);

  if (!complaint) return null;

  const isStaff = currentUser?.role === 'authority' || currentUser?.role === 'admin';
  const isAdmin = currentUser?.role === 'admin';
  const canManageDepartment =
    isAdmin ||
    (currentUser?.role === 'authority' &&
      (!currentUser.department || currentUser.department === complaint.department));
  const canCitizenVerify =
    complaint.status === 'Resolved' &&
    Boolean(currentUser) &&
    (currentUser?.role === 'admin' ||
      !complaint.reporterId ||
      complaint.reporterId.startsWith('hero-') ||
      complaint.reporterId === currentUser?.id);

  const currentStepIdx = WORKFLOW_STEPS.indexOf(complaint.status);

  const announcementText =
    language === 'kn'
      ? `ದೂರು ${complaint.id}. ${complaint.title}. ಪ್ರಸ್ತುತ ಸ್ಥಿತಿ: ${localizeStatus(complaint.status, 'kn')}. ಇಲಾಖೆ: ${complaint.department}.`
      : `Complaint ${complaint.id}: ${complaint.title}. Current status is ${complaint.status}, assigned to ${complaint.department}.`;

  const handleAfterFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const normalizedMime = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(normalizedMime)) {
      setActionErr('Please select a JPEG, PNG, or WebP completion photograph.');
      if (afterFileRef.current) afterFileRef.current.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setActionErr('Completion photograph must be smaller than 5MB.');
      if (afterFileRef.current) afterFileRef.current.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setActionErr('Could not read the selected completion photo.');
        return;
      }
      setAfterPreview(dataUrl);
      setAfterBase64(dataUrl);
      setAfterMime(normalizedMime);
      setSampleAfterUrl(null);
      setActionErr(null);
    };
    reader.onerror = () => {
      setActionErr('Failed to read the selected completion photo. Please try again.');
    };
    reader.readAsDataURL(file);
  };

  const handleWorkflowTransition = async (patch: {
    status?: IssueStatus;
    assignmentAccepted?: 'accepted' | 'rejected';
    rejectionReason?: string;
    note?: string;
    department?: string;
    severity?: IssueSeverity;
    assignedCrew?: string;
    requestInfo?: boolean;
  }) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setSaving(true);
    setActionMsg(null);
    setActionErr(null);
    try {
      const updated = await updateComplaintWorkflow(complaint.id, patch);
      onUpdated(updated);
      setStaffNote('');
      setRejectReason('');
      setShowRejectBox(false);
      setShowRequestInfoBox(false);
      setRequestInfoText('');
      setActionMsg(
        patch.requestInfo
          ? `Additional information request sent to citizen for ${updated.id}.`
          : patch.status
            ? `Ticket ${updated.id} updated to ${updated.status}.`
            : `Assignment details saved for ${updated.id}.`
      );
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to update complaint.');
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  const handleResolveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    setActionErr(null);
    setActionMsg(null);

    if (!afterBase64 && !sampleAfterUrl) {
      setActionErr('Upload an after-repair photo or select a completion sample photo first.');
      return;
    }
    if (resolveNote.trim().length < 5) {
      setActionErr('Please describe the completed repair work (at least 5 characters).');
      return;
    }
    busyRef.current = true;
    setResolving(true);
    try {
      const { complaint: updated, aiVerificationWarning } = await resolveComplaintWithPhoto(complaint.id, {
        afterImageBase64: afterBase64 || undefined,
        afterImageMimeType: afterMime || undefined,
        sampleAfterImageUrl: sampleAfterUrl || undefined,
        note: resolveNote.trim(),
      });
      onUpdated(updated);
      setShowResolveBox(false);
      setResolveNote('');
      setAfterPreview(null);
      setAfterBase64(null);
      setAfterMime(null);
      setSampleAfterUrl(null);
      setActionMsg(
        aiVerificationWarning
          ? `Repair photo uploaded and marked Resolved (${aiVerificationWarning}). Awaiting citizen confirmation.`
          : 'Before-and-After Gemini AI verification complete. Ticket is Resolved and awaiting citizen confirmation.'
      );
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to verify repair photo.');
    } finally {
      busyRef.current = false;
      setResolving(false);
    }
  };

  const handleCitizenVerify = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true;
    setSaving(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      const { complaint: updated, pointsAwarded } = await verifyComplaintResolution(complaint.id, {
        rating,
        comment: feedbackComment.trim(),
      });
      onUpdated(updated);
      setFeedbackComment('');
      setActionMsg(
        pointsAwarded > 0
          ? `Thank you! Resolution confirmed (+${pointsAwarded} Civic Hero points awarded).`
          : 'Thank you! Resolution confirmed.'
      );
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to verify resolution.');
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  const handleReopenSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    setActionErr(null);
    setActionMsg(null);
    if (reopenReason.trim().length < 5) {
      setActionErr('Please explain why the issue remains unresolved (min 5 characters).');
      return;
    }
    busyRef.current = true;
    setSaving(true);
    try {
      const updated = await reopenComplaintIssue(complaint.id, reopenReason.trim());
      onUpdated(updated);
      setShowReopenBox(false);
      setReopenReason('');
      setActionMsg('Complaint reopened and escalated back to municipal operations.');
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Unable to reopen complaint.');
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  const handlePostComment = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    setActionErr(null);
    setActionMsg(null);
    if (commentText.trim().length < 2) {
      setActionErr('Please enter a comment (at least 2 characters) before posting.');
      return;
    }
    busyRef.current = true;
    setSaving(true);
    try {
      const updated = await postComplaintComment(complaint.id, commentText.trim());
      onUpdated(updated);
      setCommentText('');
      setActionMsg('Note posted to the ticket status timeline.');
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (busyRef.current) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    busyRef.current = true;
    setDeleting(true);
    setActionErr(null);
    try {
      await deleteComplaintById(complaint.id);
      onDeleted(complaint.id);
      onClose();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to delete complaint.');
      setConfirmDelete(false);
    } finally {
      busyRef.current = false;
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#071426]/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Ticket ${complaint.id} details`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
              <span className="font-mono font-semibold text-[#0b1f3a]">{complaint.id}</span>
              <span>·</span>
              <span>{complaint.category}</span>
              <span>·</span>
              <SeverityLabel severity={complaint.severity} />
              <span>·</span>
              <StatusLabel status={complaint.status} language={language} />
              {complaint.isOverdue && (
                <>
                  <span>·</span>
                  <span className="font-semibold text-red-700">
                    {formatDeadlineRemaining(complaint.deadlineAt, true)}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg font-bold text-[#0b1f3a] mt-1 leading-snug">
              {complaint.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SpeakAnnouncementButton text={announcementText} language={language} compact />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close ticket drawer"
              className="p-2 text-slate-500 hover:text-[#0b1f3a] hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Workflow Stepper */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 overflow-x-auto">
            <div className="flex items-center justify-between gap-1 min-w-[540px]">
              {WORKFLOW_STEPS.map((step, idx) => {
                const completed = currentStepIdx >= idx && currentStepIdx !== -1;
                const active = complaint.status === step;
                return (
                  <div key={step} className="flex-1 flex flex-col items-center text-center">
                    <div
                      className={`w-5 h-5 rounded-full text-[10px] font-mono font-bold flex items-center justify-center ${
                        active
                          ? 'bg-sky-600 text-white'
                          : completed
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {idx + 1}
                    </div>
                    <span
                      className={`text-[10px] mt-1 leading-tight ${
                        active
                          ? 'font-bold text-[#0b1f3a]'
                          : completed
                            ? 'font-medium text-emerald-800'
                            : 'text-slate-400'
                      }`}
                    >
                      {localizeStatus(step, language)}
                    </span>
                  </div>
                );
              })}
            </div>
            {(complaint.status === 'Rejected' || complaint.status === 'Reopened') && (
              <p className="mt-2.5 pt-2 border-t border-slate-200 text-xs font-medium text-red-700">
                {complaint.status === 'Rejected'
                  ? `Assignment Rejected: ${complaint.rejectionReason || 'Reason logged in timeline.'}`
                  : `Complaint Reopened: ${complaint.reopenReason || 'Citizen indicated issue remains unresolved.'}`}
              </p>
            )}
          </div>

          {actionMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium">
              {actionMsg}
            </div>
          )}
          {actionErr && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 font-medium">
              {actionErr}
            </div>
          )}

          {/* BEFORE-AND-AFTER SIDE-BY-SIDE PHOTO COMPARISON */}
          {complaint.afterImageUrl ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0b1f3a]">
                  Before-and-After AI Repair Verification
                </h3>
                {complaint.beforeAfterVerification && (
                  <span className="font-mono text-xs font-semibold text-sky-700 tabular-nums">
                    AI Confidence Estimate:{' '}
                    {Math.round(complaint.beforeAfterVerification.resolutionConfidence * 100)}%
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl overflow-hidden border border-slate-200">
                  <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 text-xs font-semibold text-slate-700">
                    Before (Original Citizen Report)
                  </div>
                  <IssuePhoto
                    src={complaint.imageUrl}
                    alt="Before repair"
                    category={complaint.category}
                    className="w-full h-48"
                  />
                </div>
                <div className="rounded-xl overflow-hidden border border-emerald-200">
                  <div className="px-3 py-1.5 bg-emerald-50 border-b border-emerald-200 text-xs font-semibold text-emerald-900">
                    After (Authority Repair Completion)
                  </div>
                  <IssuePhoto
                    src={complaint.afterImageUrl}
                    alt="After repair"
                    category={complaint.category}
                    className="w-full h-48"
                  />
                </div>
              </div>

              {complaint.beforeAfterVerification && (
                <div
                  className={`rounded-xl p-4 border space-y-2.5 text-xs ${
                    complaint.beforeAfterVerification.flaggedForHumanReview
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  {complaint.beforeAfterVerification.flaggedForHumanReview && (
                    <div className="flex items-center gap-2 font-semibold text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                      <span>
                        Flagged for Human Review: {complaint.beforeAfterVerification.reviewReason}
                      </span>
                    </div>
                  )}
                  <p className="text-slate-800 leading-relaxed">
                    <strong className="text-[#0b1f3a]">Gemini Repair Assessment:</strong>{' '}
                    {complaint.beforeAfterVerification.repairAssessment}
                  </p>
                  {complaint.beforeAfterVerification.visibleDifferences.length > 0 && (
                    <div>
                      <span className="font-semibold text-[#0b1f3a] block mb-1">
                        Visible Differences Observed:
                      </span>
                      <ul className="list-disc list-inside space-y-1 text-slate-700">
                        {complaint.beforeAfterVerification.visibleDifferences.map((diff, i) => (
                          <li key={i}>{diff}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-500 pt-1 border-t border-slate-200/70">
                    {t.modelEstimateNote} Complaints are never automatically closed solely by AI output.
                  </p>
                </div>
              )}
            </section>
          ) : (
            <div className="rounded-xl overflow-hidden border border-slate-200">
              <IssuePhoto
                src={complaint.imageUrl}
                alt={complaint.title}
                category={complaint.category}
                className="w-full h-56"
              />
            </div>
          )}

          {/* Citizen Resolution Verification & Rating Box (When Resolved) */}
          {complaint.status === 'Resolved' && (
            <section className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  <span>Citizen Resolution Verification Required</span>
                </h3>
                {!currentUser && (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="text-xs font-semibold text-sky-700 hover:underline cursor-pointer"
                  >
                    Sign in to verify
                  </button>
                )}
              </div>

              {canCitizenVerify ? (
                showReopenBox ? (
                  <form onSubmit={handleReopenSubmit} noValidate className="space-y-3">
                    <label className="block text-xs font-semibold text-red-900">
                      Why does this issue remain unresolved?
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={reopenReason}
                      onChange={(e) => setReopenReason(e.target.value)}
                      placeholder="Explain remaining damage, incomplete patch, or recurring hazard..."
                      className="w-full px-3 py-2 text-xs border border-red-300 rounded-lg bg-white"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
                      >
                        {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Confirm Reopen Complaint</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReopenBox(false)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleCitizenVerify} noValidate className="space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-emerald-950">Rate Repair Quality:</span>
                      <div className="flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setRating(star)}
                            aria-label={`Rate ${star} stars`}
                            className="p-0.5 cursor-pointer"
                          >
                            <Star
                              className={`w-4 h-4 ${
                                star <= rating
                                  ? 'fill-amber-400 text-amber-500'
                                  : 'text-slate-300'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                      <span className="font-mono text-xs text-emerald-900 font-semibold">
                        {rating}/5
                      </span>
                    </div>
                    <input
                      type="text"
                      value={feedbackComment}
                      onChange={(e) => setFeedbackComment(e.target.value)}
                      placeholder="Optional citizen feedback on repair quality..."
                      className="w-full px-3 py-2 text-xs border border-emerald-300 rounded-lg bg-white"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Confirm Issue Resolved (+20 pts)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReopenBox(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Issue Remains — Reopen</span>
                      </button>
                    </div>
                  </form>
                )
              ) : (
                <p className="text-xs text-emerald-900">
                  Sign in as the reporting citizen (or administrator) to verify completion, submit a star rating, or reopen if unresolved.
                </p>
              )}
            </section>
          )}

          {complaint.citizenFeedback && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0b1f3a]">
                  Citizen Verification Rating ({complaint.citizenFeedback.submittedBy})
                </span>
                <span className="font-mono font-bold text-amber-600">
                  {'★'.repeat(complaint.citizenFeedback.rating)} ({complaint.citizenFeedback.rating}/5)
                </span>
              </div>
              {complaint.citizenFeedback.comment && (
                <p className="text-slate-700">{complaint.citizenFeedback.comment}</p>
              )}
            </div>
          )}

          {/* Description, Location, SLA & Upvote */}
          <div className="space-y-3">
            <p className="text-sm text-slate-700 leading-relaxed">{complaint.description}</p>
            {complaint.citizenNotes && (
              <p className="text-xs text-slate-600">
                <strong className="text-[#0b1f3a]">Citizen note:</strong> {complaint.citizenNotes}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
              <div>
                <span className="text-slate-500 block">Location</span>
                <span className="font-semibold text-[#0b1f3a] flex items-center gap-1 mt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                  <span>{complaint.location.address}</span>
                </span>
                <span className="text-slate-500 block mt-0.5">
                  {complaint.location.district} ·{' '}
                  <span className="font-mono tabular-nums">
                    {complaint.location.lat.toFixed(4)}, {complaint.location.lng.toFixed(4)}
                  </span>
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">Department & SLA Deadline</span>
                <span className="font-semibold text-[#0b1f3a] block mt-0.5">
                  {complaint.department} · {complaint.assignedCrew}
                </span>
                <span
                  className={`flex items-center gap-1 mt-0.5 font-mono tabular-nums ${
                    complaint.isOverdue ? 'text-red-700 font-semibold' : 'text-slate-500'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  <span>
                    {['Resolved', 'Citizen Verified', 'Closed'].includes(complaint.status)
                      ? `Resolved ${formatRelativeTime(complaint.resolvedAt || complaint.updatedAt)}`
                      : formatDeadlineRemaining(complaint.deadlineAt, complaint.isOverdue)}
                  </span>
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Reported by {complaint.reporterName} · {formatRelativeTime(complaint.createdAt)}
              </span>
              <button
                type="button"
                onClick={() => onUpvote(complaint.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0b1f3a] border border-slate-200 hover:border-sky-500 hover:bg-sky-50 rounded-lg tabular-nums cursor-pointer"
              >
                <ThumbsUp className="w-3.5 h-3.5 text-sky-700" />
                <span>Support Issue ({complaint.upvotes})</span>
              </button>
            </div>
          </div>

          {/* Initial AI Vision Analysis Report */}
          {complaint.aiAnalysis && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#0b1f3a] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                  <span>Initial Gemini Vision Intake Assessment</span>
                </span>
                <span className="font-mono font-semibold text-sky-700 tabular-nums">
                  {Math.round(complaint.aiAnalysis.confidence * 100)}% model est. ·{' '}
                  {complaint.aiAnalysis.urgency}
                </span>
              </div>
              <p className="text-slate-700">
                <strong className="text-[#0b1f3a]">Severity reasoning:</strong>{' '}
                {complaint.aiAnalysis.severityReasoning}
              </p>
              <p className="text-slate-700">
                <strong className="text-[#0b1f3a]">Visible damage:</strong>{' '}
                {complaint.aiAnalysis.visibleDamage}
              </p>
              <p className="text-slate-600">
                <strong className="text-[#0b1f3a]">Recommended action:</strong>{' '}
                {complaint.aiAnalysis.recommendedAction}
              </p>
            </div>
          )}

          {/* Authority & Admin Resolution / Dispatch Controls */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0b1f3a] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-sky-700" />
                <span>Authority & Administrator Actions</span>
              </h3>
              {!isStaff && (
                <button
                  type="button"
                  onClick={() => onOpenAuth('staff')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Authority / Admin Sign In</span>
                </button>
              )}
            </div>

            {isStaff ? (
              !canManageDepartment ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-950">
                  Assigned to <strong>{complaint.department}</strong>. Your account ({currentUser?.department}) has read-only access to tickets outside your assigned department.
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
                  {/* Quick Lifecycle Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    {['Submitted', 'AI Analyzed', 'Reopened'].includes(complaint.status) && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          handleWorkflowTransition({
                            status: 'Verified',
                            note: 'Submitted evidence verified by municipal officer.',
                          })
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg cursor-pointer"
                      >
                        Verify Evidence
                      </button>
                    )}

                    {complaint.assignmentAccepted === 'pending' &&
                      !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(complaint.status) && (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              handleWorkflowTransition({
                                status: 'Assigned',
                                assignmentAccepted: 'accepted',
                                note: 'Assignment accepted by department authority.',
                              })
                            }
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                          >
                            Accept Assignment
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowRejectBox((v) => !v)}
                            className="px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg cursor-pointer"
                          >
                            Reject with Reason
                          </button>
                        </>
                      )}

                    {!['In Progress', 'Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(
                      complaint.status
                    ) && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          handleWorkflowTransition({
                            status: 'In Progress',
                            assignmentAccepted: 'accepted',
                            assignedCrew,
                            note: staffNote.trim() || `Field crew (${assignedCrew}) started repair work.`,
                          })
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg cursor-pointer"
                      >
                        Start Repair (In Progress)
                      </button>
                    )}

                    {!['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(complaint.status) && (
                      <button
                        type="button"
                        onClick={() => setShowResolveBox((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded-lg cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5 text-sky-400" />
                        <span>Upload Repair Photo & Mark Resolved</span>
                      </button>
                    )}

                    {!['Closed', 'Rejected'].includes(complaint.status) && (
                      <button
                        type="button"
                        onClick={() => setShowRequestInfoBox((v) => !v)}
                        className="px-3 py-1.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-lg cursor-pointer"
                      >
                        Request Info
                      </button>
                    )}

                    {complaint.status === 'Citizen Verified' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          handleWorkflowTransition({
                            status: 'Closed',
                            note: `Verified repair archived and closed by ${currentUser?.name || 'Staff'}.`,
                          })
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg cursor-pointer"
                      >
                        Close Verified Ticket
                      </button>
                    )}
                  </div>

                  {/* Request Additional Info Box */}
                  {showRequestInfoBox && (
                    <div className="p-3 bg-white border border-amber-300 rounded-lg space-y-2">
                      <label className="block text-xs font-semibold text-amber-950">
                        Specify Additional Information Needed from Citizen
                      </label>
                      <input
                        type="text"
                        value={requestInfoText}
                        onChange={(e) => setRequestInfoText(e.target.value)}
                        placeholder="e.g., Please upload a wider angle photo or confirm nearest cross street landmark..."
                        className="w-full px-3 py-1.5 text-xs border border-amber-300 rounded-lg"
                      />
                      <button
                        type="button"
                        disabled={saving || requestInfoText.trim().length < 5}
                        onClick={() =>
                          handleWorkflowTransition({
                            requestInfo: true,
                            note: requestInfoText.trim(),
                          })
                        }
                        className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        Send Info Request
                      </button>
                    </div>
                  )}

                {/* Reject with Reason Box */}
                {showRejectBox && (
                  <div className="p-3 bg-white border border-red-200 rounded-lg space-y-2">
                    <label className="block text-xs font-semibold text-red-800">
                      Reason for Rejecting Assignment
                    </label>
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="e.g., Issue belongs to Water Supply Department rather than Road Maintenance..."
                      className="w-full px-3 py-1.5 text-xs border border-red-300 rounded-lg"
                    />
                    <button
                      type="button"
                      disabled={saving || rejectReason.trim().length < 5}
                      onClick={() =>
                        handleWorkflowTransition({
                          status: 'Rejected',
                          assignmentAccepted: 'rejected',
                          rejectionReason: rejectReason.trim(),
                          note: `Assignment rejected: ${rejectReason.trim()}`,
                        })
                      }
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      Confirm Rejection
                    </button>
                  </div>
                )}

                {/* Mandatory After-Repair Photo & Before/After AI Verification Upload */}
                {showResolveBox && (
                  <form
                    onSubmit={handleResolveSubmit}
                    noValidate
                    className="p-4 bg-white border border-sky-200 rounded-xl space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0b1f3a]">
                        Upload After-Repair Photo for Before-and-After Gemini Verification
                      </span>
                    </div>

                    <input
                      ref={afterFileRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleAfterFileChange}
                      className="hidden"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => afterFileRef.current?.click()}
                        className="px-3 py-1.5 text-xs font-semibold text-[#0b1f3a] border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
                      >
                        Upload Completion Photo
                      </button>
                      {SAMPLE_REPAIR_PHOTOS.map((sp) => (
                        <button
                          key={sp.label}
                          type="button"
                          onClick={() => {
                            setAfterPreview(sp.url);
                            setSampleAfterUrl(sp.url);
                            setAfterBase64(null);
                          }}
                          className={`px-2.5 py-1.5 text-xs rounded-lg border cursor-pointer ${
                            sampleAfterUrl === sp.url
                              ? 'border-sky-600 bg-sky-50 text-sky-900 font-semibold'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Demo: {sp.label}
                        </button>
                      ))}
                    </div>

                    {afterPreview && (
                      <img
                        src={afterPreview}
                        alt="After repair preview"
                        referrerPolicy="no-referrer"
                        className="w-full h-40 object-cover rounded-lg border border-slate-200"
                      />
                    )}

                    <input
                      type="text"
                      required
                      value={resolveNote}
                      onChange={(e) => setResolveNote(e.target.value)}
                      placeholder="Describe completed repair work (materials used, safety checks)..."
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />

                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={resolving || (!afterBase64 && !sampleAfterUrl)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 rounded-lg cursor-pointer"
                      >
                        {resolving ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Comparing Before & After with Gemini...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Verify & Mark Resolved</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowResolveBox(false)}
                        className="text-xs text-slate-600 px-2 py-1.5 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {/* Department / Crew Assignment Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Department {isAdmin ? '(Admin Override)' : '(Read-only)'}
                    </label>
                    <select
                      disabled={!isAdmin}
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                    >
                      {MUNICIPAL_DEPARTMENTS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Priority Severity
                    </label>
                    <select
                      value={severity}
                      onChange={(e) => setSeverity(e.target.value as IssueSeverity)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {ISSUE_SEVERITIES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Assigned Crew
                    </label>
                    <input
                      type="text"
                      value={assignedCrew}
                      onChange={(e) => setAssignedCrew(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={staffNote}
                    onChange={(e) => setStaffNote(e.target.value)}
                    placeholder="Add official assignment or inspection note..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  />
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      handleWorkflowTransition({
                        department: isAdmin ? department : undefined,
                        severity,
                        assignedCrew,
                        note: staffNote.trim() || undefined,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save Assignment</span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleDelete}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg disabled:opacity-60 cursor-pointer ${
                        confirmDelete ? 'bg-red-600 text-white' : 'text-red-700 hover:bg-red-50'
                      }`}
                    >
                      {deleting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>{deleting ? 'Deleting...' : confirmDelete ? 'Confirm Delete' : 'Delete'}</span>
                    </button>
                  )}
                </div>
              </div>
              )
            ) : (
              <p className="text-xs text-slate-500">
                Department assignment, crew dispatch, and completion photo uploads require Municipal Authority or Administrator sign-in.
              </p>
            )}
          </div>

          {/* Audit & Status Timeline */}
          <div className="border-t border-slate-200 pt-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0b1f3a] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-slate-500" />
              <span>Transparent Status Timeline ({complaint.updates.length})</span>
            </h3>

            <ol className="space-y-3">
              {complaint.updates.map((upd) => (
                <li key={upd.id} className="text-xs border-b border-slate-100 pb-3 last:border-b-0">
                  <div className="flex items-center justify-between gap-2 text-slate-500">
                    <span className="font-semibold text-[#0b1f3a]">
                      {upd.authorName}{' '}
                      <span className="font-normal text-slate-500">
                        · {upd.authorRole} · {localizeStatus(upd.status, language)}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums">{formatRelativeTime(upd.createdAt)}</span>
                  </div>
                  <p className="text-slate-700 mt-1 leading-relaxed">{upd.note}</p>
                </li>
              ))}
            </ol>

            {currentUser ? (
              <form onSubmit={handlePostComment} noValidate className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add an observation or status comment..."
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={saving || commentText.trim().length < 2}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 rounded-lg cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Post Note</span>
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                Sign in to post a citizen follow-up note →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
