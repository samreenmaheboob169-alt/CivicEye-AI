import { useMemo, useState } from 'react';
import { Download, Search, ThumbsUp } from 'lucide-react';
import type {
  AppLanguage,
  Complaint,
  IssueCategory,
  IssueSeverity,
  IssueStatus,
} from '../types';
import {
  CITY_DISTRICTS,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
  MUNICIPAL_DEPARTMENTS,
} from '../types';
import {
  formatDeadlineRemaining,
  formatRelativeTime,
  SeverityLabel,
  StatusLabel,
} from './CivicBadges';

interface ComplaintsRegistryProps {
  complaints: Complaint[];
  language: AppLanguage;
  loading: boolean;
  onSelectComplaint: (complaint: Complaint) => void;
  onUpvote: (id: string) => void;
  onCreateNew: () => void;
}

export function ComplaintsRegistry({
  complaints,
  language,
  loading,
  onSelectComplaint,
  onUpvote,
  onCreateNew,
}: ComplaintsRegistryProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | IssueStatus>('All');
  const [severityFilter, setSeverityFilter] = useState<'All' | IssueSeverity>('All');
  const [categoryFilter, setCategoryFilter] = useState<'All' | IssueCategory>('All');
  const [departmentFilter, setDepartmentFilter] = useState<string>('All');
  const [districtFilter, setDistrictFilter] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'newest' | 'severity' | 'upvotes' | 'overdue'>('newest');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = complaints.filter((c) => {
      if (statusFilter !== 'All' && c.status !== statusFilter) return false;
      if (severityFilter !== 'All' && c.severity !== severityFilter) return false;
      if (categoryFilter !== 'All' && c.category !== categoryFilter) return false;
      if (departmentFilter !== 'All' && c.department !== departmentFilter) return false;
      if (districtFilter !== 'All' && c.location.district !== districtFilter) return false;
      if (q) {
        const hay = `${c.id} ${c.title} ${c.description} ${c.location.address} ${c.department} ${c.assignedCrew}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sevRank: Record<IssueSeverity, number> = { Critical: 0, High: 1, Medium: 2, Low: 3 };
    return list.sort((a, b) => {
      if (sortBy === 'overdue' && a.isOverdue !== b.isOverdue) {
        return a.isOverdue ? -1 : 1;
      }
      if (sortBy === 'severity' && sevRank[a.severity] !== sevRank[b.severity]) {
        return sevRank[a.severity] - sevRank[b.severity];
      }
      if (sortBy === 'upvotes' && b.upvotes !== a.upvotes) {
        return b.upvotes - a.upvotes;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [complaints, search, statusFilter, severityFilter, categoryFilter, departmentFilter, districtFilter, sortBy]);

  const handleExportCsv = () => {
    const headers = [
      'Ticket ID',
      'Title',
      'Category',
      'Severity',
      'Status',
      'Department',
      'Assigned Crew',
      'Address',
      'Ward',
      'Latitude',
      'Longitude',
      'Overdue',
      'Support Count',
      'Created At',
    ];
    const escapeCell = (val: string | number | boolean) => `"${String(val).replace(/"/g, '""')}"`;
    const rows = filtered.map((c) =>
      [
        c.id,
        c.title,
        c.category,
        c.severity,
        c.status,
        c.department,
        c.assignedCrew,
        c.location.address,
        c.location.district,
        c.location.lat,
        c.location.lng,
        c.isOverdue,
        c.upvotes,
        c.createdAt,
      ]
        .map(escapeCell)
        .join(',')
    );
    const csv = [headers.map(escapeCell).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `civiceye-complaints-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const hasActiveFilters =
    search.trim() !== '' ||
    statusFilter !== 'All' ||
    severityFilter !== 'All' ||
    categoryFilter !== 'All' ||
    departmentFilter !== 'All' ||
    districtFilter !== 'All';

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticket ID, address, issue, crew, or department..."
              className="w-full pl-9 pr-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | IssueStatus)}
              className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All Workflow States</option>
              {ISSUE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0b1f3a] bg-white hover:bg-slate-50 border border-slate-300 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <select
            aria-label="Filter severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as 'All' | IssueSeverity)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="All">All Severities</option>
            {ISSUE_SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | IssueCategory)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="All">All Categories</option>
            {ISSUE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter department"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="All">All Departments</option>
            {MUNICIPAL_DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter district"
            value={districtFilter}
            onChange={(e) => setDistrictFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="All">All Wards</option>
            {CITY_DISTRICTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort complaints"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'newest' | 'severity' | 'upvotes' | 'overdue')}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="newest">Sort: Newest First</option>
            <option value="overdue">Sort: Overdue First</option>
            <option value="severity">Sort: Highest Severity</option>
            <option value="upvotes">Sort: Most Supported</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('All');
                setSeverityFilter('All');
                setCategoryFilter('All');
                setDepartmentFilter('All');
                setDistrictFilter('All');
              }}
              className="text-xs font-medium text-sky-700 hover:text-sky-900 ml-1 cursor-pointer"
            >
              Reset
            </button>
          )}

          <span className="ml-auto text-xs text-slate-500 font-mono tabular-nums">
            Showing {filtered.length} of {complaints.length}
          </span>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500">
                <th className="py-3 pl-5 pr-3">Ticket ID</th>
                <th className="py-3 px-3">Issue Summary</th>
                <th className="py-3 px-3">Department & SLA</th>
                <th className="py-3 px-3">Severity</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Logged</th>
                <th className="py-3 pl-3 pr-5 text-right">Support</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="px-5 py-4">
                      <div className="h-4 bg-slate-100 rounded w-full animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center">
                    <p className="text-sm font-medium text-slate-700">No complaints match your filters.</p>
                    <button
                      type="button"
                      onClick={onCreateNew}
                      className="mt-3 px-4 py-2 text-xs font-semibold text-white bg-[#0b1f3a] rounded-lg cursor-pointer"
                    >
                      Report New Issue
                    </button>
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => onSelectComplaint(item)}
                    className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 pl-5 pr-3 font-mono text-xs font-medium text-slate-700 whitespace-nowrap tabular-nums">
                      {item.id}
                    </td>
                    <td className="py-3.5 px-3 min-w-[260px]">
                      <div className="font-medium text-[#0b1f3a] line-clamp-1">{item.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span>{item.category}</span>
                        <span>·</span>
                        <span>{item.location.address}</span>
                        {item.beforeAfterVerification && (
                          <>
                            <span>·</span>
                            <span className="text-emerald-700 font-medium">Before/After Verified</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <div className="text-xs font-medium text-slate-800">{item.department}</div>
                      <div
                        className={`text-xs font-mono tabular-nums ${
                          item.isOverdue ? 'text-red-700 font-semibold' : 'text-slate-500'
                        }`}
                      >
                        {['Resolved', 'Citizen Verified', 'Closed'].includes(item.status)
                          ? item.assignedCrew
                          : formatDeadlineRemaining(item.deadlineAt, item.isOverdue)}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <SeverityLabel severity={item.severity} />
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <StatusLabel status={item.status} language={language} />
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {formatRelativeTime(item.createdAt)}
                    </td>
                    <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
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
      </div>
    </div>
  );
}
