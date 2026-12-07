import {
  Award,
  Camera,
  CheckCircle2,
  CopyCheck,
  Medal,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserPlus,
} from 'lucide-react';
import type { LeaderboardEntry, PublicUser } from '../types';

interface CivicHeroViewProps {
  leaderboard: LeaderboardEntry[];
  currentUser: PublicUser | null;
  onOpenAuth: (mode?: 'login' | 'register' | 'staff') => void;
  onNavigateReport: () => void;
}

const POINT_RULES = [
  {
    icon: Camera,
    title: 'Submit Valid Infrastructure Issue',
    points: '+25 pts',
    detail: 'Awarded when a registered citizen files a verified public infrastructure report.',
  },
  {
    icon: Sparkles,
    title: 'Include AI-Verified Field Photo',
    points: '+15 pts',
    detail: 'Bonus for attaching clear photographic evidence confirmed by Gemini Vision triage.',
  },
  {
    icon: CopyCheck,
    title: 'Prevent Duplicate Report',
    points: '+15 pts',
    detail: 'Earned when supporting a nearby existing complaint instead of filing a duplicate.',
  },
  {
    icon: CheckCircle2,
    title: 'Verify Completed Repair',
    points: '+20 pts',
    detail: 'Earned by inspecting After-Repair photos and rating municipal resolution quality.',
  },
];

const BADGE_CRITERIA = [
  {
    name: 'Civic Scout',
    requirement: 'First valid report submitted',
  },
  {
    name: 'Verified Contributor',
    requirement: '50+ verified Civic Hero points',
  },
  {
    name: 'Duplicate Buster',
    requirement: 'Supported an existing complaint to keep queues clean',
  },
  {
    name: 'Quality Auditor',
    requirement: 'Verified a completed municipal repair',
  },
  {
    name: 'Civic Hero Gold',
    requirement: '150+ verified contribution points',
  },
];

