import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { AppLanguage, Complaint, HotspotZone, IssueCategory } from '../types';
import { localizeStatus } from '../i18n';

const CATEGORY_BADGE: Record<IssueCategory, string> = {
  'Pothole & Road Damage': 'R',
  'Garbage & Illegal Dumping': 'G',
  'Broken Streetlight': 'L',
  'Water Leakage & Pipeline': 'W',
  'Blocked Drainage & Sewage': 'D',
  'Damaged Public Property': 'P',
  'Fallen Tree & Public Hazard': 'H',
};

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getMarkerPalette(complaint: Complaint): { bg: string; border: string } {
  if (complaint.status === 'Rejected') {
    return { bg: '#94a3b8', border: '#475569' };
  }
  if (['Resolved', 'Citizen Verified', 'Closed'].includes(complaint.status)) {
    return { bg: '#15803d', border: '#14532d' };
  }
  if (complaint.severity === 'Critical') {
    return { bg: '#dc2626', border: '#7f1d1d' };
  }
  if (complaint.severity === 'High') {
    return { bg: '#ea580c', border: '#7c2d12' };
  }
  if (complaint.severity === 'Medium') {
    return { bg: '#0284c7', border: '#0b1f3a' };
  }
  return { bg: '#64748b', border: '#1e293b' };
}

