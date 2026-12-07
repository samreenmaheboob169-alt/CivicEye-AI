import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  Pin,
  useMap,
} from '@vis.gl/react-google-maps';
import type { MapMouseEvent } from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  CopyCheck,
  Crosshair,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  ThumbsUp,
  Upload,
  X,
} from 'lucide-react';
import {
  analyzeIssuePhoto,
  checkDuplicateComplaints,
  fetchPublicSettings,
  reverseGeocodeCoords,
  submitComplaint,
  upvoteComplaint,
} from '../api';
import { getTranslations } from '../i18n';
import type {
  AIAnalysisResult,
  AppLanguage,
  Complaint,
  DuplicateCandidate,
  IssueCategory,
  IssueSeverity,
  PublicUser,
} from '../types';
import {
  CITY_DISTRICTS,
  DEFAULT_CATEGORY_DEPARTMENT_MAP,
  ISSUE_CATEGORIES,
  ISSUE_SEVERITIES,
} from '../types';
import { IssuePhoto, SeverityLabel, StatusLabel } from './CivicBadges';
import { OsmPinPickerMap } from './OsmMapFallback';
import { SpeakAnnouncementButton, VoiceDictationButton } from './VoiceInputButton';

const RAW_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
const MAPS_API_KEY = RAW_MAPS_KEY && RAW_MAPS_KEY !== 'MY_GOOGLE_MAPS_API_KEY' ? RAW_MAPS_KEY : '';

const SAMPLE_FIELD_PHOTOS = [
  {
    label: 'Road Pothole',
    url: '/src/assets/images/issue_pothole_avenue_1796486834196.jpg',
    suggestedAddress: '80ft Main Rd, Koramangala 4th Block',
    district: 'Koramangala (Ward 151)',
    lat: 12.9364,
    lng: 77.6261,
  },
  {
    label: 'Broken Streetlight',
    url: '/src/assets/images/issue_streetlight_outage_1796486832855.jpg',
    suggestedAddress: '100ft Rd near 12th Main, Indiranagar',
    district: 'Indiranagar (Ward 80)',
    lat: 12.9716,
    lng: 77.6410,
  },
  {
    label: 'Garbage Overflow',
    url: '/src/assets/images/issue_garbage_overflow_1796486832857.jpg',
    suggestedAddress: '11th Main Rd, Jayanagar 4th Block',
    district: 'Jayanagar 4th Block (Ward 168)',
    lat: 12.9255,
    lng: 77.5936,
  },
  {
    label: 'Water Pipe Leak',
    url: '/src/assets/images/issue_water_leak_1796486835340.jpg',
    suggestedAddress: '1st A Cross, Koramangala 4th Block',
    district: 'Koramangala (Ward 151)',
    lat: 12.9350,
    lng: 77.6253,
  },
  {
    label: 'Signal Outage',
    url: '/src/assets/images/issue_traffic_signal_1796486835560.jpg',
    suggestedAddress: 'MG Road & Brigade Rd Junction',
    district: 'MG Road & CBD (Ward 111)',
    lat: 12.9756,
    lng: 77.6066,
  },
];

interface ReportIssueViewProps {
  currentUser: PublicUser | null;
  language: AppLanguage;
  mapsQuotaExceeded: boolean;
  onComplaintCreated: (complaint: Complaint, pointsAwarded?: number) => void;
  onSupportedExisting: (complaint: Complaint) => void;
  onInspectTicket?: (complaint: Complaint) => void;
  onOpenAuth?: (mode?: 'login' | 'register' | 'staff') => void;
}

const INITIAL_MAP_VIEWPORT = { lat: 12.9592, lng: 77.619 };

function MapPanner({ lat, lng, active }: { lat: number; lng: number; active: boolean }) {
  const map = useMap();
  const lastRef = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (!map || !active || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (lastRef.current && lastRef.current.lat === lat && lastRef.current.lng === lng) return;
    lastRef.current = { lat, lng };
    map.panTo({ lat, lng });
    if ((map.getZoom() ?? 12) < 15) {
      map.setZoom(16);
    }
  }, [map, lat, lng, active]);

  return null;
}

type FormFieldKey = 'title' | 'description' | 'address' | 'lat' | 'lng';

