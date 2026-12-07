import { useEffect, useMemo, useState } from 'react';
import { Calendar, Download, Loader2, Search } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchAnalytics } from '../api';
import type { AnalyticsSummary } from '../types';

const SEVERITY_COLORS: Record<string, string> = {
  Critical: '#dc2626',
  High: '#ea580c',
  Medium: '#0284c7',
  Low: '#64748b',
};

const STATUS_COLORS: Record<string, string> = {
  Submitted: '#64748b',
  'AI Analyzed': '#0284c7',
  Assigned: '#0369a1',
  'In Progress': '#d97706',
  Resolved: '#16a34a',
  'Citizen Verified': '#15803d',
  Closed: '#0b1f3a',
  Rejected: '#b91c1c',
  Reopened: '#ea580c',
};

interface AnalyticsViewProps {
  analytics: AnalyticsSummary | null;
  loading: boolean;
}

export function AnalyticsView({ analytics, loading }: AnalyticsViewProps) {
  const [tableFilter, setTableFilter] = useState('');
  const [datePreset, setDatePreset] = useState<'all' | '7' | '30' | '90' | 'custom'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filteredAnalytics, setFilteredAnalytics] = useState<AnalyticsSummary | null>(null);
  const [fetchingRange, setFetchingRange] = useState(false);
  const [rangeError, setRangeError] = useState<string | null>(null);

  useEffect(() => {
    if (datePreset === 'all') {
      setFilteredAnalytics(null);
      setRangeError(null);
      return;
    }
    if (datePreset === 'custom' && !fromDate && !toDate) {
      setFilteredAnalytics(null);
      setRangeError(null);
      return;
    }
    let cancelled = false;
    setFetchingRange(true);
    setRangeError(null);
    const params =
      datePreset === 'custom'
        ? { from: fromDate || undefined, to: toDate || undefined }
        : { days: Number(datePreset) };

    fetchAnalytics(params)
      .then((res) => {
        if (!cancelled) setFilteredAnalytics(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setRangeError(err instanceof Error ? err.message : 'Unable to load analytics for selected range.');
        }
      })
      .finally(() => {
        if (!cancelled) setFetchingRange(false);
      });

    return () => {
      cancelled = true;
    };
  }, [datePreset, fromDate, toDate, analytics]);

  const activeAnalytics =
    datePreset === 'all' || (datePreset === 'custom' && !fromDate && !toDate)
      ? analytics
      : filteredAnalytics || analytics;

  const filteredDepts = useMemo(() => {
    if (!activeAnalytics) return [];
    const q = tableFilter.trim().toLowerCase();
    if (!q) return activeAnalytics.byDepartment;
    return activeAnalytics.byDepartment.filter((d) => d.department.toLowerCase().includes(q));
  }, [activeAnalytics, tableFilter]);

  const filteredAreas = useMemo(() => {
    if (!activeAnalytics) return [];
    const q = tableFilter.trim().toLowerCase();
    if (!q) return activeAnalytics.byArea;
    return activeAnalytics.byArea.filter((a) => a.area.toLowerCase().includes(q));
  }, [activeAnalytics, tableFilter]);

  if (loading || !activeAnalytics) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="bg-white border border-slate-200 rounded-xl p-6 h-80 animate-pulse" />
        ))}
      </div>
    );
  }

  const resolvedTotal = activeAnalytics.resolved + activeAnalytics.verifiedOrClosed;
  const slaCompliance =
    activeAnalytics.total > 0
      ? Math.max(
          0,
          Math.round(((activeAnalytics.total - activeAnalytics.overdueCount) / activeAnalytics.total) * 100)
        )
      : 100;

  const handleExportCsv = () => {
    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const rows: string[] = [
      'Section,Metric / Name,Total,Open,Overdue,Resolved,Avg Hours',
      `Summary,Total Complaints,${activeAnalytics.total},,,,`,
      `Summary,Pending,${activeAnalytics.pending},,,,`,
      `Summary,Assigned,${activeAnalytics.assigned},,,,`,
      `Summary,In Progress,${activeAnalytics.inProgress},,,,`,
      `Summary,Resolved (Awaiting Verification),${activeAnalytics.resolved},,,,`,
      `Summary,Verified / Closed,${activeAnalytics.verifiedOrClosed},,,,`,
      `Summary,Overdue SLA,${activeAnalytics.overdueCount},,,,`,
      `Summary,Avg Resolution Hours,,,,,${activeAnalytics.avgResolutionHours}`,
      ...activeAnalytics.byCategory.map((c) =>
        ['Category', escapeCsv(c.category), c.total, c.open, '', c.resolved, ''].join(',')
      ),
      ...activeAnalytics.byArea.map((a) =>
        ['Area / Ward', escapeCsv(a.area), a.total, a.open, a.overdue, a.resolved, ''].join(',')
      ),
      ...activeAnalytics.byDepartment.map((d) =>
        ['Department', escapeCsv(d.department), d.total, d.open, d.overdue, d.resolved, d.avgHours].join(',')
      ),
      ...activeAnalytics.monthlyTrend.map((m) =>
        ['Monthly Trend', escapeCsv(m.month), m.reported, '', '', m.resolved, ''].join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `civiceye-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Toolbar: Date Range, Search Filter & CSV Export */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tableFilter}
                onChange={(e) => setTableFilter(e.target.value)}
                placeholder="Filter departments or wards..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
            </div>

            <div className="inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <select
                aria-label="Analytics date range"
                value={datePreset}
                onChange={(e) =>
                  setDatePreset(e.target.value as 'all' | '7' | '30' | '90' | 'custom')
                }
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="all">All Time</option>
                <option value="7">Last 7 Days</option>
                <option value="30">Last 30 Days</option>
                <option value="90">Last 90 Days</option>
                <option value="custom">Custom Range</option>
              </select>
            </div>

            {datePreset === 'custom' && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  aria-label="From date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white text-slate-700"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  aria-label="To date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white text-slate-700"
                />
              </div>
            )}

            {fetchingRange && <Loader2 className="w-4 h-4 animate-spin text-sky-700" />}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded-lg transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>Export Report (CSV)</span>
          </button>
        </div>

        {rangeError && <p className="text-xs text-red-700">{rangeError}</p>}
      </div>

      {/* Executive Lifecycle & SLA Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Complaints</p>
          <p className="text-2xl font-bold font-mono text-[#0b1f3a] mt-1 tabular-nums">
            {activeAnalytics.total}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {activeAnalytics.pending} pending · {activeAnalytics.assigned} assigned · {activeAnalytics.inProgress} in progress
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">SLA Compliance Rate</p>
          <p className="text-2xl font-bold font-mono text-[#0b1f3a] mt-1 tabular-nums">
            {slaCompliance}%
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {activeAnalytics.overdueCount} overdue escalations
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Avg. Resolution Turnaround</p>
          <p className="text-2xl font-bold font-mono text-sky-700 mt-1 tabular-nums">
            {activeAnalytics.avgResolutionHours > 0 ? `${activeAnalytics.avgResolutionHours}h` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Computed from resolved timestamps</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Resolved & Verified</p>
          <p className="text-2xl font-bold font-mono text-emerald-700 mt-1 tabular-nums">
            {resolvedTotal}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {activeAnalytics.verifiedOrClosed} verified/closed · {activeAnalytics.beforeAfterVerifiedCount} photo-audited
          </p>
        </div>
      </div>

      {/* Row 1: Monthly Volume Trend & Severity/Status Mix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-[#0b1f3a]">
              Monthly Reported vs. Resolved Issues
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Six-month municipal intake and closure throughput across all wards
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={activeAnalytics.monthlyTrend} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="reportedFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0b1f3a" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#0b1f3a" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="resolvedFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#15803d" stopOpacity={0.24} />
                    <stop offset="95%" stopColor="#15803d" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    borderColor: '#cbd5e1',
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                  type="monotone"
                  dataKey="reported"
                  name="Reported"
                  stroke="#0b1f3a"
                  strokeWidth={2}
                  fill="url(#reportedFill)"
                />
                <Area
                  type="monotone"
                  dataKey="resolved"
                  name="Resolved"
                  stroke="#15803d"
                  strokeWidth={2}
                  fill="url(#resolvedFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-[#0b1f3a]">Severity & Workflow Mix</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live ticket distribution by risk classification and lifecycle state
            </p>
          </div>

          {activeAnalytics.total === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              No complaints recorded in this date range.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="h-56">
                <p className="text-xs font-semibold text-slate-600 text-center mb-1">By Severity</p>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeAnalytics.bySeverity.filter((s) => s.count > 0)}
                      dataKey="count"
                      nameKey="severity"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={70}
                      paddingAngle={2}
                    >
                      {activeAnalytics.bySeverity
                        .filter((s) => s.count > 0)
                        .map((entry) => (
                          <Cell key={entry.severity} fill={SEVERITY_COLORS[entry.severity] || '#64748b'} />
                        ))}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#cbd5e1', fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="h-56">
                <p className="text-xs font-semibold text-slate-600 text-center mb-1">By Workflow Status</p>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeAnalytics.byStatus.filter((s) => s.count > 0)}
                      dataKey="count"
                      nameKey="status"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={70}
                      paddingAngle={2}
                    >
                      {activeAnalytics.byStatus
                        .filter((s) => s.count > 0)
                        .map((entry) => (
                          <Cell key={entry.status} fill={STATUS_COLORS[entry.status] || '#0284c7'} />
                        ))}
                    </Pie>
                    <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#cbd5e1', fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
            {activeAnalytics.bySeverity.map((item) => (
              <div key={item.severity} className="flex items-center justify-between px-2 py-1">
                <span className="flex items-center gap-2 text-slate-600">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: SEVERITY_COLORS[item.severity] }}
                  />
                  {item.severity}
                </span>
                <span className="font-mono font-semibold text-[#0b1f3a] tabular-nums">
                  {item.count}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Row 2: Issues by Category Bar Chart + Department SLA Performance Table */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-[#0b1f3a]">Issues by Category</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Active backlog compared against completed repairs across all 7 infrastructure types
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={activeAnalytics.byCategory}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 24, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis
                  type="category"
                  dataKey="category"
                  width={145}
                  tick={{ fontSize: 11, fill: '#334155' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#cbd5e1', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="open" name="Active / Open" stackId="a" fill="#0284c7" radius={[0, 0, 0, 0]} />
                <Bar dataKey="resolved" name="Resolved / Verified" stackId="a" fill="#15803d" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="xl:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#0b1f3a]">
              Department Resolution & SLA Performance
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Workload distribution, overdue SLA breaches, and average turnaround per bureau
            </p>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 pl-5 pr-3">Department</th>
                  <th className="py-2.5 px-2.5 text-right">Total</th>
                  <th className="py-2.5 px-2.5 text-right">Open</th>
                  <th className="py-2.5 px-2.5 text-right">Overdue</th>
                  <th className="py-2.5 px-2.5 text-right">Resolved</th>
                  <th className="py-2.5 pl-2.5 pr-5 text-right">Avg Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDepts.map((dept) => {
                  const rate = dept.total > 0 ? Math.round((dept.resolved / dept.total) * 100) : 0;
                  return (
                    <tr key={dept.department} className="hover:bg-slate-50/70">
                      <td className="py-3 pl-5 pr-3">
                        <div className="font-medium text-[#0b1f3a]">{dept.department}</div>
                        <div className="text-xs text-slate-500 tabular-nums">{rate}% closure rate</div>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {dept.total}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono text-xs font-semibold text-amber-700 tabular-nums">
                        {dept.open}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                        <span className={dept.overdue > 0 ? 'text-red-700' : 'text-slate-400'}>
                          {dept.overdue}
                        </span>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                        {dept.resolved}
                      </td>
                      <td className="py-3 pl-2.5 pr-5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {dept.avgHours > 0 ? `${dept.avgHours}h` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Row 3: Area-Wise Ward Issue Statistics */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-[#0b1f3a]">Area-Wise Ward Statistics</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live breakdown of civic issue volume, active backlog, overdue escalations, and resolved tickets by municipal ward
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-2.5 pl-5 pr-3">Municipal Ward / Area</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 px-3 text-right">Active</th>
                <th className="py-2.5 px-3 text-right">Overdue</th>
                <th className="py-2.5 px-3 text-right">Resolved</th>
                <th className="py-2.5 pl-3 pr-5 text-right">Resolution Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAreas.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                    No matching municipal wards found.
                  </td>
                </tr>
              ) : (
                filteredAreas.map((area) => {
                  const rate = area.total > 0 ? Math.round((area.resolved / area.total) * 100) : 0;
                  return (
                    <tr key={area.area} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pl-5 pr-3 font-medium text-[#0b1f3a]">{area.area}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {area.total}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs font-semibold text-amber-700 tabular-nums">
                        {area.open}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs font-semibold tabular-nums">
                        <span className={area.overdue > 0 ? 'text-red-700' : 'text-slate-400'}>
                          {area.overdue}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                        {area.resolved}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {rate}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
