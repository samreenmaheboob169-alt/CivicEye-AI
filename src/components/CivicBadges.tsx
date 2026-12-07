import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Construction,
  Droplets,
  Lightbulb,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trees,
  Waves,
  Wrench,
  XCircle,
} from 'lucide-react';
import { localizeStatus } from '../i18n';
import type { AppLanguage, IssueCategory, IssueSeverity, IssueStatus } from '../types';

export function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(isoDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatDeadlineRemaining(deadlineIso: string, isOverdue: boolean): string {
  const diffMs = new Date(deadlineIso).getTime() - Date.now();
  const absHrs = Math.max(1, Math.round(Math.abs(diffMs) / 3600000));
  if (isOverdue || diffMs < 0) return `Overdue by ${absHrs}h`;
  if (absHrs < 24) return `${absHrs}h left`;
  return `${Math.round(absHrs / 24)}d left`;
}

export function StatusLabel({
  status,
  language = 'en',
}: {
  status: IssueStatus;
  language?: AppLanguage;
}) {
  const label = localizeStatus(status, language);
  switch (status) {
    case 'Resolved':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'Citizen Verified':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'Closed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
          <Archive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'In Progress':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 whitespace-nowrap">
          <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'AI Analyzed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 whitespace-nowrap">
          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'Rejected':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'Reopened':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700 whitespace-nowrap">
          <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
  }
}

export function SeverityLabel({ severity }: { severity: IssueSeverity }) {
  if (severity === 'Critical') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Critical</span>
      </span>
    );
  }
  if (severity === 'High') {
    return <span className="text-xs font-semibold text-orange-700 whitespace-nowrap">High</span>;
  }
  if (severity === 'Medium') {
    return <span className="text-xs font-medium text-sky-800 whitespace-nowrap">Medium</span>;
  }
  return <span className="text-xs font-medium text-slate-500 whitespace-nowrap">Low</span>;
}

export function CategoryIcon({
  category,
  className = 'w-4 h-4',
}: {
  category: IssueCategory;
  className?: string;
}) {
  switch (category) {
    case 'Pothole & Road Damage':
      return <Construction className={className} aria-hidden="true" />;
    case 'Broken Streetlight':
      return <Lightbulb className={className} aria-hidden="true" />;
    case 'Garbage & Illegal Dumping':
      return <Trash2 className={className} aria-hidden="true" />;
    case 'Water Leakage & Pipeline':
      return <Droplets className={className} aria-hidden="true" />;
    case 'Blocked Drainage & Sewage':
      return <Waves className={className} aria-hidden="true" />;
    case 'Fallen Tree & Public Hazard':
      return <Trees className={className} aria-hidden="true" />;
    default:
      return <MapPin className={className} aria-hidden="true" />;
  }
}

export function IssuePhoto({
  src,
  alt,
  category,
  className = 'w-full h-44',
}: {
  src: string | null;
  alt: string;
  category: IssueCategory;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${className} bg-gradient-to-br from-slate-100 to-slate-200/80 flex flex-col items-center justify-center gap-2 text-slate-500 border border-slate-200/80`}
      >
        <CategoryIcon category={category} className="w-6 h-6 text-[#0b1f3a]/60" />
        <span className="text-xs font-medium text-slate-600 text-center px-2">{category}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} object-cover bg-slate-100`}
    />
  );
}
