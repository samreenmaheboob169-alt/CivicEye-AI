import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Briefcase,
  Camera,
  CheckCircle2,
  ClipboardList,
  Eye,
  Flame,
  Globe,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Plus,
  Settings2,
  ShieldCheck,
  Trophy,
  UserCircle2,
  X,
} from 'lucide-react';
import {
  fetchAnalytics,
  fetchAuthState,
  fetchComplaints,
  fetchHotspots,
  fetchLeaderboard,
  fetchNotifications,
  logoutAccount,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  setAuthToken,
  upvoteComplaint,
  verifyEmailToken,
} from './api';
import { AdminConsole } from './components/AdminConsole';
import { AnalyticsView } from './components/AnalyticsView';
import { AuthModal } from './components/AuthModal';
import { AuthorityWorkbench } from './components/AuthorityWorkbench';
import { CitizenProfileView } from './components/CitizenProfileView';
import { CivicHeroView } from './components/CivicHeroView';
import { ComplaintDetailDrawer } from './components/ComplaintDetailDrawer';
import { ComplaintsRegistry } from './components/ComplaintsRegistry';
import { HotspotsView } from './components/HotspotsView';
import { LiveIssueMap } from './components/LiveIssueMap';
import { NotificationsView } from './components/NotificationsView';
import { OverviewDashboard } from './components/OverviewDashboard';
import { ReportIssueView } from './components/ReportIssueView';
import { getTranslations } from './i18n';
import type {
  AnalyticsSummary,
  AppLanguage,
  Complaint,
  HotspotZone,
  LeaderboardEntry,
  NotificationItem,
  PublicUser,
} from './types';