function createComplaintDivIcon(complaint: Complaint, selected: boolean): L.DivIcon {
  const { bg, border } = getMarkerPalette(complaint);
  const badge = CATEGORY_BADGE[complaint.category] || '•';
  const size = selected ? 34 : 28;
  const ring = complaint.isOverdue
    ? 'box-shadow:0 0 0 4px rgba(220,38,38,0.28),0 2px 6px rgba(0,0,0,0.3);'
    : selected
      ? 'box-shadow:0 0 0 4px rgba(2,132,199,0.35),0 2px 6px rgba(0,0,0,0.3);'
      : 'box-shadow:0 2px 5px rgba(0,0,0,0.28);';

  return L.divIcon({
    className: 'civiceye-osm-marker',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2.5px solid ${border};color:#ffffff;display:flex;align-items:center;justify-content:center;font-family:ui-monospace,monospace;font-size:${selected ? 12 : 11}px;font-weight:700;${ring}">${badge}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

export function OsmIssueMap({
  complaints,
  language,
  activeId,
  userCoords,
  onSelectMarker,
  onInspect,
}: {
  complaints: Complaint[];
  language: AppLanguage;
  activeId: string | null;
  userCoords: { lat: number; lng: number } | null;
  onSelectMarker: (id: string) => void;
  onInspect: (complaint: Complaint) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectMarker);
  const onInspectRef = useRef(onInspect);
  onSelectRef.current = onSelectMarker;
  onInspectRef.current = onInspect;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [12.9592, 77.619],
      zoom: 12,
      scrollWheelZoom: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      markersByIdRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markersByIdRef.current.clear();

    if (userCoords) {
      const gpsIcon = L.divIcon({
        className: 'civiceye-gps-marker',
        html: '<div style="width:16px;height:16px;border-radius:9999px;background:#0284c7;border:3px solid #ffffff;box-shadow:0 0 0 5px rgba(2,132,199,0.28);"></div>',
        iconSize: [16, 16],
        iconAnchor: [8, 8],
      });
      L.marker([userCoords.lat, userCoords.lng], { icon: gpsIcon, title: 'Your GPS location' })
        .bindTooltip('Your detected GPS location')
        .addTo(group);
    }

    const bounds: L.LatLngTuple[] = [];
    for (const c of complaints) {
      const selected = c.id === activeId;
      const marker = L.marker([c.location.lat, c.location.lng], {
        icon: createComplaintDivIcon(c, selected),
        title: `${c.id}: ${c.title}`,
      });

      const popupEl = document.createElement('div');
      popupEl.style.minWidth = '210px';
      popupEl.style.maxWidth = '260px';
      popupEl.style.fontFamily = 'inherit';
      popupEl.innerHTML = `
        <div style="font-size:11px;color:#475569;display:flex;justify-content:space-between;gap:8px;margin-bottom:4px;">
          <strong style="font-family:monospace;color:#0b1f3a;">${escapeHtml(c.id)}</strong>
          <span>${escapeHtml(c.severity)}</span>
        </div>
        <div style="font-size:13px;font-weight:700;color:#0b1f3a;margin-bottom:4px;line-height:1.3;">${escapeHtml(c.title)}</div>
        <div style="font-size:11px;color:#475569;margin-bottom:3px;">${escapeHtml(c.category)} · ${escapeHtml(c.department)}</div>
        <div style="font-size:11px;color:#64748b;margin-bottom:8px;">${escapeHtml(c.location.address)}</div>
        <div style="display:flex;align-items:center;justify-content:space-between;border-top:1px solid #e2e8f0;padding-top:6px;font-size:11px;">
          <span style="font-weight:600;color:#0b1f3a;">${escapeHtml(localizeStatus(c.status, language))}</span>
          <button type="button" data-open-ticket="1" style="background:none;border:none;color:#0369a1;font-weight:700;cursor:pointer;padding:0;font-size:11px;">Open Ticket →</button>
        </div>
      `;
      const btn = popupEl.querySelector('[data-open-ticket]');
      if (btn) {
        btn.addEventListener('click', () => onInspectRef.current(c));
      }

      marker.bindPopup(popupEl);
      marker.on('click', () => onSelectRef.current(c.id));
      marker.addTo(group);
      markersByIdRef.current.set(c.id, marker);
      bounds.push([c.location.lat, c.location.lng]);
    }

    if (activeId && markersByIdRef.current.has(activeId)) {
      const m = markersByIdRef.current.get(activeId)!;
      map.panTo(m.getLatLng());
      m.openPopup();
    } else if (userCoords && !activeId) {
      map.setView([userCoords.lat, userCoords.lng], 15);
    } else if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
  }, [complaints, language, activeId, userCoords]);

  return <div ref={containerRef} className="w-full h-full z-0" aria-label="Interactive OpenStreetMap issue map" />;
}

export function OsmPinPickerMap({
  lat,
  lng,
  hasValidCoords,
  onSelectCoordinates,
}: {
  lat: number;
  lng: number;
  hasValidCoords: boolean;
  onSelectCoordinates: (lat: number, lng: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onSelectRef = useRef(onSelectCoordinates);
  onSelectRef.current = onSelectCoordinates;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const startCenter: [number, number] = hasValidCoords ? [lat, lng] : [12.9592, 77.619];
    const map = L.map(containerRef.current, {
      center: startCenter,
      zoom: hasValidCoords ? 16 : 12,
      scrollWheelZoom: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      onSelectRef.current(ev.latlng.lat, ev.latlng.lng);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!hasValidCoords) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }

    const pinIcon = L.divIcon({
      className: 'civiceye-picker-pin',
      html: '<div style="width:26px;height:26px;border-radius:9999px;background:#0284c7;border:3px solid #0b1f3a;box-shadow:0 2px 8px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;border-radius:9999px;background:#ffffff;"></div></div>',
      iconSize: [26, 26],
      iconAnchor: [13, 13],
    });

    if (!markerRef.current) {
      const m = L.marker([lat, lng], { icon: pinIcon, draggable: true });
      m.on('dragend', () => {
        const pos = m.getLatLng();
        onSelectRef.current(pos.lat, pos.lng);
      });
      m.addTo(map);
      markerRef.current = m;
    } else {
      markerRef.current.setLatLng([lat, lng]);
    }

    map.panTo([lat, lng]);
    if (map.getZoom() < 15) {
      map.setZoom(16);
    }
  }, [lat, lng, hasValidCoords]);

  return <div ref={containerRef} className="w-full h-full z-0" aria-label="Interactive OpenStreetMap pin picker" />;
}

export function OsmHotspotMap({
  hotspots,
  selectedHotspotId,
  onSelectHotspot,
}: {
  hotspots: HotspotZone[];
  selectedHotspotId: string | null;
  onSelectHotspot: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const groupRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectHotspot);
  onSelectRef.current = onSelectHotspot;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [12.956, 77.62],
      zoom: 12,
      scrollWheelZoom: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    groupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      groupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = groupRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const bounds: L.LatLngTuple[] = [];
    for (const zone of hotspots) {
      const color =
        zone.riskScore >= 75 ? '#dc2626' : zone.riskScore >= 45 ? '#ea580c' : '#0284c7';
      const selected = zone.id === selectedHotspotId;

      L.circle([zone.centerLat, zone.centerLng], {
        radius: Math.min(900, Math.max(300, 220 + zone.complaintCount * 110)),
        color,
        weight: selected ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity: selected ? 0.3 : 0.18,
      })
        .on('click', () => onSelectRef.current(zone.id))
        .addTo(group);

      const badgeIcon = L.divIcon({
        className: 'civiceye-hotspot-badge',
        html: `<div style="width:30px;height:30px;border-radius:9999px;background:${color};color:#fff;border:2px solid ${selected ? '#0b1f3a' : '#fff'};display:flex;align-items:center;justify-content:center;font-family:monospace;font-weight:700;font-size:12px;box-shadow:0 2px 6px rgba(0,0,0,0.3);">${zone.complaintCount}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      L.marker([zone.centerLat, zone.centerLng], { icon: badgeIcon })
        .bindTooltip(`${escapeHtml(zone.label)} — Risk ${zone.riskScore}/100 (${zone.complaintCount} issues)`)
        .on('click', () => onSelectRef.current(zone.id))
        .addTo(group);

      bounds.push([zone.centerLat, zone.centerLng]);
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    }
  }, [hotspots, selectedHotspotId]);

  return <div ref={containerRef} className="w-full h-full z-0" aria-label="OpenStreetMap hotspot density map" />;
}