async function computeFileSha256Hex(file: File): Promise<string | null> {
  try {
    if (!window.crypto?.subtle) return null;
    const buffer = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

export function ReportIssueView({
  currentUser,
  language,
  mapsQuotaExceeded,
  onComplaintCreated,
  onSupportedExisting,
  onInspectTicket,
  onOpenAuth,
}: ReportIssueViewProps) {
  const t = getTranslations(language);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const topBannerRef = useRef<HTMLDivElement | null>(null);
  const errorBoxRef = useRef<HTMLDivElement | null>(null);
  const submittingRef = useRef(false);
  const analyzingRef = useRef(false);
  const geocodeReqRef = useRef(0);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string | null>(null);
  const [imageSha256, setImageSha256] = useState<string | null>(null);
  const [sampleImageUrl, setSampleImageUrl] = useState<string | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysisResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [citizenNotes, setCitizenNotes] = useState('');
  const [category, setCategory] = useState<IssueCategory>('Pothole & Road Damage');
  const [severity, setSeverity] = useState<IssueSeverity>('High');
  const [categoryDeptMap, setCategoryDeptMap] = useState<Record<IssueCategory, string>>(
    DEFAULT_CATEGORY_DEPARTMENT_MAP
  );

  const canUseGoogleMaps = Boolean(MAPS_API_KEY) && !mapsQuotaExceeded;
  const [locationMode, setLocationMode] = useState<'map' | 'manual'>('map');
  const [locationSource, setLocationSource] = useState<'gps' | 'map' | 'manual'>('manual');
  const [address, setAddress] = useState('');
  const [district, setDistrict] = useState(CITY_DISTRICTS[0]);
  const [latText, setLatText] = useState('');
  const [lngText, setLngText] = useState('');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeNotice, setGeocodeNotice] = useState<string | null>(null);

  const parsedLat = latText.trim() === '' ? Number.NaN : Number(latText);
  const parsedLng = lngText.trim() === '' ? Number.NaN : Number(lngText);
  const hasValidCoords =
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;
  const safeLat = hasValidCoords ? parsedLat : INITIAL_MAP_VIEWPORT.lat;
  const safeLng = hasValidCoords ? parsedLng : INITIAL_MAP_VIEWPORT.lng;

  // Duplicate complaint detection state
  const [duplicates, setDuplicates] = useState<DuplicateCandidate[]>([]);
  const [checkingDuplicates, setCheckingDuplicates] = useState(false);
  const [supportedDuplicateMsg, setSupportedDuplicateMsg] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FormFieldKey, string>>>({});
  const [createdTicket, setCreatedTicket] = useState<{ complaint: Complaint; pointsAwarded: number } | null>(null);
  const [voiceResetKey, setVoiceResetKey] = useState(0);

  const clearFieldError = (field: FormFieldKey) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  useEffect(() => {
    fetchPublicSettings()
      .then((res) => {
        if (res.categoryDepartmentMap) setCategoryDeptMap(res.categoryDepartmentMap);
      })
      .catch(() => {
        // Use default mapping
      });
  }, []);

  // Run duplicate detection automatically when category/location/image changes (debounced 450ms)
  useEffect(() => {
    if (!hasValidCoords) {
      setDuplicates([]);
      setCheckingDuplicates(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setCheckingDuplicates(true);
      try {
        const matches = await checkDuplicateComplaints({
          category,
          lat: parsedLat,
          lng: parsedLng,
          title,
          description,
          imageSha256,
        });
        if (!cancelled) {
          setDuplicates(matches);
        }
      } catch {
        if (!cancelled) {
          setDuplicates([]);
        }
      } finally {
        if (!cancelled) {
          setCheckingDuplicates(false);
        }
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [category, hasValidCoords, parsedLat, parsedLng, title, description, imageSha256]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const normalizedMime = file.type.toLowerCase() === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(normalizedMime)) {
      setAiError('Please select a JPEG, PNG, or WebP photograph.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAiError('Image file must be smaller than 5MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    void computeFileSha256Hex(file).then((sha) => setImageSha256(sha));

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setAiError('Could not read the selected image file. Please try another photo.');
        return;
      }
      setPreviewUrl(dataUrl);
      setImageBase64(dataUrl);
      setImageMimeType(normalizedMime);
      setSampleImageUrl(null);
      setAiAnalysis(null);
      setAiError(null);
    };
    reader.onerror = () => {
      setAiError('Failed to read the selected image file. Please try again.');
    };
    reader.readAsDataURL(file);
  };

  const handleSelectSample = (sample: (typeof SAMPLE_FIELD_PHOTOS)[number]) => {
    setPreviewUrl(sample.url);
    setSampleImageUrl(sample.url);
    setImageBase64(null);
    setImageMimeType(null);
    setImageSha256(null);
    setAiAnalysis(null);
    setAiError(null);
    setAddress(sample.suggestedAddress);
    setDistrict(sample.district);
    setLatText(String(sample.lat));
    setLngText(String(sample.lng));
    setLocationSource('map');
    setGpsAccuracy(null);
    setGpsError(null);
    setGeocodeNotice('Sample inspection location loaded. You can adjust the pin or click Detect My Location for live GPS.');
    clearFieldError('address');
    clearFieldError('lat');
    clearFieldError('lng');
  };

  const handleClearImage = () => {
    setPreviewUrl(null);
    setImageBase64(null);
    setImageMimeType(null);
    setImageSha256(null);
    setSampleImageUrl(null);
    setAiAnalysis(null);
    setAiError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRunAIAnalysis = async () => {
    if (analyzingRef.current) return;
    if (!imageBase64 && !sampleImageUrl) {
      setAiError('Upload a civic infrastructure photograph or pick a sample photo first.');
      return;
    }
    analyzingRef.current = true;
    setAnalyzing(true);
    setAiError(null);
    try {
      const result = await analyzeIssuePhoto({
        imageBase64: imageBase64 || undefined,
        mimeType: imageMimeType || undefined,
        sampleImageUrl: sampleImageUrl || undefined,
        notes: [description, citizenNotes].filter(Boolean).join(' ').trim() || undefined,
        language,
      });
      setAiAnalysis(result);

      if (!result.isCivicInfrastructure) {
        setAiError(
          result.rejectionReason ||
            'This image does not appear to depict a public civic infrastructure issue. Please upload a relevant outdoor infrastructure photograph.'
        );
        return;
      }

      setTitle(result.title);
      setCategory(result.category);
      setSeverity(result.severity);
      setDescription(result.description);
      clearFieldError('title');
      clearFieldError('description');
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'Gemini Vision analysis failed. Please try again.'
      );
    } finally {
      analyzingRef.current = false;
      setAnalyzing(false);
    }
  };

  const handleSupportDuplicate = async (dup: DuplicateCandidate) => {
    if (!currentUser) {
      setSubmitError('Please sign in to support an existing complaint and earn duplicate-prevention points.');
      onOpenAuth?.('login');
      return;
    }
    try {
      const res = await upvoteComplaint(dup.complaintId, true);
      onSupportedExisting(res.complaint);
      setSupportedDuplicateMsg(
        res.alreadySupported
          ? `You have already supported ${dup.complaintId}.`
          : `Supported existing complaint ${dup.complaintId}${
              res.pointsAwarded > 0 ? ` (+${res.pointsAwarded} Civic Hero pts for preventing a duplicate!)` : '.'
            }`
      );
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to support complaint.');
    }
  };

  const resolveAddressForCoords = async (lat: number, lng: number) => {
    const reqId = ++geocodeReqRef.current;
    setGeocoding(true);
    setGeocodeNotice(null);
    try {
      const res = await reverseGeocodeCoords(lat, lng);
      if (reqId !== geocodeReqRef.current) return;
      if (res.address) {
        setAddress(res.address);
        clearFieldError('address');
      }
      if (res.district && res.district.trim()) {
        setDistrict(res.district.trim());
      }
      setGeocodeNotice(
        `Address resolved via ${res.provider === 'google' ? 'Google Maps Geocoding' : 'OpenStreetMap Nominatim'}.`
      );
    } catch (err) {
      if (reqId !== geocodeReqRef.current) return;
      setGeocodeNotice(
        err instanceof Error
          ? err.message
          : 'Coordinates saved, but address lookup failed. Enter the street address or landmark manually.'
      );
    } finally {
      if (reqId === geocodeReqRef.current) {
        setGeocoding(false);
      }
    }
  };

  const applySelectedCoordinates = (
    lat: number,
    lng: number,
    source: 'gps' | 'map',
    accuracyMeters: number | null = null
  ) => {
    const roundedLat = Math.round(lat * 100000) / 100000;
    const roundedLng = Math.round(lng * 100000) / 100000;
    setLatText(roundedLat.toFixed(5));
    setLngText(roundedLng.toFixed(5));
    setLocationSource(source);
    setGpsAccuracy(accuracyMeters);
    setGpsError(null);
    clearFieldError('lat');
    clearFieldError('lng');
    void resolveAddressForCoords(roundedLat, roundedLng);
  };

  const handleMapClick = (event: MapMouseEvent) => {
    const coords = event.detail.latLng;
    if (!coords) return;
    applySelectedCoordinates(coords.lat, coords.lng, 'map', null);
  };

  const handleMarkerDragEnd = (event: { latLng?: { lat: () => number; lng: () => number } | null }) => {
    if (!event.latLng) return;
    applySelectedCoordinates(event.latLng.lat(), event.latLng.lng(), 'map', null);
  };

  const handleUseBrowserGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError(
        'Your browser does not support GPS geolocation. Click on the map or switch to Manual Entry to enter the location.'
      );
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    setGeocodeNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const acc = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
        setGpsLoading(false);
        applySelectedCoordinates(pos.coords.latitude, pos.coords.longitude, 'gps', acc);
      },
      (err) => {
        setGpsLoading(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGpsError(
            'Location permission was denied. Allow location access in your browser site settings and click Refresh Location, or place a pin on the map manually.'
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsError(
            'GPS position is currently unavailable (device location services may be disabled). Enable GPS or pick the exact spot on the map.'
          );
        } else if (err.code === err.TIMEOUT) {
          setGpsError(
            'GPS location request timed out before a fix could be obtained. Click Detect My Location again or click the map to pin the location.'
          );
        } else {
          setGpsError('Could not retrieve device GPS. Select a pin on the map or enter coordinates manually.');
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    setSubmitError(null);
    setSupportedDuplicateMsg(null);

    const nextErrors: Partial<Record<FormFieldKey, string>> = {};
    if (title.trim().length < 4) {
      nextErrors.title = 'Enter a complaint title (at least 4 characters).';
    }
    if (description.trim().length < 10) {
      nextErrors.description = 'Describe the issue in at least 10 characters.';
    }
    if (address.trim().length < 3) {
      nextErrors.address = 'Enter a street address or nearby landmark (at least 3 characters).';
    }
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      nextErrors.lat = 'Enter a valid latitude between -90 and 90.';
    }
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      nextErrors.lng = 'Enter a valid longitude between -180 and 180.';
    }

    if (aiAnalysis && !aiAnalysis.isCivicInfrastructure) {
      setFieldErrors(nextErrors);
      setSubmitError(
        'The uploaded photo was flagged as non-civic content. Remove it or upload a valid public infrastructure photograph.'
      );
      errorBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setSubmitError('Please fix the highlighted required fields before submitting your report.');
      errorBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    if (!currentUser) {
      setSubmitError('Please sign in or register as a Citizen before submitting a complaint so it links securely to your account.');
      setTimeout(() => {
        errorBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 50);
      return;
    }

    setFieldErrors({});
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const { complaint: created, pointsAwarded } = await submitComplaint({
        title: title.trim(),
        description: description.trim(),
        citizenNotes: citizenNotes.trim() || undefined,
        category,
        severity,
        location: {
          address: address.trim(),
          district,
          lat: parsedLat,
          lng: parsedLng,
          accuracyMeters: locationSource === 'gps' && gpsAccuracy ? gpsAccuracy : undefined,
          source: locationSource,
        },
        imageBase64: imageBase64 || undefined,
        imageMimeType: imageMimeType || undefined,
        sampleImageUrl: sampleImageUrl || undefined,
        aiAnalysis: aiAnalysis?.isCivicInfrastructure ? aiAnalysis : null,
      });
      setCreatedTicket({ complaint: created, pointsAwarded });
      onComplaintCreated(created, pointsAwarded);
      setTitle('');
      setDescription('');
      setCitizenNotes('');
      setAiAnalysis(null);
      setDuplicates([]);
      setSupportedDuplicateMsg(null);
      setGpsError(null);
      setGeocodeNotice(null);
      setVoiceResetKey((k) => k + 1);
      handleClearImage();
      setTimeout(() => {
        topBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 50);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit complaint. Please try again.');
      setTimeout(() => {
        errorBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 50);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const suggestedDept =
    aiAnalysis && aiAnalysis.category === category
      ? aiAnalysis.department
      : categoryDeptMap[category] || DEFAULT_CATEGORY_DEPARTMENT_MAP[category];

  const districtOptions = CITY_DISTRICTS.includes(district)
    ? CITY_DISTRICTS
    : [district, ...CITY_DISTRICTS];

  return (
    <div ref={topBannerRef} className="space-y-6">
      {!currentUser && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-sky-950 space-y-0.5">
            <p className="font-semibold text-sm">Citizen Sign-In Required for Submission</p>
            <p className="text-sky-900">
              You can upload photos, run Gemini AI triage, record voice input, and detect GPS now. Sign in or register before submitting so your complaint and Civic Hero points link to your account.
            </p>
          </div>
          {onOpenAuth && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] rounded-lg cursor-pointer"
              >
                Register Citizen
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-3.5 py-2 text-xs font-semibold text-[#0b1f3a] bg-white border border-sky-300 hover:bg-sky-100 rounded-lg cursor-pointer"
              >
                Sign In
              </button>
            </div>
          )}
        </div>
      )}

      {createdTicket && (
        <div
          role="status"
          className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-emerald-950">
                Complaint {createdTicket.complaint.id} submitted → {createdTicket.complaint.department}
              </p>
              <p className="text-xs text-emerald-800 mt-0.5">
                {createdTicket.complaint.title} · {createdTicket.complaint.location.address}
                {currentUser?.role === 'citizen' &&
                  (createdTicket.pointsAwarded > 0
                    ? ` · +${createdTicket.pointsAwarded} Civic Hero pts earned (AI-verified photo)`
                    : ' · +25 Civic Hero pts unlock upon authority verification')}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onInspectTicket && (
              <button
                type="button"
                onClick={() => onInspectTicket(createdTicket.complaint)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer"
              >
                Inspect Ticket
              </button>
            )}
            <SpeakAnnouncementButton
              language={language}
              compact
              text={
                language === 'kn'
                  ? `ದೂರು ಸಂಖ್ಯೆ ${createdTicket.complaint.id} ಯಶಸ್ವಿಯಾಗಿ ದಾಖಲಾಗಿದೆ. ಇದನ್ನು ${createdTicket.complaint.department} ಇಲಾಖೆಗೆ ಕಳುಹಿಸಲಾಗಿದೆ.`
                  : `Complaint ${createdTicket.complaint.id} has been logged and routed to ${createdTicket.complaint.department}.`
              }
            />
            <button
              type="button"
              onClick={() => setCreatedTicket(null)}
              className="text-xs font-semibold text-emerald-800 hover:text-emerald-950 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {supportedDuplicateMsg && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-4 flex items-center justify-between gap-3 text-sm text-sky-950">
          <span className="font-medium">{supportedDuplicateMsg}</span>
          <button
            type="button"
            onClick={() => setSupportedDuplicateMsg(null)}
            className="text-xs font-semibold text-sky-800 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Photo Upload + Gemini Vision Structured Inspection */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-[#0b1f3a]">
              1. Photo Evidence & Gemini Vision Inspection
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Upload a field photograph to inspect visible damage, estimate severity, and suggest the responsible department before submitting.
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />

          {!previewUrl ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full h-52 border-2 border-dashed border-slate-300 hover:border-sky-500 rounded-xl bg-slate-50/70 hover:bg-sky-50/30 transition-colors flex flex-col items-center justify-center gap-2.5 p-6 text-center cursor-pointer"
            >
              <div className="w-11 h-11 rounded-lg bg-[#0b1f3a] text-white flex items-center justify-center">
                <Upload className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#0b1f3a]">
                  Upload civic infrastructure photo
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  JPEG, PNG, or WebP up to 5 MB (+40 Civic Hero pts with AI-verified photo)
                </p>
              </div>
            </button>
          ) : (
            <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src={previewUrl}
                alt="Uploaded civic issue preview"
                referrerPolicy="no-referrer"
                className="w-full h-52 object-cover"
              />
              <button
                type="button"
                onClick={handleClearImage}
                aria-label="Remove photo"
                className="absolute top-3 right-3 w-8 h-8 rounded-lg bg-[#0b1f3a]/85 text-white hover:bg-[#0b1f3a] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div>
            <p className="text-xs font-medium text-slate-500 mb-2">
              Or test Gemini Vision with a realistic field inspection sample:
            </p>
            <div className="grid grid-cols-5 gap-2">
              {SAMPLE_FIELD_PHOTOS.map((sample) => {
                const selected = sampleImageUrl === sample.url;
                return (
                  <button
                    key={sample.label}
                    type="button"
                    onClick={() => handleSelectSample(sample)}
                    className={`text-left rounded-lg overflow-hidden border transition-all cursor-pointer ${
                      selected
                        ? 'border-sky-600 ring-2 ring-sky-500/30'
                        : 'border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <img
                      src={sample.url}
                      alt={sample.label}
                      referrerPolicy="no-referrer"
                      className="w-full h-12 object-cover"
                    />
                    <span className="block px-1 py-1 text-[10px] font-medium text-slate-700 truncate bg-white">
                      {sample.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleRunAIAnalysis}
            disabled={analyzing || (!imageBase64 && !sampleImageUrl)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 disabled:text-slate-500 rounded-lg transition-colors cursor-pointer"
          >
            {analyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Analyzing Photo with Gemini Vision...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Analyze Image with Gemini Vision</span>
              </>
            )}
          </button>

          {aiError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{aiError}</span>
            </div>
          )}

          {aiAnalysis && aiAnalysis.isCivicInfrastructure && (
            <div className="pt-4 border-t border-slate-200 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0b1f3a]">
                  Pre-Submission AI Assessment
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-sky-700 font-semibold tabular-nums">
                    {Math.round(aiAnalysis.confidence * 100)}% est.
                  </span>
                  <SpeakAnnouncementButton
                    language={language}
                    compact
                    text={aiAnalysis.summaryLocalized || aiAnalysis.description}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Detected Category</span>
                  <span className="font-semibold text-[#0b1f3a] mt-0.5 block">
                    {aiAnalysis.category}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Severity & Urgency</span>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <SeverityLabel severity={aiAnalysis.severity} />
                    <span className="text-slate-400">·</span>
                    <span className="font-medium text-slate-700">{aiAnalysis.urgency}</span>
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 block">Suggested Department</span>
                  <span className="font-semibold text-[#0b1f3a] mt-0.5 block">
                    {aiAnalysis.department}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Affected Infrastructure</span>
                  <span className="font-medium text-slate-800 mt-0.5 block">
                    {aiAnalysis.affectedInfrastructure}
                  </span>
                </div>
              </div>

              <div className="text-xs text-slate-700 space-y-2 leading-relaxed">
                <p>
                  <strong className="text-[#0b1f3a]">Visible damage:</strong> {aiAnalysis.visibleDamage}
                </p>
                <p>
                  <strong className="text-[#0b1f3a]">Why this severity:</strong>{' '}
                  {aiAnalysis.severityReasoning}
                </p>
                <p>
                  <strong className="text-[#0b1f3a]">Recommended action:</strong>{' '}
                  {aiAnalysis.recommendedAction}
                </p>
                {aiAnalysis.summaryLocalized && language === 'kn' && (
                  <p className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800">
                    <strong className="text-[#0b1f3a] block mb-0.5">ಕನ್ನಡ ಸಾರಾಂಶ:</strong>
                    {aiAnalysis.summaryLocalized}
                  </p>
                )}
              </div>

              {aiAnalysis.requiresHumanReview && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <div>
                    <strong className="font-semibold">Human Review Recommended:</strong>{' '}
                    {aiAnalysis.humanReviewReason ||
                      'Image clarity or damage scope is uncertain. Please verify category and severity manually before submitting.'}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-slate-500 flex items-center gap-1.5 pt-1 border-t border-slate-100">
                <ShieldAlert className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{t.modelEstimateNote}</span>
              </p>
            </div>
          )}
        </section>

        {/* Right Column: Form + Voice Input + Duplicate Detection + Map Picker */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-5"
        >
          <div>
            <h2 className="text-base font-semibold text-[#0b1f3a]">
              2. Complaint Details, Voice Input & Exact Location
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Auto-routed to <strong className="text-[#0b1f3a]">{suggestedDept}</strong>. Type details or use the microphone below in English, Kannada, or Hindi.
            </p>
          </div>

          <VoiceDictationButton
            key={voiceResetKey}
            language={language}
            currentDescription={description}
            onDescriptionChange={(nextDescription) => {
              setDescription(nextDescription);
              if (nextDescription.trim()) {
                clearFieldError('description');
              }
            }}
            onFirstTranscript={(spoken) => {
              if (!title.trim() && spoken.trim().length >= 4) {
                setTitle(spoken.trim().slice(0, 80));
                clearFieldError('title');
              }
            }}
            onClearText={() => {
              setDescription('');
            }}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label htmlFor="issue-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Complaint Title <span className="text-red-600">*</span>
              </label>
              <input
                id="issue-title"
                type="text"
                required
                aria-invalid={Boolean(fieldErrors.title)}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  clearFieldError('title');
                }}
                placeholder="e.g., Large pothole along Koramangala 80ft Road bus lane"
                className={`w-full px-3.5 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                  fieldErrors.title
                    ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                    : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                }`}
              />
              {fieldErrors.title && (
                <p className="mt-1 text-xs text-red-700">{fieldErrors.title}</p>
              )}
            </div>

            <div>
              <label htmlFor="issue-category" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Civic Issue Category
              </label>
              <select
                id="issue-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as IssueCategory)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              >
                {ISSUE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="issue-severity" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Estimated Severity
              </label>
              <select
                id="issue-severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as IssueSeverity)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              >
                {ISSUE_SEVERITIES.map((sev) => (
                  <option key={sev} value={sev}>
                    {sev}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="issue-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Issue Description (AI-generated or Voice / Typed) <span className="text-red-600">*</span>
              </label>
              <textarea
                id="issue-desc"
                rows={3}
                required
                aria-invalid={Boolean(fieldErrors.description)}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clearFieldError('description');
                }}
                placeholder="Describe visible damage, safety risks, or click Start Recording above in English, Kannada, or Hindi..."
                className={`w-full px-3.5 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                  fieldErrors.description
                    ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                    : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                }`}
              />
              {fieldErrors.description && (
                <p className="mt-1 text-xs text-red-700">{fieldErrors.description}</p>
              )}
            </div>

            <div className="md:col-span-2">
              <label htmlFor="citizen-notes" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Additional Citizen Context (optional)
              </label>
              <input
                id="citizen-notes"
                type="text"
                value={citizenNotes}
                onChange={(e) => setCitizenNotes(e.target.value)}
                placeholder="e.g., Landmark opposite pharmacy, worsens after rain, school zone nearby..."
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
              />
            </div>
          </div>

          {/* Duplicate Complaint Detection Panel */}
          {(checkingDuplicates || duplicates.length > 0) && (
            <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
                  <CopyCheck className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    {checkingDuplicates
                      ? 'Checking nearby reports for possible duplicates...'
                      : `Possible Duplicate Reports Found (${duplicates.length})`}
                  </span>
                </div>
                <span className="text-[11px] text-amber-800">
                  Support existing or continue filing below
                </span>
              </div>

              {duplicates.length > 0 && (
                <div className="space-y-2.5">
                  {duplicates.map((dup) => (
                    <div
                      key={dup.complaintId}
                      className="bg-white border border-amber-200/80 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-12 h-10 rounded-md overflow-hidden shrink-0 border border-slate-200">
                          <IssuePhoto
                            src={dup.imageUrl}
                            alt={dup.title}
                            category={dup.category}
                            className="w-full h-full"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-semibold text-[#0b1f3a]">
                              {dup.complaintId}
                            </span>
                            <span>·</span>
                            <StatusLabel status={dup.status} language={language} />
                            <span>·</span>
                            <span className="font-mono tabular-nums text-amber-800">
                              {Math.round(dup.similarityScore * 100)}% match
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-[#0b1f3a] truncate mt-0.5">
                            {dup.title}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{dup.reason}</p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSupportDuplicate(dup)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0b1f3a] bg-amber-100 hover:bg-amber-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        <span>Support Existing ({dup.upvotes})</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Location Picker (Interactive Google Maps + Manual Fallback) */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-sky-700" />
                <span className="text-xs font-semibold text-[#0b1f3a]">
                  Complaint GPS & Address Location
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleUseBrowserGps}
                  disabled={gpsLoading}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:bg-slate-400 rounded-lg transition-colors cursor-pointer"
                >
                  {gpsLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : locationSource === 'gps' && hasValidCoords ? (
                    <RefreshCw className="w-3.5 h-3.5" />
                  ) : (
                    <Crosshair className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {gpsLoading
                      ? 'Detecting GPS...'
                      : locationSource === 'gps' && hasValidCoords
                        ? 'Refresh Location'
                        : 'Detect My Location'}
                  </span>
                </button>

                <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setLocationMode('map')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      locationMode === 'map'
                        ? 'bg-white text-[#0b1f3a] shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Map Pin
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocationMode('manual')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      locationMode === 'manual'
                        ? 'bg-white text-[#0b1f3a] shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Manual Entry
                  </button>
                </div>
              </div>
            </div>

            {!MAPS_API_KEY && (
              <p className="text-[11px] text-slate-500">
                Google Maps API key (<code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code>) is not configured — using OpenStreetMap pin picker and Nominatim address lookup.
              </p>
            )}

            {gpsError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{gpsError}</span>
              </div>
            )}

            {(geocoding || geocodeNotice) && (
              <div className="px-3 py-2 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-center gap-2">
                {geocoding ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>Resolving street address from coordinates...</span>
                  </>
                ) : (
                  <span>{geocodeNotice}</span>
                )}
              </div>
            )}

            {locationMode === 'map' && (
              <div className="rounded-xl overflow-hidden border border-slate-200">
                <div className="h-[250px] w-full">
                  {canUseGoogleMaps ? (
                    <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="en" region="IN">
                      <GoogleMap
                        mapId="DEMO_MAP_ID"
                        defaultCenter={INITIAL_MAP_VIEWPORT}
                        defaultZoom={12}
                        gestureHandling="greedy"
                        streetViewControl={false}
                        mapTypeControl={false}
                        onClick={handleMapClick}
                        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                        className="w-full h-full"
                      >
                        <MapPanner lat={safeLat} lng={safeLng} active={hasValidCoords} />
                        {hasValidCoords && (
                          <AdvancedMarker
                            position={{ lat: parsedLat, lng: parsedLng }}
                            draggable
                            onDragEnd={handleMarkerDragEnd}
                            title="Drag pin to adjust complaint coordinates"
                          >
                            <Pin background="#0284c7" borderColor="#0b1f3a" glyphColor="#ffffff" />
                          </AdvancedMarker>
                        )}
                      </GoogleMap>
                    </APIProvider>
                  ) : (
                    <OsmPinPickerMap
                      lat={safeLat}
                      lng={safeLng}
                      hasValidCoords={hasValidCoords}
                      onSelectCoordinates={(lat, lng) => applySelectedCoordinates(lat, lng, 'map', null)}
                    />
                  )}
                </div>
                <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    {hasValidCoords
                      ? 'Click map or drag marker to refine exact coordinates'
                      : 'Click Detect My Location or click anywhere on the map to place a pin'}
                  </span>
                  <div className="flex items-center gap-2 font-mono tabular-nums text-slate-700">
                    {hasValidCoords ? (
                      <>
                        <span>
                          {parsedLat.toFixed(5)}, {parsedLng.toFixed(5)}
                        </span>
                        {locationSource === 'gps' && gpsAccuracy && (
                          <span className="text-[11px] font-sans font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            GPS ±{gpsAccuracy}m
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-400">No coordinates selected</span>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="loc-address" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Street Address or Landmark <span className="text-red-600">*</span>
                </label>
                <input
                  id="loc-address"
                  type="text"
                  required
                  aria-invalid={Boolean(fieldErrors.address)}
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    clearFieldError('address');
                  }}
                  placeholder="Detected automatically via GPS / map pin, or type street & landmark"
                  className={`w-full px-3.5 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 ${
                    fieldErrors.address
                      ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                      : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                  }`}
                />
                {fieldErrors.address && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.address}</p>
                )}
              </div>

              <div>
                <label htmlFor="loc-district" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Ward / Civic Zone
                </label>
                <select
                  id="loc-district"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600"
                >
                  {districtOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="loc-lat" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Latitude <span className="text-red-600">*</span>
                </label>
                <input
                  id="loc-lat"
                  type="number"
                  step="any"
                  required
                  aria-invalid={Boolean(fieldErrors.lat)}
                  value={latText}
                  onChange={(e) => {
                    setLatText(e.target.value);
                    setLocationSource('manual');
                    setGpsAccuracy(null);
                    clearFieldError('lat');
                  }}
                  placeholder="e.g., 12.93620"
                  className={`w-full px-3.5 py-2 text-sm font-mono tabular-nums border rounded-lg focus:outline-none focus:ring-2 ${
                    fieldErrors.lat
                      ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                      : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                  }`}
                />
                {fieldErrors.lat && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.lat}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="loc-lng" className="block text-xs font-semibold text-slate-700">
                    Longitude <span className="text-red-600">*</span>
                  </label>
                  {hasValidCoords && (
                    <button
                      type="button"
                      disabled={geocoding}
                      onClick={() => void resolveAddressForCoords(parsedLat, parsedLng)}
                      className="text-[11px] font-semibold text-sky-700 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Lookup Address
                    </button>
                  )}
                </div>
                <input
                  id="loc-lng"
                  type="number"
                  step="any"
                  required
                  aria-invalid={Boolean(fieldErrors.lng)}
                  value={lngText}
                  onChange={(e) => {
                    setLngText(e.target.value);
                    setLocationSource('manual');
                    setGpsAccuracy(null);
                    clearFieldError('lng');
                  }}
                  placeholder="e.g., 77.62640"
                  className={`w-full px-3.5 py-2 text-sm font-mono tabular-nums border rounded-lg focus:outline-none focus:ring-2 ${
                    fieldErrors.lng
                      ? 'border-red-400 focus:ring-red-500/20 focus:border-red-500'
                      : 'border-slate-300 focus:ring-sky-500/30 focus:border-sky-600'
                  }`}
                />
                {fieldErrors.lng && (
                  <p className="mt-1 text-xs text-red-700">{fieldErrors.lng}</p>
                )}
              </div>
            </div>
          </div>

          {submitError && (
            <div
              ref={errorBoxRef}
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{submitError}</span>
              </div>
              {!currentUser && onOpenAuth && (
                <button
                  type="button"
                  onClick={() => onOpenAuth('login')}
                  className="px-3 py-1 text-xs font-semibold text-white bg-[#0b1f3a] rounded-md cursor-pointer shrink-0"
                >
                  Sign In Now
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-end pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0b1f3a] hover:bg-[#122d52] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Submitting Report...</span>
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4 text-sky-400" />
                  <span>Submit Final Complaint</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
