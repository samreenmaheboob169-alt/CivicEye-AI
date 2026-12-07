import { useState } from 'react';
import { AlertTriangle, Bell, Check, CheckCheck, CheckCircle2, Info, Mail, Wrench } from 'lucide-react';
import type { Complaint, NotificationItem } from '../types';
import { formatRelativeTime } from './CivicBadges';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  complaints: Complaint[];
  emailConfigured?: boolean;
  emailProvider?: 'smtp' | 'resend' | null;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenComplaint: (complaint: Complaint) => void;
}

export function NotificationsView({
  notifications,
  complaints,
  emailConfigured = false,
  emailProvider = null,
  onMarkRead,
  onMarkAllRead,
  onOpenComplaint,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const unreadCount = notifications.filter((n) => !n.read).length;
  const visible = filter === 'unread' ? notifications.filter((n) => !n.read) : notifications;

  const renderIcon = (sev: NotificationItem['severity']) => {
    switch (sev) {
      case 'critical':
        return <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />;
      case 'success':
        return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />;
      case 'warning':
        return <Wrench className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />;
      default:
        return <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />;
    }
  };

  return (
    <div className="max-w-4xl space-y-4">
      <div
        className={`rounded-xl border px-4 py-3 text-xs flex items-start gap-2.5 ${
          emailConfigured
            ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
            : 'bg-slate-50 border-slate-200 text-slate-700'
        }`}
      >
        <Mail className="w-4 h-4 shrink-0 mt-0.5 text-sky-700" />
        <div>
          {emailConfigured ? (
            <span>
              <strong>Email Notifications Active ({emailProvider?.toUpperCase()}):</strong> Verified citizens receive real status, verification, and resolution emails alongside in-app alerts.
            </span>
          ) : (
            <span>
              <strong>In-App Notifications Active (Email Delivery Unconfigured):</strong> Real-time alerts appear below. To also send external email alerts, configure{' '}
              <code className="font-mono">SMTP_HOST</code>/<code className="font-mono">SMTP_USER</code>/<code className="font-mono">SMTP_PASS</code> or{' '}
              <code className="font-mono">RESEND_API_KEY</code> in <code className="font-mono">.env</code>.
            </span>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg border border-slate-200">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              filter === 'all' ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
            }`}
          >
            All Notifications ({notifications.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unread')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              filter === 'unread' ? 'bg-white text-[#0b1f3a] shadow-xs' : 'text-slate-600'
            }`}
          >
            Unread ({unreadCount})
          </button>
        </div>

        <button
          type="button"
          onClick={onMarkAllRead}
          disabled={unreadCount === 0}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:text-sky-900 disabled:text-slate-400 cursor-pointer"
        >
          <CheckCheck className="w-4 h-4" />
          <span>Mark all as read</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
        {visible.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <Bell className="w-7 h-7 mx-auto text-slate-300 mb-2" />
            <p className="text-sm font-medium text-slate-700">No notifications to display</p>
            <p className="text-xs mt-1">
              Alerts appear here automatically when critical hazards are detected or tickets change status.
            </p>
          </div>
        ) : (
          visible.map((item) => {
            const linkedComplaint = item.complaintId
              ? complaints.find((c) => c.id === item.complaintId)
              : undefined;

            return (
              <div
                key={item.id}
                className={`p-4 flex items-start justify-between gap-4 transition-colors ${
                  item.read ? 'bg-white' : 'bg-sky-50/40'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  {renderIcon(item.severity)}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-[#0b1f3a] text-sm">{item.title}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatRelativeTime(item.createdAt)}</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.message}</p>
                    {linkedComplaint && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!item.read) onMarkRead(item.id);
                          onOpenComplaint(linkedComplaint);
                        }}
                        className="mt-2 text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                      >
                        Inspect Ticket {linkedComplaint.id} →
                      </button>
                    )}
                  </div>
                </div>

                {!item.read && (
                  <button
                    type="button"
                    onClick={() => onMarkRead(item.id)}
                    title="Mark as read"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-[#0b1f3a] border border-slate-200 rounded-md hover:bg-white shrink-0 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Read</span>
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