export function CivicHeroView({
  leaderboard,
  currentUser,
  onOpenAuth,
  onNavigateReport,
}: CivicHeroViewProps) {
  const monthlyTop = [...leaderboard]
    .sort((a, b) => b.monthlyPoints - a.monthlyPoints)
    .slice(0, 3);

  const userRank = currentUser
    ? leaderboard.find((e) => e.userId === currentUser.id)?.rank ?? null
    : null;

  return (
    <div className="space-y-6">
      {/* Personal Civic Hero Standing Banner */}
      <section className="bg-[#0b1f3a] text-white rounded-xl p-6 border border-[#122d52] flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        {currentUser ? (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                <Trophy className="w-4 h-4" />
                <span>Your Civic Hero Standing</span>
              </div>
              <h2 className="text-xl font-bold tracking-tight">
                {currentUser.name}
                {userRank && (
                  <span className="ml-2.5 text-sm font-mono text-sky-300 tabular-nums">
                    Rank #{userRank}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-300">
                {currentUser.ward || currentUser.department || 'Bengaluru Civic Network'} ·{' '}
                {currentUser.verifiedContributions} verified contributions
              </p>
              {currentUser.badges.length > 0 && (
                <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-amber-300">
                  {currentUser.badges.map((badge) => (
                    <span key={badge} className="inline-flex items-center gap-1 font-medium">
                      <Award className="w-3.5 h-3.5" />
                      {badge}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-6 shrink-0">
              <div>
                <p className="text-xs text-slate-400">Total Points</p>
                <p className="text-3xl font-bold font-mono tabular-nums text-white">
                  {currentUser.points}
                </p>
              </div>
              <div className="pl-6 border-l border-white/15">
                <p className="text-xs text-slate-400">This Month</p>
                <p className="text-3xl font-bold font-mono tabular-nums text-sky-300">
                  +{currentUser.monthlyPoints}
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateReport}
                className="px-4 py-2.5 text-xs font-semibold text-[#0b1f3a] bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Report & Earn Points
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                <Trophy className="w-4 h-4" />
                <span>Civic Hero Rewards Program</span>
              </div>
              <h2 className="text-lg font-bold">
                Register as a Citizen to Track Verified Impact & Unlock Badges
              </h2>
              <p className="text-xs text-slate-300 max-w-2xl">
                Every verified infrastructure report, field photograph, duplicate prevention vote, and repair confirmation earns anti-abuse protected points toward the monthly municipal leaderboard.
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#0b1f3a] bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Register Citizen Account</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-4 py-2.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 rounded-lg transition-colors cursor-pointer"
              >
                Sign In
              </button>
            </div>
          </>
        )}
      </section>

      {/* Monthly Top Contributors */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-[#0b1f3a]">Monthly Top Contributors</h2>
          <span className="text-xs text-slate-500">Current billing cycle verified points</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {monthlyTop.map((entry, idx) => (
            <div
              key={entry.userId}
              className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-sky-700">
                    #{idx + 1} Monthly Leader
                  </span>
                  <h3 className="text-base font-bold text-[#0b1f3a] mt-0.5">{entry.name}</h3>
                  <p className="text-xs text-slate-500">{entry.ward}</p>
                </div>
                <Medal
                  className={`w-6 h-6 shrink-0 ${
                    idx === 0
                      ? 'text-amber-500'
                      : idx === 1
                        ? 'text-slate-400'
                        : 'text-amber-700'
                  }`}
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-end justify-between">
                <div>
                  <p className="text-[11px] text-slate-500">Monthly Points</p>
                  <p className="text-2xl font-bold font-mono text-[#0b1f3a] tabular-nums">
                    +{entry.monthlyPoints}
                  </p>
                </div>
                <div className="text-right text-xs text-slate-500 tabular-nums">
                  <p className="font-semibold text-slate-700">{entry.points} total pts</p>
                  <p>{entry.verifiedContributions} verified actions</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Full Leaderboard + Scoring Rules */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#0b1f3a]">Citywide Civic Hero Leaderboard</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ranked by cumulative verified contributions across Bengaluru wards
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {leaderboard.length} citizens
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pl-5 pr-3">Rank</th>
                  <th className="py-2.5 px-3">Citizen & Ward</th>
                  <th className="py-2.5 px-3">Earned Badges</th>
                  <th className="py-2.5 px-3 text-right">Verified</th>
                  <th className="py-2.5 px-3 text-right">Monthly</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Total Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leaderboard.map((entry) => {
                  const isMe = currentUser?.id === entry.userId;
                  return (
                    <tr
                      key={entry.userId}
                      className={isMe ? 'bg-sky-50/60' : 'hover:bg-slate-50/70'}
                    >
                      <td className="py-3 pl-5 pr-3 font-mono text-xs font-bold text-[#0b1f3a] tabular-nums">
                        #{entry.rank}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[#0b1f3a]">
                          {entry.name}
                          {isMe && (
                            <span className="ml-2 text-xs font-medium text-sky-700">(You)</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">{entry.ward}</div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {entry.badges.length > 0 ? entry.badges.join(' · ') : 'New Member'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {entry.verifiedContributions}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs font-semibold text-sky-700 tabular-nums">
                        +{entry.monthlyPoints}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right font-mono text-sm font-bold text-[#0b1f3a] tabular-nums">
                        {entry.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="xl:col-span-4 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#0b1f3a]">How Points Are Earned</h2>
            <div className="space-y-3.5">
              {POINT_RULES.map((rule) => {
                const Icon = rule.icon;
                return (
                  <div key={rule.title} className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[#0b1f3a]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#0b1f3a]">{rule.title}</p>
                        <span className="font-mono text-xs font-bold text-emerald-700 shrink-0 tabular-nums">
                          {rule.points}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{rule.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-start gap-2 text-xs text-slate-600">
              <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
              <span>
                <strong>Anti-abuse validation:</strong> Duplicate support votes are tracked per user ID so each citizen earns support points once per complaint, and non-civic photos are rejected before scoring.
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#0b1f3a]">Unlockable Badges</h3>
            <ul className="divide-y divide-slate-100 text-xs">
              {BADGE_CRITERIA.map((b) => (
                <li key={b.name} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#0b1f3a]">{b.name}</span>
                  <span className="text-slate-500 text-right">{b.requirement}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
