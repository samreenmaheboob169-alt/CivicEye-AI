import { useEffect, useMemo, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Flame,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { fetchAIHotspotSummary, fetchHotspots } from '../api';
import type { AppLanguage, Complaint, HotspotZone, IssueCategory } from '../types';
import { CITY_DISTRICTS, ISSUE_CATEGORIES } from '../types';
import { SeverityLabel, StatusLabel } from './CivicBadges';
import { OsmHotspotMap } from './OsmMapFallback';
import { SpeakAnnouncementButton } from './VoiceInputButton';

const RAW_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
const MAPS_API_KEY = RAW_MAPS_KEY && RAW_MAPS_KEY !== 'MY_GOOGLE_MAPS_API_KEY' ? RAW_MAPS_KEY : '';

interface HotspotsViewProps {
  hotspots: HotspotZone[];
  complaints: Complaint[];
  language: AppLanguage;
  mapsQuotaExceeded: boolean;
  onSelectComplaint: (complaint: Complaint) => void;
}

export function HotspotsView({
  hotspots,
  complaints,
  language,
  mapsQuotaExceeded,
  onSelectComplaint,
}: HotspotsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | IssueCategory>('All');
  const [dateFilter, setDateFilter] = useState<'all' | '1' | '7' | '30'>('all');
  const [filteredHotspots, setFilteredHotspots] = useState<HotspotZone[]>(hotspots);
  const [loadingHotspots, setLoadingHotspots] = useState(false);

  const [selectedHotspotId, setSelectedHotspotId] = useState<string | null>(
    hotspots[0]?.id ?? null
  );
  const [matrixFallbackOnly, setMatrixFallbackOnly] = useState(false);

  const [aiSummary, setAiSummary] = useState<{
    summary: string;
    immediateAttentionAreas: string[];
    maintenanceRecommendations: string[];
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    if (categoryFilter === 'All' && dateFilter === 'all') {
      setFilteredHotspots(hotspots);
      return;
    }
    let cancelled = false;
    setLoadingHotspots(true);
    fetchHotspots(categoryFilter, dateFilter !== 'all' ? { days: Number(dateFilter) } : undefined)
      .then((zones) => {
        if (!cancelled) {
          setFilteredHotspots(zones);
          setSelectedHotspotId(zones[0]?.id ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) setFilteredHotspots([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingHotspots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [categoryFilter, dateFilter, hotspots]);

  const activeHotspots = categoryFilter === 'All' && dateFilter === 'all' ? hotspots : filteredHotspots;

  const canRenderGoogleMap = Boolean(MAPS_API_KEY) && !mapsQuotaExceeded && !matrixFallbackOnly;
  const canRenderMapCanvas = !matrixFallbackOnly;

  const selectedHotspot = useMemo(
    () => activeHotspots.find((h) => h.id === selectedHotspotId) || activeHotspots[0] || null,
    [activeHotspots, selectedHotspotId]
  );

  const dateFilteredComplaints = useMemo(() => {
    if (dateFilter === 'all') return complaints;
    const cutoff = Date.now() - Number(dateFilter) * 86400 * 1000;
    return complaints.filter((c) => new Date(c.createdAt).getTime() >= cutoff);
  }, [complaints, dateFilter]);

  // Build Ward x Category density matrix from real complaint records
  const densityMatrix = useMemo(() => {
    const districts = Array.from(
      new Set([...CITY_DISTRICTS, ...dateFilteredComplaints.map((c) => c.location.district)])
    );
    return districts.map((district) => {
      const districtItems = dateFilteredComplaints.filter((c) => c.location.district === district);
      const cells = ISSUE_CATEGORIES.map((cat) => {
        const count = districtItems.filter((c) => c.category === cat).length;
        return { category: cat, count };
      });
      return {
        district,
        total: districtItems.length,
        open: districtItems.filter(
          (c) => !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status)
        ).length,
        cells,
      };
    });
  }, [dateFilteredComplaints]);

  const handleGenerateInsights = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const result = await fetchAIHotspotSummary(
        language,
        categoryFilter === 'All' ? undefined : categoryFilter,
        dateFilter !== 'all' ? { days: Number(dateFilter) } : undefined
      );
      setAiSummary(result);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate AI hotspot summary.');
    } finally {
      setAiLoading(false);
    }
  };

  const getHeatColor = (riskScore: number) => {
    if (riskScore >= 75) return { ring: 'rgba(220, 38, 38, 0.34)', core: '#dc2626', text: 'text-red-700' };
    if (riskScore >= 45) return { ring: 'rgba(234, 88, 12, 0.30)', core: '#ea580c', text: 'text-orange-700' };
    return { ring: 'rgba(2, 132, 199, 0.28)', core: '#0284c7', text: 'text-sky-700' };
  };

  const getCellIntensity = (count: number) => {
    if (count === 0) return 'bg-slate-50 text-slate-300';
    if (count === 1) return 'bg-sky-50 text-sky-900 font-semibold';
    if (count === 2) return 'bg-amber-100 text-amber-950 font-semibold';
    return 'bg-red-100 text-red-900 font-bold';
  };

  const linkedComplaints = useMemo(() => {
    if (!selectedHotspot) return [];
    return complaints.filter((c) => selectedHotspot.complaintIds.includes(c.id));
  }, [complaints, selectedHotspot]);

  return (
    <div className="space-y-6">
      {/* Gemini AI Trend & Preventive Maintenance Panel */}
      <section className="bg-[#0b1f3a] text-white rounded-xl p-5 border border-[#122d52] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Gemini AI Spatial Trend & Preventive Maintenance Analysis</span>
            </div>
            <p className="text-xs text-slate-300">
              Analyzes observed spatial complaint density from {complaints.length} live civic records across{' '}
              {activeHotspots.length} detected {categoryFilter === 'All' ? 'zones' : `${categoryFilter} zones`} (historical cluster analysis, not future forecasting).
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {aiSummary && (
              <SpeakAnnouncementButton
                text={`${aiSummary.summary} ${aiSummary.maintenanceRecommendations.join('. ')}`}
                language={language}
              />
            )}
            <button
              type="button"
              onClick={handleGenerateInsights}
              disabled={aiLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0b1f3a] bg-sky-400 hover:bg-sky-300 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {aiLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{aiSummary ? 'Refresh AI Insights' : 'Generate AI Hotspot Insights'}</span>
            </button>
          </div>
        </div>

        {aiError && (
          <div className="p-3 rounded-lg bg-red-500/15 border border-red-400/30 text-xs text-red-200">
            {aiError}
          </div>
        )}

        {aiSummary ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-white/10">
            <div className="lg:col-span-5 space-y-2">
              <p className="text-sm font-medium text-white leading-relaxed">{aiSummary.summary}</p>
              <div className="pt-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-300 mb-1.5">
                  Immediate Attention Areas
                </p>
                <ul className="space-y-1 text-xs text-slate-200">
                  {aiSummary.immediateAttentionAreas.map((area, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>{area}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white/5 border border-white/10 rounded-lg p-4 space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-300 flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5" />
                <span>Preventive Maintenance Recommendations</span>
              </p>
              <ul className="space-y-1.5 text-xs text-slate-200">
                {aiSummary.maintenanceRecommendations.map((rec, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="font-mono text-sky-400 font-semibold">{i + 1}.</span>
                    <span>{rec}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-300 border-t border-white/10 pt-3">
            Run Gemini AI Hotspot Analysis to surface recurring infrastructure failure patterns and preventive crew scheduling recommendations in {language === 'kn' ? 'Kannada' : 'English'}.
          </p>
        )}
      </section>

      {/* Spatial Density Heatmap + Cluster Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[#0b1f3a]">
                Complaint Density Heatmap
              </h2>
              <p className="text-xs text-slate-500">
                Real spatial clusters computed from live ticket coordinates · click a hotspot ring to inspect
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <select
                aria-label="Filter hotspots by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'All' | IssueCategory)}
                className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700"
              >
                <option value="All">All Categories</option>
                {ISSUE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter hotspots by date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as 'all' | '1' | '7' | '30')}
                className="px-2.5 py-1 text-xs font-medium border border-slate-300 rounded-lg bg-white text-slate-700"
              >
                <option value="all">All Dates</option>
                <option value="1">Last 24 Hours</option>
                <option value="7">Last 7 Days</option>
                <option value="30">Last 30 Days</option>
              </select>
              {loadingHotspots && <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-700" />}
              <span className="flex items-center gap-1 text-red-700 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600/80" />
                High
              </span>
              <span className="flex items-center gap-1 text-orange-700 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-orange-500/80" />
                Elevated
              </span>
              <span className="flex items-center gap-1 text-sky-700 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-600/80" />
                Watch
              </span>
              <button
                type="button"
                onClick={() => setMatrixFallbackOnly((v) => !v)}
                className="text-xs font-semibold text-sky-700 hover:underline cursor-pointer"
              >
                {matrixFallbackOnly ? 'Show Map' : 'Table View'}
              </button>
            </div>
          </div>

          {!MAPS_API_KEY && !matrixFallbackOnly && (
            <div className="px-5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500">
              Google Maps key (<code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code>) is not configured — rendering OpenStreetMap spatial cluster map.
            </div>
          )}

          {canRenderMapCanvas ? (
            <div className="h-[460px] w-full relative">
              {canRenderGoogleMap ? (
                <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="en" region="IN">
                  <GoogleMap
                    defaultCenter={{ lat: 12.956, lng: 77.62 }}
                    defaultZoom={12}
                    mapId="DEMO_MAP_ID"
                    internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                    gestureHandling="greedy"
                    className="w-full h-full"
                  >
                    {activeHotspots.map((zone) => {
                      const colors = getHeatColor(zone.riskScore);
                      const diameter = Math.min(116, Math.max(54, 42 + zone.complaintCount * 16));
                      const isSelected = selectedHotspot?.id === zone.id;
                      return (
                        <AdvancedMarker
                          key={zone.id}
                          position={{ lat: zone.centerLat, lng: zone.centerLng }}
                          title={`${zone.label} — Risk ${zone.riskScore}/100`}
                          onClick={() => setSelectedHotspotId(zone.id)}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedHotspotId(zone.id)}
                            style={{
                              width: `${diameter}px`,
                              height: `${diameter}px`,
                              background: `radial-gradient(circle, ${colors.ring} 0%, rgba(255,255,255,0) 72%)`,
                            }}
                            className="relative flex items-center justify-center rounded-full cursor-pointer focus:outline-none"
                          >
                            <span
                              style={{ backgroundColor: colors.core }}
                              className={`w-8 h-8 rounded-full text-white font-mono text-xs font-bold flex items-center justify-center shadow-md border-2 ${
                                isSelected ? 'border-[#0b1f3a] scale-110' : 'border-white'
                              } transition-transform`}
                            >
                              {zone.complaintCount}
                            </span>
                          </button>
                        </AdvancedMarker>
                      );
                    })}
                  </GoogleMap>
                </APIProvider>
              ) : (
                <OsmHotspotMap
                  hotspots={activeHotspots}
                  selectedHotspotId={selectedHotspot?.id ?? null}
                  onSelectHotspot={(id) => setSelectedHotspotId(id)}
                />
              )}
            </div>
          ) : (
            <div className="p-5 space-y-3 bg-slate-50/70 min-h-[360px]">
              <p className="text-xs text-slate-600">
                Showing spatial cluster coordinates directly (map canvas paused or in table mode).
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {activeHotspots.map((zone) => {
                  const colors = getHeatColor(zone.riskScore);
                  const isSelected = selectedHotspot?.id === zone.id;
                  return (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => setSelectedHotspotId(zone.id)}
                      className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-sky-50 border-sky-400'
                          : 'bg-white border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#0b1f3a]">{zone.label}</span>
                        <span className={`font-mono text-xs font-bold tabular-nums ${colors.text}`}>
                          Risk {zone.riskScore}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                        {zone.centerLat.toFixed(4)}, {zone.centerLng.toFixed(4)}
                      </p>
                      <p className="text-xs text-slate-600 mt-1.5">
                        {zone.complaintCount} reports · {zone.openCount} open · {zone.criticalCount}{' '}
                        critical
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Ranked Hotspot Zones & Linked Complaints */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-orange-600" />
              <h2 className="text-base font-semibold text-[#0b1f3a]">
                High-Attention Zones ({activeHotspots.length})
              </h2>
            </div>
            <span className="text-xs text-slate-500">Ranked by density score</span>
          </div>

          <div className="divide-y divide-slate-100 max-h-[250px] overflow-y-auto">
            {activeHotspots.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No complaint clusters detected for this category yet.
              </div>
            ) : (
              activeHotspots.map((zone) => {
                const colors = getHeatColor(zone.riskScore);
                const active = selectedHotspot?.id === zone.id;
                return (
                  <button
                    key={zone.id}
                    type="button"
                    onClick={() => setSelectedHotspotId(zone.id)}
                    className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                      active ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#0b1f3a] truncate">
                        {zone.label}
                      </span>
                      <span className={`font-mono text-xs font-bold tabular-nums shrink-0 ${colors.text}`}>
                        Risk {zone.riskScore}/100
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums">
                      <span>{zone.complaintCount} total</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-amber-700 font-medium">{zone.openCount} active</span>
                      {typeof zone.recent7dCount === 'number' && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="text-sky-700 font-medium">{zone.recent7dCount} in 7d</span>
                        </>
                      )}
                      {zone.criticalCount > 0 && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="text-red-700 font-semibold">
                            {zone.criticalCount} critical
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-600 truncate">
                      Recurring:{' '}
                      {zone.recurringCategories
                        .slice(0, 2)
                        .map((rc) => `${rc.category} (${rc.count})`)
                        .join(', ')}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {/* Linked Complaints in Selected Hotspot */}
          {selectedHotspot && (
            <div className="border-t border-slate-200 bg-slate-50/70 p-4 flex-1 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#0b1f3a] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-sky-700" />
                  <span>Tickets in {selectedHotspot.label}</span>
                </p>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {linkedComplaints.length} records
                </span>
              </div>

              <div className="space-y-2 max-h-[190px] overflow-y-auto pr-1">
                {linkedComplaints.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectComplaint(item)}
                    className="w-full text-left p-2.5 rounded-lg bg-white border border-slate-200 hover:border-sky-400 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-500">{item.id}</span>
                      <SeverityLabel severity={item.severity} />
                    </div>
                    <p className="text-xs font-semibold text-[#0b1f3a] mt-0.5 line-clamp-1">
                      {item.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="truncate">{item.category}</span>
                      <StatusLabel status={item.status} language={language} />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Ward x Category Density Heat Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#0b1f3a] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-sky-700" />
              <span>Ward × Infrastructure Category Density Matrix</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Exact complaint counts across municipal wards and all 7 civic infrastructure categories
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-semibold">
                <th className="py-2.5 pl-5 pr-3 whitespace-nowrap">Municipal Ward</th>
                {ISSUE_CATEGORIES.map((cat) => (
                  <th key={cat} className="py-2.5 px-2 text-center whitespace-nowrap">
                    {cat.split(' & ')[0]}
                  </th>
                ))}
                <th className="py-2.5 pl-3 pr-5 text-right whitespace-nowrap">Active / Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {densityMatrix.map((row) => (
                <tr key={row.district} className="hover:bg-slate-50/70">
                  <td className="py-2.5 pl-5 pr-3 font-medium text-[#0b1f3a] whitespace-nowrap">
                    {row.district}
                  </td>
                  {row.cells.map((cell) => (
                    <td key={cell.category} className="py-2 px-1.5 text-center">
                      <span
                        className={`inline-flex items-center justify-center w-8 h-7 rounded-md font-mono tabular-nums ${getCellIntensity(
                          cell.count
                        )}`}
                      >
                        {cell.count}
                      </span>
                    </td>
                  ))}
                  <td className="py-2.5 pl-3 pr-5 text-right font-mono tabular-nums whitespace-nowrap">
                    <span className="font-semibold text-amber-700">{row.open}</span>
                    <span className="text-slate-400"> / </span>
                    <span className="text-slate-700">{row.total}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
