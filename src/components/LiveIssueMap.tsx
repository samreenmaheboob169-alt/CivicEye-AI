import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
} from '@vis.gl/react-google-maps';
import { AlertTriangle, Crosshair, ExternalLink, MapPin, Navigation, RefreshCw } from 'lucide-react';
import type {
  AppLanguage,
  Complaint,
  IssueCategory,
  IssueSeverity,
  IssueStatus,
} from '../types';
import {
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
  ISSUE_STATUSES,
  MUNICIPAL_DEPARTMENTS,
} from '../types';
import { formatRelativeTime, IssuePhoto, SeverityLabel, StatusLabel } from './CivicBadges';
import { OsmIssueMap } from './OsmMapFallback';

const RAW_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
const MAPS_API_KEY = RAW_MAPS_KEY && RAW_MAPS_KEY !== 'MY_GOOGLE_MAPS_API_KEY' ? RAW_MAPS_KEY : '';

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getPinColors(complaint: Complaint): { bg: string; border: string; glyph: string } {
  if (complaint.status === 'Rejected') {
    return { bg: '#94a3b8', border: '#475569', glyph: '#ffffff' };
  }
  if (['Resolved', 'Citizen Verified', 'Closed'].includes(complaint.status)) {
    return { bg: '#15803d', border: '#14532d', glyph: '#ffffff' };
  }
  if (complaint.severity === 'Critical') {
    return { bg: '#dc2626', border: '#7f1d1d', glyph: '#ffffff' };
  }
  if (complaint.severity === 'High') {
    return { bg: '#ea580c', border: '#7c2d12', glyph: '#ffffff' };
  }
  if (complaint.severity === 'Medium') {
    return { bg: '#0284c7', border: '#0b1f3a', glyph: '#ffffff' };
  }
  return { bg: '#64748b', border: '#1e293b', glyph: '#ffffff' };
}

const CATEGORY_BADGE: Record<IssueCategory, string> = {
  'Pothole & Road Damage': 'R',
  'Garbage & Illegal Dumping': 'G',
  'Broken Streetlight': 'L',
  'Water Leakage & Pipeline': 'W',
  'Blocked Drainage & Sewage': 'D',
  'Damaged Public Property': 'P',
  'Fallen Tree & Public Hazard': 'H',
};

function hasValidCoordinates(c: Complaint): boolean {
  const lat = c.location?.lat;
  const lng = c.location?.lng;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function ComplaintMarkerItem({
  complaint,
  language,
  isSelected,
  onSelectMarker,
  onCloseMarker,
  onInspect,
}: {
  complaint: Complaint;
  language: AppLanguage;
  isSelected: boolean;
  onSelectMarker: (id: string) => void;
  onCloseMarker: () => void;
  onInspect: (complaint: Complaint) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const colors = getPinColors(complaint);
  const badge = CATEGORY_BADGE[complaint.category] || '•';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: complaint.location.lat, lng: complaint.location.lng }}
        title={`${complaint.id}: ${complaint.title} (${complaint.category})`}
        onClick={() => onSelectMarker(complaint.id)}
      >
        <Pin
          background={colors.bg}
          borderColor={colors.border}
          glyphColor={colors.glyph}
          scale={isSelected ? 1.25 : 1}
        >
          <span className="text-[10px] font-bold text-white leading-none">{badge}</span>
        </Pin>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={290} onCloseClick={onCloseMarker}>
          <div className="p-1 text-slate-900 space-y-2">
            {complaint.imageUrl && (
              <img
                src={complaint.imageUrl}
                alt={complaint.title}
                referrerPolicy="no-referrer"
                className="w-full h-28 object-cover rounded-md border border-slate-200"
              />
            )}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono font-semibold text-slate-600">{complaint.id}</span>
              <SeverityLabel severity={complaint.severity} />
            </div>
            <h3 className="text-sm font-semibold text-[#0b1f3a] leading-snug">
              {complaint.title}
            </h3>
            <p className="text-xs text-slate-600">
              {complaint.category} · {complaint.department}
            </p>
            <p className="text-xs text-slate-500">{complaint.location.address}</p>
            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100">
              <StatusLabel status={complaint.status} language={language} />
              <button
                type="button"
                onClick={() => onInspect(complaint)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
              >
                <span>Open Ticket</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MapFocusController({
  target,
}: {
  target: { id: string; lat: number; lng: number } | null;
}) {
  const map = useMap();
  const lastIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!map || !target) return;
    if (!Number.isFinite(target.lat) || !Number.isFinite(target.lng)) return;
    if (lastIdRef.current === target.id) return;
    lastIdRef.current = target.id;
    map.panTo({ lat: target.lat, lng: target.lng });
  }, [map, target]);

  return null;
}