type ActiveTab =
  | 'overview'
  | 'report'
  | 'map'
  | 'hotspots'
  | 'complaints'
  | 'rewards'
  | 'analytics'
  | 'authority'
  | 'admin'
  | 'profile'
  | 'notifications';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [language, setLanguage] = useState<AppLanguage>('en');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Domain state
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [hotspots, setHotspots] = useState<HotspotZone[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Selection & auth
  const [selectedComplaint, setSelectedComplaint] = useState<Complaint | null>(null);
  const [openResolveOnDrawer, setOpenResolveOnDrawer] = useState(false);
  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [adminClaimRequired, setAdminClaimRequired] = useState(false);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [emailProvider, setEmailProvider] = useState<'smtp' | 'resend' | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'staff' | 'reset'>('login');
  const [authResetToken, setAuthResetToken] = useState<string | null>(null);

  // Google Maps Demo Quota Defense banner state
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  // Global feedback toast for auth, upvote, delete, and notification actions
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const t = getTranslations(language);

  const refreshAllData = useCallback(async () => {
    try {
      const [items, stats, zones, board, alerts, authState] = await Promise.all([
        fetchComplaints(),
        fetchAnalytics(),
        fetchHotspots(),
        fetchLeaderboard(),
        fetchNotifications(),
        fetchAuthState(),
      ]);
      setComplaints(items);
      setSelectedComplaint((prev) =>
        prev ? items.find((c) => c.id === prev.id) || prev : null
      );
      setAnalytics(stats);
      setHotspots(zones);
      setLeaderboard(board);
      setNotifications(alerts);
      setCurrentUser(authState.user);
      setAdminClaimRequired(authState.adminClaimRequired);
      setEmailConfigured(authState.emailConfigured);
      setEmailProvider(authState.emailProvider);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load municipal data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAllData();
  }, [refreshAllData]);

  // Handle ?verifyToken= and ?resetToken= URL callbacks from verification / password reset emails
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get('verifyToken');
    const resetToken = params.get('resetToken');

    if (verifyToken) {
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, document.title, cleanUrl);
      verifyEmailToken(verifyToken)
        .then((res) => {
          setAuthToken(res.token);
          setCurrentUser(res.user);
          showToast('success', `Email verified for ${res.user.email}. Welcome to CivicEye AI!`);
          void refreshAllData();
        })
        .catch((err) => {
          showToast(
            'error',
            err instanceof Error ? err.message : 'Email verification link is invalid or expired.'
          );
        });
    } else if (resetToken) {
      setAuthResetToken(resetToken);
      setAuthModalMode('reset');
      setAuthModalOpen(true);
    }
  }, [refreshAllData, showToast]);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const overdueCount = complaints.filter((c) => c.isOverdue).length;

  const handleUpvote = async (id: string) => {
    try {
      const res = await upvoteComplaint(id, false);
      setComplaints((prev) => prev.map((c) => (c.id === id ? res.complaint : c)));
      setSelectedComplaint((prev) => (prev?.id === id ? res.complaint : prev));
      if (res.alreadySupported) {
        showToast('success', `You have already supported ${id}.`);
      } else {
        showToast(
          'success',
          `Support recorded for ${id}${
            res.pointsAwarded > 0 ? ` (+${res.pointsAwarded} Civic Hero pts)` : ''
          }.`
        );
      }
      if (res.pointsAwarded > 0) {
        refreshAllData();
      }
    } catch (err) {
      const apiErr = err as Error & { status?: number };
      if (apiErr?.status === 401) {
        showToast('error', 'Please sign in to support or upvote complaints.');
        handleOpenAuth('login');
        return;
      }
      showToast('error', err instanceof Error ? err.message : 'Unable to record support right now.');
    }
  };

  const handleComplaintCreated = (created: Complaint, pointsAwarded = 0) => {
    setComplaints((prev) => [created, ...prev]);
    showToast(
      'success',
      `Complaint ${created.id} saved and routed to ${created.department}${
        pointsAwarded > 0 ? ` (+${pointsAwarded} Civic Hero pts)` : ''
      }.`
    );
    refreshAllData();
  };

  const handleSupportedExisting = (updated: Complaint) => {
    setComplaints((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setSelectedComplaint(updated);
    refreshAllData();
  };

  const handleComplaintUpdated = (updated: Complaint) => {
    setComplaints((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setSelectedComplaint(updated);
    refreshAllData();
  };

  const handleComplaintDeleted = (id: string) => {
    setComplaints((prev) => prev.filter((c) => c.id !== id));
    setSelectedComplaint(null);
    showToast('success', `Complaint ${id} permanently deleted.`);
    refreshAllData();
  };

  const handleMarkRead = async (id: string) => {
    try {
      await markNotificationAsRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not update notification status.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsAsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      showToast('success', 'All notifications marked as read.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not mark notifications as read.');
    }
  };

  const handleOpenAuth = (mode: 'login' | 'register' | 'staff' | 'reset' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const clearResetTokenUrl = () => {
    const params = new URLSearchParams(window.location.search);
    if (params.has('resetToken')) {
      params.delete('resetToken');
      const qs = params.toString();
      window.history.replaceState(
        {},
        document.title,
        `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`
      );
    }
    setAuthResetToken(null);
  };

  const handleSignOut = async () => {
    try {
      await logoutAccount();
    } catch {
      // Clear local session state even if network call fails
    }
    setAuthToken(null);
    setCurrentUser(null);
    if (activeTab === 'admin' || activeTab === 'authority') {
      setActiveTab('overview');
    }
    showToast('success', 'Signed out cleanly.');
  };

  const tabMeta: Record<ActiveTab, { label: string; title: string; subtitle: string }> = {
    overview: { label: t.navOverview, title: t.overviewTitle, subtitle: t.overviewSubtitle },
    report: { label: t.navReport, title: t.reportTitle, subtitle: t.reportSubtitle },
    map: { label: t.navMap, title: t.mapTitle, subtitle: t.mapSubtitle },
    hotspots: { label: t.navHotspots, title: t.hotspotsTitle, subtitle: t.hotspotsSubtitle },
    complaints: { label: t.navComplaints, title: t.complaintsTitle, subtitle: t.complaintsSubtitle },
    rewards: { label: t.navRewards, title: t.rewardsTitle, subtitle: t.rewardsSubtitle },
    analytics: { label: t.navAnalytics, title: t.analyticsTitle, subtitle: t.analyticsSubtitle },
    authority: { label: t.navAuthority, title: t.authorityTitle, subtitle: t.authoritySubtitle },
    admin: { label: t.navAdmin, title: t.adminTitle, subtitle: t.adminSubtitle },
    profile: { label: t.navProfile, title: t.profileTitle, subtitle: t.profileSubtitle },
    notifications: {
      label: t.navNotifications,
      title: t.notificationsTitle,
      subtitle: t.notificationsSubtitle,
    },
  };

  const publicNavItems: {
    id: ActiveTab;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    { id: 'overview', label: t.navOverview, icon: LayoutDashboard },
    { id: 'report', label: t.navReport, icon: Camera },
    { id: 'map', label: t.navMap, icon: MapIcon },
    { id: 'hotspots', label: t.navHotspots, icon: Flame, count: hotspots.length },
    { id: 'complaints', label: t.navComplaints, icon: ClipboardList, count: complaints.length },
    { id: 'rewards', label: t.navRewards, icon: Trophy },
    { id: 'analytics', label: t.navAnalytics, icon: BarChart3 },
    { id: 'notifications', label: t.navNotifications, icon: Bell, count: unreadCount },
  ];

  const roleNavItems: {
    id: ActiveTab;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }[] = [
    { id: 'profile', label: t.navProfile, icon: UserCircle2 },
    { id: 'authority', label: t.navAuthority, icon: Briefcase, count: overdueCount },
    { id: 'admin', label: t.navAdmin, icon: Settings2 },
  ];

  const handleNavClick = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const renderSidebarNav = () => (
    <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto" aria-label="Primary navigation">
      <div className="space-y-1">
        {publicNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-sky-500/20 text-white'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-400' : 'text-slate-400'}`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    item.id === 'notifications' && unreadCount > 0
                      ? 'text-sky-300 font-semibold'
                      : 'text-slate-400'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="pt-3 border-t border-white/10 space-y-1">
        <p className="px-3.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Role Workspaces
        </p>
        {roleNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-sky-500/20 text-white'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-400' : 'text-slate-400'}`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && item.id === 'authority' && (
                <span className="font-mono text-xs font-semibold text-amber-300 tabular-nums">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );

  const renderSidebarFooter = () => (
    <div className="p-4 border-t border-white/10 space-y-3">
      {currentUser ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
              {currentUser.role === 'admin' || currentUser.role === 'authority' ? (
                <ShieldCheck className="w-4 h-4 text-sky-400" />
              ) : (
                <UserCircle2 className="w-4 h-4 text-slate-300" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white truncate">{currentUser.name}</p>
              <p className="text-[11px] text-slate-400 truncate">
                {currentUser.role === 'admin'
                  ? 'Administrator'
                  : currentUser.role === 'authority'
                    ? currentUser.department || 'Municipal Authority'
                    : `Citizen · ${currentUser.points} pts`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              void handleSignOut();
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t.signOut}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              handleOpenAuth('staff');
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0b1f3a] bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Authority / Admin</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              handleOpenAuth('login');
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white bg-white/10 hover:bg-white/15 rounded-lg transition-colors cursor-pointer"
          >
            <span>Citizen {t.signIn}</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f6f9] text-slate-900">
      {/* Required Google Maps Platform Demo Key Quota Banner */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar Navigation — Dark Navy Blue */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-[#0b1f3a] text-white shrink-0 border-r border-[#122d52]">
          <div className="h-16 px-5 flex items-center gap-2.5 border-b border-white/10">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center shrink-0">
              <Eye className="w-4 h-4 text-sky-400" />
            </div>
            <span className="font-display font-bold text-base tracking-tight whitespace-nowrap">
              {t.brand}
            </span>
          </div>

          {renderSidebarNav()}
          {renderSidebarFooter()}
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden flex bg-[#071426]/60"
            onClick={() => setMobileMenuOpen(false)}
          >
            <aside
              className="w-72 bg-[#0b1f3a] text-white h-full flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center shrink-0">
                    <Eye className="w-4 h-4 text-sky-400" />
                  </div>
                  <span className="font-display font-bold text-base">{t.brand}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-2 text-slate-300 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {renderSidebarNav()}
              {renderSidebarFooter()}
            </aside>
          </div>
        )}

        {/* Main Viewport Column */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Top Bar: Breadcrumb Left, Language Toggle + Primary CTA Right */}
          <header className="h-16 bg-white border-b border-slate-200 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-[#0b1f3a] rounded-lg cursor-pointer shrink-0"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="hidden sm:inline text-slate-400 font-medium whitespace-nowrap">
                  {t.brand}
                </span>
                <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
                <span className="font-semibold text-[#0b1f3a] truncate">
                  {tabMeta[activeTab].label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {/* Bilingual English / Kannada Switch */}
              <div
                className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg text-xs"
                role="group"
                aria-label="Language switch"
              >
                <Globe className="w-3.5 h-3.5 text-slate-500 ml-1.5 mr-1 hidden sm:inline" />
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    language === 'en' ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('kn')}
                  className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    language === 'kn' ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
                  }`}
                >
                  ಕನ್ನಡ
                </button>
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('notifications')}
                aria-label="Open notifications"
                className="relative p-2 text-slate-600 hover:text-[#0b1f3a] hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-sky-600" />
                )}
              </button>

              {currentUser ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('profile')}
                  className="hidden md:inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0b1f3a] whitespace-nowrap cursor-pointer"
                >
                  <span>{currentUser.name}</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-[#0b1f3a] font-semibold capitalize">
                    {currentUser.role}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleOpenAuth('login')}
                  className="hidden sm:inline-flex text-xs font-semibold text-slate-600 hover:text-[#0b1f3a] whitespace-nowrap cursor-pointer"
                >
                  {t.signIn}
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('report')}
                className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden sm:inline">{t.reportCta}</span>
                <span className="sm:hidden">Report</span>
              </button>
            </div>
          </header>

          {/* Main Workspace Content */}
          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#0b1f3a]">
                  {tabMeta[activeTab].title}
                </h1>
                <p className="text-sm text-slate-500 mt-0.5">{tabMeta[activeTab].subtitle}</p>
              </div>
            </div>

            {toast && (
              <div
                role={toast.type === 'error' ? 'alert' : 'status'}
                className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
                  toast.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {toast.type === 'error' ? (
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  )}
                  <span className="truncate">{toast.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setToast(null)}
                  aria-label="Dismiss notification"
                  className="text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {loadError && (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-4">
                <span>{loadError}</span>
                <button
                  type="button"
                  onClick={refreshAllData}
                  className="text-xs font-semibold underline whitespace-nowrap cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            {activeTab === 'overview' && (
              <OverviewDashboard
                complaints={complaints}
                analytics={analytics}
                language={language}
                loading={loading}
                onSelectComplaint={setSelectedComplaint}
                onUpvote={handleUpvote}
                onNavigate={(tab) => setActiveTab(tab)}
              />
            )}

            {activeTab === 'report' && (
              <ReportIssueView
                currentUser={currentUser}
                language={language}
                mapsQuotaExceeded={mapsQuotaExceeded}
                onComplaintCreated={handleComplaintCreated}
                onSupportedExisting={handleSupportedExisting}
                onInspectTicket={setSelectedComplaint}
                onOpenAuth={handleOpenAuth}
              />
            )}

            {activeTab === 'map' && (
              <LiveIssueMap
                complaints={complaints}
                language={language}
                mapsQuotaExceeded={mapsQuotaExceeded}
                onSelectComplaint={setSelectedComplaint}
                onRefresh={refreshAllData}
              />
            )}

            {activeTab === 'hotspots' && (
              <HotspotsView
                hotspots={hotspots}
                complaints={complaints}
                language={language}
                mapsQuotaExceeded={mapsQuotaExceeded}
                onSelectComplaint={setSelectedComplaint}
              />
            )}

            {activeTab === 'complaints' && (
              <ComplaintsRegistry
                complaints={complaints}
                language={language}
                loading={loading}
                onSelectComplaint={setSelectedComplaint}
                onUpvote={handleUpvote}
                onCreateNew={() => setActiveTab('report')}
              />
            )}

            {activeTab === 'rewards' && (
              <CivicHeroView
                leaderboard={leaderboard}
                currentUser={currentUser}
                onOpenAuth={handleOpenAuth}
                onNavigateReport={() => setActiveTab('report')}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsView analytics={analytics} loading={loading} />
            )}

            {activeTab === 'authority' && (
              <AuthorityWorkbench
                complaints={complaints}
                currentUser={currentUser}
                language={language}
                onSelectComplaint={(complaint, options) => {
                  setOpenResolveOnDrawer(Boolean(options?.openResolve));
                  setSelectedComplaint(complaint);
                }}
                onComplaintUpdated={handleComplaintUpdated}
                onOpenAuth={handleOpenAuth}
              />
            )}

            {activeTab === 'admin' && (
              <AdminConsole
                complaints={complaints}
                currentUser={currentUser}
                language={language}
                onSelectComplaint={setSelectedComplaint}
                onComplaintUpdated={handleComplaintUpdated}
                onOpenAuth={handleOpenAuth}
              />
            )}

            {activeTab === 'profile' && (
              <CitizenProfileView
                currentUser={currentUser}
                complaints={complaints}
                language={language}
                onSelectComplaint={setSelectedComplaint}
                onOpenAuth={handleOpenAuth}
                onNavigateReport={() => setActiveTab('report')}
              />
            )}

            {activeTab === 'notifications' && (
              <NotificationsView
                notifications={notifications}
                complaints={complaints}
                emailConfigured={emailConfigured}
                emailProvider={emailProvider}
                onMarkRead={handleMarkRead}
                onMarkAllRead={handleMarkAllRead}
                onOpenComplaint={setSelectedComplaint}
              />
            )}
          </main>
        </div>
      </div>

      {/* Slide-over Ticket Inspection, Before-and-After Verification & Resolution Drawer */}
      <ComplaintDetailDrawer
        complaint={selectedComplaint}
        currentUser={currentUser}
        language={language}
        openResolveOnOpen={openResolveOnDrawer}
        onClose={() => {
          setSelectedComplaint(null);
          setOpenResolveOnDrawer(false);
        }}
        onUpdated={handleComplaintUpdated}
        onDeleted={handleComplaintDeleted}
        onUpvote={handleUpvote}
        onOpenAuth={handleOpenAuth}
      />

      {/* 3-Role Sign In / Citizen Registration / Authority & Admin Access Modal */}
      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        initialResetToken={authResetToken}
        adminClaimRequired={adminClaimRequired}
        emailConfigured={emailConfigured}
        onClose={() => {
          setAuthModalOpen(false);
          clearResetTokenUrl();
        }}
        onResetComplete={clearResetTokenUrl}
        onAuthenticated={(user, notice) => {
          setCurrentUser(user);
          if (user.role === 'admin') {
            setActiveTab('admin');
          } else if (user.role === 'authority') {
            setActiveTab('authority');
          } else if (activeTab !== 'report') {
            setActiveTab('profile');
          }
          showToast(
            'success',
            notice ||
              `Signed in as ${user.name} (${
                user.role === 'admin'
                  ? 'Administrator'
                  : user.role === 'authority'
                    ? user.department || 'Municipal Authority'
                    : 'Citizen'
              }).`
          );
          refreshAllData();
        }}
      />
    </div>
  );
}
