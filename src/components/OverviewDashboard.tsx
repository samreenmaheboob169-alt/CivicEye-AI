import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Flame,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  ThumbsUp,
  Trophy,
} from 'lucide-react';
import { fetchAIDispatchBrief } from '../api';
import type { AnalyticsSummary, AppLanguage, Complaint } from '../types';
import {
  formatDeadlineRemaining,
  formatRelativeTime,
  IssuePhoto,
  SeverityLabel,
  StatusLabel,
} from './CivicBadges';
import { SpeakAnnouncementButton } from './VoiceInputButton';

interface OverviewDashboardProps {
  complaints: Complaint[];
  analytics: AnalyticsSummary | null;
  language: AppLanguage;
  loading: boolean;
  onSelectComplaint: (complaint: Complaint) => void;
  onUpvote: (id: string) => void;
  onNavigate: (tab: 'report' | 'map' | 'hotspots' | 'complaints' | 'rewards' | 'analytics') => void;
}

export function OverviewDashboard({
  complaints,
  analytics,
  language,
  loading,
  onSelectComplaint,
  onUpvote,
  onNavigate,
}: OverviewDashboardProps) {
  const [brief, setBrief] = useState<{
    headline: string;
    priorityActions: string[];
    resourceNote: string;
  } | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  const handleGenerateBrief = async () => {
    setBriefLoading(true);
    setBriefError(null);
    try {
      const result = await fetchAIDispatchBrief(language);
      setBrief(result);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Unable to generate dispatch brief.');
    } finally {
      setBriefLoading(false);
    }
  };

  const resolvedTotal = (analytics?.resolved ?? 0) + (analytics?.verifiedOrClosed ?? 0);
  const resolvedRate =
    analytics && analytics.total > 0 ? Math.round((resolvedTotal / analytics.total) * 100) : 0;

  const priorityQueue = [...complaints]
    .filter((c) => !['Closed', 'Rejected'].includes(c.status))
    .sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      const rank: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
      if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
      return b.upvotes - a.upvotes;
    })
    .slice(0, 6);

  const beforeAfterShowcases = complaints.filter((c) => Boolean(c.afterImageUrl)).slice(0, 2);

  return (
    <div className="space-y-6">
      {/* KPI Metric Strip */}
      <section aria-label="Key civic metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Total Reports</span>
            <Sparkles className="w-4 h-4 text-sky-600" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold text-[#0b1f3a] tabular-nums">
              {loading ? '—' : (analytics?.total ?? complaints.length)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {analytics?.aiAnalyzedCount ?? 0} Gemini analyzed
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Critical & Overdue</span>
            <AlertTriangle className="w-4 h-4 text-red-600" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold text-red-700 tabular-nums">
              {loading ? '—' : (analytics?.criticalOpen ?? 0)}
            </span>
            <span className="text-xs font-semibold text-red-700 tabular-nums">
              {analytics?.overdueCount ?? 0} past SLA deadline
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Active Dispatch Queue</span>
            <Clock className="w-4 h-4 text-amber-600" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold text-amber-700 tabular-nums">
              {loading ? '—' : (analytics?.open ?? 0)}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {analytics?.inProgress ?? 0} crews on-site
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Verified Resolution Rate</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="font-mono text-3xl font-semibold text-emerald-700 tabular-nums">
              {loading ? '—' : `${resolvedRate}%`}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {analytics?.beforeAfterVerifiedCount ?? 0} Before/After AI
            </span>
          </div>
        </div>
      </section>

      {/* Bilingual AI Dispatch Brief */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#0b1f3a]">
              {language === 'kn' ? 'Gemini AI ನಗರಪಾಲಿಕೆ ದೈನಂದಿನ ಸಾರಾಂಶ' : 'Municipal AI Dispatch Brief'}
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              {language === 'kn'
                ? 'ಸಕ್ರಿಯ ದೂರುಗಳು ಮತ್ತು ವಿಳಂಬಿತ ಗಡುವುಗಳನ್ನು ಆಧರಿಸಿ ಕನ್ನಡದಲ್ಲಿ ಆದ್ಯತೆಯ ಕಾರ್ಯಪಟ್ಟಿ ಪಡೆಯಿರಿ.'
                : 'Synthesize active tickets and overdue SLA hazards into prioritized crew dispatch actions.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {brief && (
              <SpeakAnnouncementButton
                language={language}
                text={`${brief.headline} ${brief.priorityActions.join('. ')}`}
              />
            )}
            <button
              type="button"
              onClick={handleGenerateBrief}
              disabled={briefLoading}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {briefLoading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-sky-400" />
              )}
              <span>{brief ? 'Refresh AI Brief' : 'Generate AI Brief'}</span>
            </button>
          </div>
        </div>

        {briefError && (
          <p className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {briefError}
          </p>
        )}

        {brief && (
          <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
            <p className="text-sm font-medium text-[#0b1f3a]">{brief.headline}</p>
            <ol className="space-y-1.5 text-sm text-slate-700 list-decimal list-inside">
              {brief.priorityActions.map((action, idx) => (
                <li key={idx} className="leading-relaxed">
                  {action}
                </li>
              ))}
            </ol>
            <p className="text-xs text-slate-500 pt-1">
              Resource allocation:{' '}
              <span className="text-slate-700 font-medium">{brief.resourceNote}</span>
            </p>
          </div>
        )}
      </section>

      {/* Main Split: Priority Dispatch Table + Before-After Spotlight */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#0b1f3a]">Priority Operations Queue</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Overdue SLA tickets and critical hazards ranked first
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('complaints')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap cursor-pointer"
            >
              <span>View all tickets</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Mobile Card Stack for Priority Operations Queue */}
          <div className="md:hidden divide-y divide-slate-100">
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="p-4">
                  <div className="h-12 bg-slate-100 rounded animate-pulse" />
                </div>
              ))
            ) : (
              priorityQueue.map((item) => (
                <div
                  key={item.id}
                  onClick={() => onSelectComplaint(item)}
                  className="p-4 space-y-2 hover:bg-slate-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-600">{item.id}</span>
                    <SeverityLabel severity={item.severity} />
                  </div>
                  <p className="text-sm font-semibold text-[#0b1f3a] line-clamp-2">{item.title}</p>
                  <p className="text-xs text-slate-500">
                    {item.department} · {item.location.district.split('(')[0].trim()}
                  </p>
                  <div className="flex items-center justify-between pt-1">
                    <StatusLabel status={item.status} language={language} />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpvote(item.id);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md tabular-nums cursor-pointer"
                    >
                      <ThumbsUp className="w-3 h-3" />
                      <span>{item.upvotes}</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pl-4 pr-2">Ticket</th>
                  <th className="py-2.5 px-2.5">Issue, Department & SLA</th>
                  <th className="py-2.5 px-2.5">Severity</th>
                  <th className="py-2.5 px-2.5">Status</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">Support</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={5} className="px-4 py-4">
                        <div className="h-4 bg-slate-100 rounded w-full animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : (
                  priorityQueue.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => onSelectComplaint(item)}
                      className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                    >
                      <td className="py-3 pl-4 pr-2 font-mono text-xs font-medium text-slate-600 whitespace-nowrap tabular-nums">
                        {item.id}
                      </td>
                      <td className="py-3 px-2.5 min-w-[180px] max-w-[280px]">
                        <div className="font-medium text-[#0b1f3a] line-clamp-1">{item.title}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{item.department}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.location.district.split('(')[0].trim()}</span>
                          {item.isOverdue ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-red-700 font-semibold tabular-nums">
                                {formatDeadlineRemaining(item.deadlineAt, true)}
                              </span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatRelativeTime(item.createdAt)}</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <SeverityLabel severity={item.severity} />
                      </td>
                      <td className="py-3 px-2.5 whitespace-nowrap">
                        <StatusLabel status={item.status} language={language} />
                      </td>
                      <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpvote(item.id);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-sky-700 hover:bg-sky-50 border border-slate-200 rounded-md tabular-nums cursor-pointer"
                        >
                          <ThumbsUp className="w-3 h-3" />
                          <span>{item.upvotes}</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Rail: Before-and-After AI Showcase + Quick Modules */}
        <aside className="xl:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#0b1f3a] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <span>Before-and-After AI Verified</span>
              </h2>
              <span className="text-xs text-slate-500">Click to compare</span>
            </div>

            <div className="space-y-4 divide-y divide-slate-100">
              {beforeAfterShowcases.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectComplaint(item)}
                  className={`w-full text-left space-y-2 group cursor-pointer ${idx > 0 ? 'pt-4' : ''}`}
                >
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg overflow-hidden border border-slate-200 h-20 relative">
                      <IssuePhoto
                        src={item.imageUrl}
                        alt="Before repair"
                        category={item.category}
                        className="w-full h-full"
                      />
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 text-[10px] font-semibold bg-black/70 text-white rounded">
                        Before
                      </span>
                    </div>
                    <div className="rounded-lg overflow-hidden border border-emerald-200 h-20 relative">
                      <IssuePhoto
                        src={item.afterImageUrl}
                        alt="After repair"
                        category={item.category}
                        className="w-full h-full"
                      />
                      <span className="absolute bottom-1 left-1 px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-800/85 text-white rounded">
                        After
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-slate-500">{item.id}</span>
                      <StatusLabel status={item.status} language={language} />
                    </div>
                    <p className="text-xs font-semibold text-[#0b1f3a] group-hover:text-sky-700 line-clamp-1 mt-0.5">
                      {item.title}
                    </p>
                    {item.beforeAfterVerification && (
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        Gemini repair est.{' '}
                        {Math.round(item.beforeAfterVerification.resolutionConfidence * 100)}%
                      </p>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#0b1f3a] text-white rounded-xl p-5 space-y-3">
            <h3 className="text-base font-semibold">Intelligent Civic Tools</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Report issues by photo or Kannada/English voice, inspect recurring spatial hotspots, and earn Civic Hero badges.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('report')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0b1f3a] bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>AI Vision Report</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('hotspots')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>Hotspots</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('rewards')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 rounded-lg cursor-pointer"
              >
                <Trophy className="w-3.5 h-3.5 text-emerald-400" />
                <span>Civic Hero</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