interface LiveIssueMapProps {
  complaints: Complaint[];
  language: AppLanguage;
  mapsQuotaExceeded: boolean;
  onSelectComplaint: (complaint: Complaint) => void;
  onRefresh?: () => Promise<void> | void;
}

export function LiveIssueMap({
  complaints,
  language,
  mapsQuotaExceeded,
  onSelectComplaint,
  onRefresh,
}: LiveIssueMapProps) {
  const [categoryFilter, setCategoryFilter] = useState<'All' | IssueCategory>('All');
  const [severityFilter, setSeverityFilter] = useState<'All' | IssueSeverity>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | IssueStatus>('All');
  const [departmentFilter, setDepartmentFilter] = useState<string>('All');
  const [dateFilter, setDateFilter] = useState<'all' | '1' | '7' | '30'>('all');
  const [highRiskOnly, setHighRiskOnly] = useState(false);

  const [activeId, setActiveId] = useState<string | null>(complaints[0]?.id ?? null);
  const [manualViewOnly, setManualViewOnly] = useState(false);
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [gpsFocusSeq, setGpsFocusSeq] = useState(0);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const canRenderGoogleMap = Boolean(MAPS_API_KEY) && !mapsQuotaExceeded && !manualViewOnly;
  const canRenderInteractiveMap = !manualViewOnly;

  const { validComplaints, invalidCoordCount } = useMemo(() => {
    const valid = complaints.filter(hasValidCoordinates);
    return { validComplaints: valid, invalidCoordCount: complaints.length - valid.length };
  }, [complaints]);

  const filtered = useMemo(() => {
    const now = Date.now();
    return validComplaints.filter((c) => {
      if (categoryFilter !== 'All' && c.category !== categoryFilter) return false;
      if (severityFilter !== 'All' && c.severity !== severityFilter) return false;
      if (statusFilter !== 'All' && c.status !== statusFilter) return false;
      if (departmentFilter !== 'All' && c.department !== departmentFilter) return false;
      if (highRiskOnly) {
        const isHighRisk =
          (c.severity === 'Critical' || c.severity === 'High' || c.isOverdue) &&
          !['Resolved', 'Citizen Verified', 'Closed', 'Rejected'].includes(c.status);
        if (!isHighRisk) return false;
      }
      if (dateFilter !== 'all') {
        const days = Number(dateFilter);
        if (now - new Date(c.createdAt).getTime() > days * 86400 * 1000) return false;
      }
      return true;
    });
  }, [validComplaints, categoryFilter, severityFilter, statusFilter, departmentFilter, dateFilter, highRiskOnly]);

  const activeComplaint = filtered.find((c) => c.id === activeId) || filtered[0] || null;
  const effectiveActiveId = activeComplaint?.id ?? null;
  const mapCenter = activeComplaint
    ? { lat: activeComplaint.location.lat, lng: activeComplaint.location.lng }
    : { lat: 12.9592, lng: 77.6190 };

  const hasActiveFilters =
    categoryFilter !== 'All' ||
    severityFilter !== 'All' ||
    statusFilter !== 'All' ||
    departmentFilter !== 'All' ||
    dateFilter !== 'all' ||
    highRiskOnly;

  const resetFilters = () => {
    setCategoryFilter('All');
    setSeverityFilter('All');
    setStatusFilter('All');
    setDepartmentFilter('All');
    setDateFilter('all');
    setHighRiskOnly(false);
  };

  const referencePoint = userCoords || (activeComplaint ? activeComplaint.location : null);

  const nearbyComplaints = useMemo(() => {
    if (!referencePoint) return [];
    return filtered
      .filter((c) => !activeComplaint || c.id !== activeComplaint.id || Boolean(userCoords))
      .map((c) => ({
        complaint: c,
        distanceKm: haversineKm(
          referencePoint.lat,
          referencePoint.lng,
          c.location.lat,
          c.location.lng
        ),
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 4);
  }, [filtered, referencePoint, activeComplaint, userCoords]);

  const handleFindNearMe = () => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Browser geolocation unavailable; showing issues near the selected pin.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : undefined,
        });
        setGpsFocusSeq((s) => s + 1);
        setActiveId(null);
        setGpsLoading(false);
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError('Location permission denied; showing issues nearest the selected complaint.');
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError('Device GPS position is unavailable; showing issues nearest the selected pin.');
        } else if (err.code === err.TIMEOUT) {
          setGpsError('GPS detection timed out; try Nearby Me again or select a complaint pin.');
        } else {
          setGpsError('Could not detect your location; showing issues nearest the selected pin.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleRefreshMap = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Multi-Criteria Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'All' | IssueCategory)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All Categories</option>
              {ISSUE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by severity"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'All' | IssueSeverity)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All Severities</option>
              {ISSUE_SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'All' | IssueStatus)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All Statuses</option>
              {ISSUE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by department"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="All">All Departments</option>
              {MUNICIPAL_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value as 'all' | '1' | '7' | '30')}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="all">Any Date</option>
              <option value="1">Last 24 Hours</option>
              <option value="7">Last 7 Days</option>
              <option value="30">Last 30 Days</option>
            </select>

            <button
              type="button"
              onClick={() => setHighRiskOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                highRiskOnly
                  ? 'bg-red-600 text-white border-red-700'
                  : 'bg-white text-red-700 border-red-200 hover:bg-red-50'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>High-Risk Only</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onRefresh && (
              <button
                type="button"
                onClick={handleRefreshMap}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-[#0b1f3a] border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>Refresh Map</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleFindNearMe}
              disabled={gpsLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0b1f3a] border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              <Crosshair className="w-3.5 h-3.5 text-sky-700" />
              <span>{gpsLoading ? 'Locating...' : 'Nearby Me'}</span>
            </button>

            <button
              type="button"
              onClick={() => setManualViewOnly((v) => !v)}
              className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap cursor-pointer"
            >
              {manualViewOnly ? 'Interactive Map' : 'Coordinate List'}
            </button>
          </div>
        </div>
        {!MAPS_API_KEY && !manualViewOnly && (
          <p className="text-[11px] text-slate-500">
            Google Maps API key (<code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code>) is not configured — rendering OpenStreetMap interactive markers from database records.
          </p>
        )}
        {gpsError && <p className="text-xs text-amber-800">{gpsError}</p>}
        {userCoords && (
          <p className="text-xs text-emerald-800 font-mono">
            Your GPS: {userCoords.lat.toFixed(5)}, {userCoords.lng.toFixed(5)}
            {userCoords.accuracy ? ` (±${userCoords.accuracy}m)` : ''}
          </p>
        )}
        {invalidCoordCount > 0 && (
          <p className="text-xs text-slate-500">
            {invalidCoordCount} complaint record(s) omitted from map markers due to missing coordinates.
          </p>
        )}
      </div>

      {/* Main Map + Right Rail */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
          {canRenderInteractiveMap ? (
            <>
              <div className="h-[540px] w-full relative">
                {filtered.length === 0 && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-50/85 backdrop-blur-[1px] p-6 text-center">
                    <div className="max-w-sm space-y-2.5 bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                      <MapPin className="w-6 h-6 text-slate-400 mx-auto" />
                      <p className="text-sm font-semibold text-[#0b1f3a]">
                        {validComplaints.length === 0
                          ? 'No civic complaints on the map yet'
                          : 'No complaints match your map filters'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {validComplaints.length === 0
                          ? 'Submitted infrastructure issues with GPS or map coordinates will appear here automatically.'
                          : 'Adjust or reset your category, severity, status, or date filters to view mapped issues.'}
                      </p>
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={resetFilters}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0b1f3a] rounded-lg cursor-pointer"
                        >
                          Reset Map Filters
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {canRenderGoogleMap ? (
                  <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="en" region="IN">
                    <GoogleMap
                      mapId="DEMO_MAP_ID"
                      defaultCenter={mapCenter}
                      defaultZoom={12}
                      gestureHandling="greedy"
                      streetViewControl={false}
                      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                      className="w-full h-full"
                    >
                      <MapFocusController
                        target={
                          activeId && activeComplaint
                            ? {
                                id: activeComplaint.id,
                                lat: activeComplaint.location.lat,
                                lng: activeComplaint.location.lng,
                              }
                            : userCoords && gpsFocusSeq > 0
                              ? {
                                  id: `gps-${gpsFocusSeq}`,
                                  lat: userCoords.lat,
                                  lng: userCoords.lng,
                                }
                              : activeComplaint
                                ? {
                                    id: activeComplaint.id,
                                    lat: activeComplaint.location.lat,
                                    lng: activeComplaint.location.lng,
                                  }
                                : null
                        }
                      />
                      {userCoords && (
                        <AdvancedMarker
                          position={{ lat: userCoords.lat, lng: userCoords.lng }}
                          title="Your current GPS location"
                        >
                          <div className="w-4 h-4 rounded-full bg-sky-600 border-2 border-white shadow-md ring-4 ring-sky-500/30" />
                        </AdvancedMarker>
                      )}
                      {filtered.map((complaint) => (
                        <ComplaintMarkerItem
                          key={complaint.id}
                          complaint={complaint}
                          language={language}
                          isSelected={effectiveActiveId === complaint.id}
                          onSelectMarker={(id) => setActiveId(id)}
                          onCloseMarker={() => setActiveId(null)}
                          onInspect={onSelectComplaint}
                        />
                      ))}
                    </GoogleMap>
                  </APIProvider>
                ) : (
                  <OsmIssueMap
                    complaints={filtered}
                    language={language}
                    activeId={activeId && filtered.some((c) => c.id === activeId) ? activeId : null}
                    userCoords={userCoords}
                    onSelectMarker={(id) => setActiveId(id)}
                    onInspect={onSelectComplaint}
                  />
                )}
              </div>
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold text-red-700">Red: Critical</span>
                  <span className="font-semibold text-orange-700">Orange: High</span>
                  <span className="font-semibold text-sky-700">Sky: Medium</span>
                  <span className="font-semibold text-emerald-700">Green: Resolved</span>
                  <span className="text-slate-400">|</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    R:Road G:Garbage L:Light W:Water D:Drain P:Prop H:Hazard
                  </span>
                </div>
                <span className="font-mono tabular-nums font-semibold text-[#0b1f3a]">
                  {filtered.length} plotted
                </span>
              </div>
            </>
          ) : (
            <div className="p-6 flex-1 flex flex-col">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-[#0b1f3a]">
                    Geospatial Coordinate Directory
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Verified real complaint coordinates, wards, and severity status.
                  </p>
                </div>
                <Navigation className="w-4 h-4 text-sky-700" />
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                      <th className="py-2 pr-3">Ticket</th>
                      <th className="py-2 px-3">Address & Ward</th>
                      <th className="py-2 px-3">GPS</th>
                      <th className="py-2 pl-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-10 text-center text-xs text-slate-500">
                          {validComplaints.length === 0
                            ? 'No civic complaints have been submitted yet.'
                            : 'No complaints match your active map filters.'}
                        </td>
                      </tr>
                    ) : (
                      filtered.map((item) => (
                        <tr
                          key={item.id}
                          onClick={() => onSelectComplaint(item)}
                          className="hover:bg-slate-50 cursor-pointer"
                        >
                          <td className="py-2.5 pr-3 font-mono font-medium text-slate-700 whitespace-nowrap">
                            {item.id}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#0b1f3a]">{item.location.address}</div>
                            <div className="text-slate-500">{item.location.district}</div>
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {item.location.lat.toFixed(4)}, {item.location.lng.toFixed(4)}
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                            <StatusLabel status={item.status} language={language} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Synchronized Issue & Nearby Complaints Rail */}
        <aside className="xl:col-span-4 flex flex-col gap-4 max-h-[590px]">
          {/* Nearby Complaints Mini-Panel */}
          {nearbyComplaints.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0b1f3a]">
                  {userCoords ? 'Nearest to Your GPS' : `Nearby ${activeComplaint?.id || 'Selected Pin'}`}
                </span>
                <span className="text-slate-500">Real distance</span>
              </div>
              <div className="space-y-2">
                {nearbyComplaints.slice(0, 3).map(({ complaint, distanceKm }) => (
                  <button
                    key={complaint.id}
                    type="button"
                    onClick={() => setActiveId(complaint.id)}
                    className="w-full text-left flex items-center justify-between gap-2 text-xs hover:text-sky-700 cursor-pointer"
                  >
                    <span className="truncate font-medium text-slate-700">
                      <span className="font-mono text-slate-500 mr-1.5">{complaint.id}</span>
                      {complaint.title}
                    </span>
                    <span className="font-mono tabular-nums text-sky-700 shrink-0">
                      {distanceKm < 1 ? `${Math.round(distanceKm * 1000)}m` : `${distanceKm.toFixed(1)}km`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl flex flex-col flex-1 min-h-0">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#0b1f3a]">Mapped Reports ({filtered.length})</h2>
              <span className="text-xs text-slate-500">Click to focus</span>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
              {filtered.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No complaints match your map filters.
                </div>
              ) : (
                filtered.map((item) => {
                  const selected = activeId === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setActiveId(item.id)}
                      className={`p-3.5 transition-colors cursor-pointer ${
                        selected ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex gap-3">
                        <div className="w-14 h-12 rounded-lg overflow-hidden shrink-0 border border-slate-200">
                          <IssuePhoto
                            src={item.imageUrl}
                            alt={item.title}
                            category={item.category}
                            className="w-full h-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-mono text-slate-500 tabular-nums">{item.id}</span>
                            <SeverityLabel severity={item.severity} />
                          </div>
                          <h3 className="text-xs font-semibold text-[#0b1f3a] line-clamp-1 mt-0.5">
                            {item.title}
                          </h3>
                          <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{item.location.address}</span>
                          </p>
                          <div className="mt-1.5 flex items-center justify-between">
                            <StatusLabel status={item.status} language={language} />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectComplaint(item);
                              }}
                              className="text-xs font-semibold text-sky-700 hover:text-sky-900 cursor-pointer"
                            >
                              Inspect
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums flex justify-between">
                        <span className="truncate">{item.department}</span>
                        <span>{formatRelativeTime(item.createdAt)}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
