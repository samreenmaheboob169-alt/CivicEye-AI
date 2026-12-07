import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Globe,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { fetchSpeechAudio, transcribeAudioBlob } from '../api';
import { getTranslations } from '../i18n';
import type { AppLanguage } from '../types';

export type SpeechLocale = 'en-IN' | 'kn-IN' | 'hi-IN';

const SPEECH_LANGUAGE_OPTIONS: Array<{
  code: SpeechLocale;
  apiLang: AppLanguage | 'hi';
  label: string;
  shortLabel: string;
}> = [
  { code: 'en-IN', apiLang: 'en', label: 'English (India)', shortLabel: 'English (en-IN)' },
  { code: 'kn-IN', apiLang: 'kn', label: 'Kannada (India)', shortLabel: 'ಕನ್ನಡ (kn-IN)' },
  { code: 'hi-IN', apiLang: 'hi', label: 'Hindi (India)', shortLabel: 'हिन्दी (hi-IN)' },
];

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

type VoiceStatus =
  | 'idle'
  | 'requesting'
  | 'listening'
  | 'transcribing'
  | 'success'
  | 'error'
  | 'unsupported';

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function hasMediaRecorderSupport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    Boolean(navigator?.mediaDevices?.getUserMedia)
  );
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'audio/webm';
}

function blobToBase64DataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read recorded audio data.'));
    };
    reader.onerror = () => reject(new Error('Failed to encode audio recording.'));
    reader.readAsDataURL(blob);
  });
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function joinClean(...parts: Array<string | undefined | null>): string {
  return parts
    .map((part) => (part ? normalizeWhitespace(part) : ''))
    .filter(Boolean)
    .join(' ');
}

function buildDeduplicatedTranscript(segments: Map<number, string>): string {
  const ordered = Array.from(segments.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, text]) => normalizeWhitespace(text))
    .filter(Boolean);

  const deduped: string[] = [];
  for (const segment of ordered) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.toLowerCase() === segment.toLowerCase()) {
      continue;
    }
    deduped.push(segment);
  }
  return deduped.join(' ').trim();
}

export interface VoiceDictationButtonProps {
  language: AppLanguage;
  currentDescription: string;
  onDescriptionChange: (nextDescription: string) => void;
  onFirstTranscript?: (spokenText: string) => void;
  onClearText?: () => void;
}

export function VoiceDictationButton({
  language,
  currentDescription,
  onDescriptionChange,
  onFirstTranscript,
  onClearText,
}: VoiceDictationButtonProps) {
  const speechSupported = Boolean(getSpeechRecognitionCtor());
  const recorderSupported = hasMediaRecorderSupport();
  const anyVoiceSupported = speechSupported || recorderSupported;

  const [selectedLocale, setSelectedLocale] = useState<SpeechLocale>(
    language === 'kn' ? 'kn-IN' : 'en-IN'
  );
  const [preferRecorderMode, setPreferRecorderMode] = useState(!speechSupported && recorderSupported);
  const [status, setStatus] = useState<VoiceStatus>(anyVoiceSupported ? 'idle' : 'unsupported');
  const [statusMessage, setStatusMessage] = useState<string>(
    anyVoiceSupported
      ? 'Click Start Recording to speak your complaint (editable before submitting).'
      : 'Voice recording is not supported in this browser. Please type your description below.'
  );
  const [recognizedPreview, setRecognizedPreview] = useState('');
  const [interimPreview, setInterimPreview] = useState('');

  const mountedRef = useRef(true);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const isStartingRef = useRef(false);
  const isListeningRef = useRef(false);
  const ignoreAbortErrorRef = useRef(false);
  const hasErrorInSessionRef = useRef(false);

  const sessionFinalsRef = useRef<Map<number, string>>(new Map());
  const latestInterimRef = useRef('');
  const baseDescriptionRef = useRef('');
  const lastAppliedDescriptionRef = useRef('');
  const currentDescriptionRef = useRef(currentDescription);

  useEffect(() => {
    currentDescriptionRef.current = currentDescription;
  }, [currentDescription]);

  // Sync default speech locale when user switches header language while idle
  useEffect(() => {
    if (!isListeningRef.current && !isStartingRef.current) {
      setSelectedLocale((prev) => {
        if (language === 'kn') return 'kn-IN';
        return prev === 'hi-IN' ? 'hi-IN' : 'en-IN';
      });
    }
  }, [language]);

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore already-stopped tracks
        }
      });
      mediaStreamRef.current = null;
    }
  }, []);

  const detachRecognition = useCallback((abortActive: boolean) => {
    const rec = recognitionRef.current;
    if (!rec) return;
    rec.onstart = null;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    recognitionRef.current = null;
    try {
      if (abortActive) {
        rec.abort();
      } else {
        rec.stop();
      }
    } catch {
      // Recognition may already be stopped
    }
  }, []);

  const detachMediaRecorder = useCallback((discard: boolean) => {
    const mr = mediaRecorderRef.current;
    if (!mr) return;
    if (discard) {
      mr.ondataavailable = null;
      mr.onstop = null;
      mr.onerror = null;
    }
    mediaRecorderRef.current = null;
    try {
      if (mr.state !== 'inactive') {
        mr.stop();
      }
    } catch {
      // Recorder already stopped
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      ignoreAbortErrorRef.current = true;
      detachRecognition(true);
      detachMediaRecorder(true);
      stopMediaTracks();
      isStartingRef.current = false;
      isListeningRef.current = false;
    };
  }, [detachMediaRecorder, detachRecognition, stopMediaTracks]);

  const applySpokenToDescription = useCallback(
    (spokenText: string) => {
      const cleanedSpoken = normalizeWhitespace(spokenText);
      if (!cleanedSpoken) return;
      const combined = joinClean(baseDescriptionRef.current, cleanedSpoken);
      if (combined === lastAppliedDescriptionRef.current) return;
      lastAppliedDescriptionRef.current = combined;
      onDescriptionChange(combined);
      onFirstTranscript?.(cleanedSpoken);
    },
    [onDescriptionChange, onFirstTranscript]
  );

  const requestMicStream = useCallback(
    async (keepStreamOpen: boolean): Promise<{ stream: MediaStream | null; error: string | null }> => {
      if (typeof window !== 'undefined' && window.isSecureContext === false) {
        return {
          stream: null,
          error: 'Microphone input requires a secure HTTPS or localhost connection.',
        };
      }
      if (typeof navigator === 'undefined') {
        return { stream: null, error: 'Voice recording is not supported in this browser.' };
      }

      if (navigator.mediaDevices?.enumerateDevices) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (devices.length > 0 && !devices.some((device) => device.kind === 'audioinput')) {
            return {
              stream: null,
              error: 'No microphone detected. Please connect a microphone and try again.',
            };
          }
        } catch {
          // Proceed to getUserMedia check
        }
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        if (keepStreamOpen) {
          return { stream: null, error: 'Audio recording is not supported in this browser.' };
        }
        return { stream: null, error: null };
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length === 0) {
          stream.getTracks().forEach((t) => t.stop());
          return {
            stream: null,
            error: 'No microphone detected. Please connect a microphone and try again.',
          };
        }
        if (keepStreamOpen) {
          mediaStreamRef.current = stream;
          return { stream, error: null };
        }
        stream.getTracks().forEach((t) => t.stop());
        return { stream: null, error: null };
      } catch (err) {
        stopMediaTracks();
        const domErr = err as { name?: string };
        const name = domErr?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
          return {
            stream: null,
            error: 'Microphone permission denied. Please enable microphone access in your browser settings.',
          };
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
          return {
            stream: null,
            error: 'No microphone detected. Please connect a microphone and try again.',
          };
        }
        if (name === 'NotReadableError' || name === 'TrackStartError') {
          return {
            stream: null,
            error: 'Microphone is currently in use by another application. Please close it and try again.',
          };
        }
        return {
          stream: null,
          error: 'Unable to access microphone. Please check your microphone connection and permissions.',
        };
      }
    },
    [stopMediaTracks]
  );

  const startMediaRecorderSession = useCallback(
    async (fallbackNotice?: string) => {
      if (!hasMediaRecorderSupport()) {
        isStartingRef.current = false;
        isListeningRef.current = false;
        setStatus('error');
        setStatusMessage('Audio recording is not supported in this browser.');
        return;
      }

      const { stream, error: micError } = await requestMicStream(true);
      if (!mountedRef.current) {
        stopMediaTracks();
        isStartingRef.current = false;
        return;
      }
      if (micError || !stream) {
        isStartingRef.current = false;
        isListeningRef.current = false;
        setStatus('error');
        setStatusMessage(micError || 'Unable to open microphone for recording.');
        return;
      }

      try {
        const chosenMime = pickSupportedAudioMime();
        const recorder = new MediaRecorder(stream, { mimeType: chosenMime });
        mediaChunksRef.current = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            mediaChunksRef.current.push(ev.data);
          }
        };

        recorder.onerror = () => {
          stopMediaTracks();
          mediaRecorderRef.current = null;
          isStartingRef.current = false;
          isListeningRef.current = false;
          if (!mountedRef.current) return;
          setStatus('error');
          setStatusMessage('Microphone recording error occurred. Please try again.');
        };

        recorder.onstop = async () => {
          stopMediaTracks();
          mediaRecorderRef.current = null;
          isStartingRef.current = false;
          isListeningRef.current = false;
          if (!mountedRef.current) return;

          const chunks = mediaChunksRef.current;
          mediaChunksRef.current = [];
          if (chunks.length === 0) {
            setStatus('error');
            setStatusMessage('No audio was captured. Speak clearly and try again.');
            return;
          }

          const blobMime = (recorder.mimeType || chosenMime).split(';')[0].trim() || 'audio/webm';
          const blob = new Blob(chunks, { type: blobMime });
          if (blob.size < 200) {
            setStatus('error');
            setStatusMessage('Recording was too short. Hold recording while speaking and then stop.');
            return;
          }

          setStatus('transcribing');
          setStatusMessage('Transcribing recorded audio with Gemini AI...');
          try {
            const dataUrl = await blobToBase64DataUrl(blob);
            const langOption = SPEECH_LANGUAGE_OPTIONS.find((o) => o.code === selectedLocale);
            const transcript = await transcribeAudioBlob({
              audioBase64: dataUrl,
              mimeType: blobMime,
              language: langOption?.apiLang || 'en',
            });
            if (!mountedRef.current) return;
            const cleaned = normalizeWhitespace(transcript);
            if (!cleaned) {
              setStatus('error');
              setStatusMessage('No speech could be transcribed from the recording. Please try again.');
              return;
            }
            setRecognizedPreview(cleaned);
            setInterimPreview('');
            applySpokenToDescription(cleaned);
            setStatus('success');
            setStatusMessage('Audio transcribed into the description field. Review or edit before submitting.');
          } catch (err) {
            if (!mountedRef.current) return;
            setStatus('error');
            setStatusMessage(
              err instanceof Error
                ? err.message
                : 'Audio transcription failed. Type your complaint description manually below.'
            );
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
        isStartingRef.current = false;
        isListeningRef.current = true;
        setStatus('listening');
        setStatusMessage(
          fallbackNotice ||
            'Recording audio (Gemini AI transcription)... Click Stop Recording when finished.'
        );
      } catch {
        stopMediaTracks();
        isStartingRef.current = false;
        isListeningRef.current = false;
        setStatus('error');
        setStatusMessage('Unable to start microphone recorder.');
      }
    },
    [applySpokenToDescription, requestMicStream, selectedLocale, stopMediaTracks]
  );

  const startRecording = useCallback(
    async (options?: { isRetry?: boolean }) => {
      if (!anyVoiceSupported) {
        setStatus('unsupported');
        setStatusMessage('Voice recording is not supported in this browser.');
        return;
      }

      if (isStartingRef.current || isListeningRef.current || status === 'transcribing') {
        return;
      }

      isStartingRef.current = true;
      ignoreAbortErrorRef.current = false;
      hasErrorInSessionRef.current = false;
      sessionFinalsRef.current = new Map();
      latestInterimRef.current = '';

      if (options?.isRetry) {
        lastAppliedDescriptionRef.current = baseDescriptionRef.current;
        onDescriptionChange(baseDescriptionRef.current);
      } else {
        baseDescriptionRef.current = normalizeWhitespace(currentDescriptionRef.current);
        lastAppliedDescriptionRef.current = baseDescriptionRef.current;
      }

      setRecognizedPreview('');
      setInterimPreview('');
      setStatus('requesting');
      setStatusMessage('Requesting microphone access...');

      const SpeechRecCtor = getSpeechRecognitionCtor();
      if (preferRecorderMode || !SpeechRecCtor) {
        await startMediaRecorderSession();
        return;
      }

      const { error: micError } = await requestMicStream(false);
      if (!mountedRef.current) {
        stopMediaTracks();
        isStartingRef.current = false;
        return;
      }
      if (micError) {
        isStartingRef.current = false;
        isListeningRef.current = false;
        setStatus('error');
        setStatusMessage(micError);
        return;
      }

      try {
        const rec = new SpeechRecCtor();
        rec.lang = selectedLocale;
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onstart = () => {
          if (!mountedRef.current) return;
          isStartingRef.current = false;
          isListeningRef.current = true;
          setStatus('listening');
          setStatusMessage('Listening... Speak clearly, then click Stop Recording.');
        };

        rec.onresult = (event: SpeechRecognitionEventLike) => {
          if (!mountedRef.current) return;

          const interimParts: string[] = [];
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const result = event.results[i];
            const transcript = normalizeWhitespace(result[0]?.transcript || '');
            if (!transcript) continue;
            if (result.isFinal) {
              sessionFinalsRef.current.set(i, transcript);
            } else {
              interimParts.push(transcript);
            }
          }

          const finalText = buildDeduplicatedTranscript(sessionFinalsRef.current);
          const interimText = interimParts.join(' ').trim();
          latestInterimRef.current = interimText;

          setRecognizedPreview(finalText);
          setInterimPreview(interimText);

          if (finalText) {
            applySpokenToDescription(finalText);
          }
        };

        rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
          if (!mountedRef.current) return;
          const errCode = event?.error || '';

          if (errCode === 'aborted' && ignoreAbortErrorRef.current) {
            return;
          }

          hasErrorInSessionRef.current = true;
          isStartingRef.current = false;
          isListeningRef.current = false;
          stopMediaTracks();

          // Automatically switch to MediaRecorder + Gemini transcription when browser Web Speech servers are blocked
          if (
            (errCode === 'network' || errCode === 'service-not-allowed' || errCode === 'language-not-supported') &&
            hasMediaRecorderSupport()
          ) {
            detachRecognition(true);
            setPreferRecorderMode(true);
            setStatus('requesting');
            setStatusMessage('Browser speech service unavailable; switching to Gemini AI audio recording...');
            void startMediaRecorderSession(
              'Recording via microphone for Gemini AI transcription... Click Stop Recording when finished.'
            );
            return;
          }

          if (errCode === 'not-allowed') {
            setStatus('error');
            setStatusMessage('Microphone permission denied. Please enable microphone access.');
          } else if (errCode === 'audio-capture') {
            setStatus('error');
            setStatusMessage('No microphone detected. Please connect a microphone and try again.');
          } else if (errCode === 'no-speech') {
            setStatus('error');
            setStatusMessage('No speech detected. Please try again.');
          } else if (errCode === 'network') {
            setStatus('error');
            setStatusMessage('Speech recognition network error. Check your connection or switch to AI Audio Recording.');
          } else if (errCode === 'language-not-supported') {
            setStatus('error');
            setStatusMessage('Selected language is not supported by browser speech recognition.');
          } else {
            setStatus('error');
            setStatusMessage('Speech recognition stopped unexpectedly. Please try again.');
          }
        };

        rec.onend = () => {
          stopMediaTracks();
          if (recognitionRef.current === rec) {
            rec.onstart = null;
            rec.onresult = null;
            rec.onerror = null;
            rec.onend = null;
            recognitionRef.current = null;
          }
          isStartingRef.current = false;
          isListeningRef.current = false;

          if (!mountedRef.current) return;

          const finalText = buildDeduplicatedTranscript(sessionFinalsRef.current);
          const trailingInterim = normalizeWhitespace(latestInterimRef.current);
          let completedText = finalText;
          if (
            trailingInterim &&
            !finalText.toLowerCase().endsWith(trailingInterim.toLowerCase())
          ) {
            completedText = joinClean(finalText, trailingInterim);
          }
          latestInterimRef.current = '';
          setInterimPreview('');

          if (completedText) {
            setRecognizedPreview(completedText);
            applySpokenToDescription(completedText);
            if (!hasErrorInSessionRef.current) {
              setStatus('success');
              setStatusMessage('Voice converted into text. Review or edit the description below.');
            }
          } else if (!hasErrorInSessionRef.current && !ignoreAbortErrorRef.current) {
            setStatus('error');
            setStatusMessage('No speech detected. Please try again.');
          }
        };

        recognitionRef.current = rec;
        rec.start();
      } catch {
        detachRecognition(true);
        stopMediaTracks();
        isStartingRef.current = false;
        isListeningRef.current = false;
        if (hasMediaRecorderSupport()) {
          setPreferRecorderMode(true);
          await startMediaRecorderSession();
          return;
        }
        setStatus('error');
        setStatusMessage('Unable to start speech recognition. Please try again.');
      }
    },
    [
      anyVoiceSupported,
      applySpokenToDescription,
      detachRecognition,
      onDescriptionChange,
      preferRecorderMode,
      requestMicStream,
      selectedLocale,
      startMediaRecorderSession,
      status,
      stopMediaTracks,
    ]
  );

  const stopRecording = useCallback(() => {
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        detachRecognition(true);
        stopMediaTracks();
        isStartingRef.current = false;
        isListeningRef.current = false;
      }
    }

    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      try {
        mr.stop();
      } catch {
        detachMediaRecorder(true);
        stopMediaTracks();
        isStartingRef.current = false;
        isListeningRef.current = false;
      }
    } else if (!rec) {
      stopMediaTracks();
      isStartingRef.current = false;
      isListeningRef.current = false;
    }
  }, [detachMediaRecorder, detachRecognition, stopMediaTracks]);

  const handleClearText = useCallback(() => {
    if (recognitionRef.current) {
      ignoreAbortErrorRef.current = true;
      detachRecognition(true);
    }
    if (mediaRecorderRef.current) {
      detachMediaRecorder(true);
    }
    stopMediaTracks();
    isStartingRef.current = false;
    isListeningRef.current = false;
    sessionFinalsRef.current = new Map();
    latestInterimRef.current = '';
    baseDescriptionRef.current = '';
    lastAppliedDescriptionRef.current = '';
    setRecognizedPreview('');
    setInterimPreview('');
    if (anyVoiceSupported) {
      setStatus('idle');
      setStatusMessage('Click Start Recording to speak your complaint (editable before submitting).');
    }
    if (onClearText) {
      onClearText();
    } else {
      onDescriptionChange('');
    }
  }, [anyVoiceSupported, detachMediaRecorder, detachRecognition, onClearText, onDescriptionChange, stopMediaTracks]);

  const handleRetryRecording = useCallback(() => {
    if (recognitionRef.current) {
      ignoreAbortErrorRef.current = true;
      detachRecognition(true);
    }
    if (mediaRecorderRef.current) {
      detachMediaRecorder(true);
    }
    stopMediaTracks();
    isStartingRef.current = false;
    isListeningRef.current = false;
    void startRecording({ isRetry: true });
  }, [detachMediaRecorder, detachRecognition, startRecording, stopMediaTracks]);

  const isListening = status === 'listening';
  const isRequesting = status === 'requesting';
  const isTranscribing = status === 'transcribing';
  const livePreviewText = joinClean(recognizedPreview, interimPreview);
  const hasAnyText = Boolean(livePreviewText || currentDescription.trim());

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
      {/* Header row: Title + Language selector + Start/Stop controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`relative w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
              isListening
                ? 'bg-red-600 text-white'
                : status === 'unsupported'
                  ? 'bg-slate-200 text-slate-500'
                  : 'bg-[#0b1f3a] text-white'
            }`}
          >
            {isListening && (
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-lg bg-red-500 animate-ping opacity-40"
              />
            )}
            {status === 'unsupported' ? (
              <MicOff className="w-4 h-4 relative z-10" />
            ) : (
              <Mic className="w-4 h-4 relative z-10" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#0b1f3a]">
                Voice-to-Text Complaint Input
              </span>
              {isListening && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse" />
                  LIVE
                </span>
              )}
              {preferRecorderMode && recorderSupported && (
                <span className="text-[10px] font-medium text-sky-800 bg-sky-100 px-1.5 py-0.5 rounded">
                  Gemini Audio Mode
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              Speak in English, Kannada, or Hindi — editable transcript goes into Description (never auto-submitted).
            </p>
          </div>
        </div>

        {/* Language selector + Primary Mic Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="voice-lang-select">
            Voice recognition language
          </label>
          <div className="relative inline-flex items-center">
            <Globe className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
            <select
              id="voice-lang-select"
              value={selectedLocale}
              disabled={isListening || isRequesting || isTranscribing || !anyVoiceSupported}
              onChange={(e) => setSelectedLocale(e.target.value as SpeechLocale)}
              className="pl-7 pr-2.5 py-1.5 text-xs font-medium text-[#0b1f3a] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-600 disabled:opacity-60"
            >
              {SPEECH_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.shortLabel}
                </option>
              ))}
            </select>
          </div>

          {!isListening ? (
            <button
              type="button"
              onClick={() => void startRecording()}
              disabled={isRequesting || isTranscribing || !anyVoiceSupported}
              aria-label="Start Recording"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 disabled:text-slate-500 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
            >
              {isRequesting || isTranscribing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
              <span>
                {isRequesting
                  ? 'Starting...'
                  : isTranscribing
                    ? 'Transcribing...'
                    : 'Start Recording'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              aria-label="Stop Recording"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop Recording</span>
            </button>
          )}
        </div>
      </div>

      {/* Status bar + Recording animation + Action buttons (Retry / Clear / Mode Switch) */}
      <div
        role={status === 'error' || status === 'unsupported' ? 'alert' : 'status'}
        aria-live="polite"
        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${
          isListening
            ? 'bg-red-50 border-red-200 text-red-900'
            : isTranscribing
              ? 'bg-sky-50 border-sky-200 text-sky-900'
              : status === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : status === 'error' || status === 'unsupported'
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-white border-slate-200 text-slate-600'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isListening ? (
            <span className="inline-flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
              <span className="w-1 h-2 bg-red-600 rounded-xs animate-bounce [animation-delay:-0.3s]" />
              <span className="w-1 h-3.5 bg-red-600 rounded-xs animate-bounce [animation-delay:-0.15s]" />
              <span className="w-1 h-2.5 bg-red-600 rounded-xs animate-bounce" />
            </span>
          ) : isTranscribing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-700 shrink-0" />
          ) : status === 'success' ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
          ) : status === 'error' || status === 'unsupported' ? (
            <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          ) : (
            <Mic className="w-3.5 h-3.5 text-sky-700 shrink-0" />
          )}
          <span className="font-medium">{statusMessage}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {speechSupported && recorderSupported && !isListening && !isTranscribing && (
            <button
              type="button"
              onClick={() => setPreferRecorderMode((v) => !v)}
              className="px-2 py-1 text-[11px] font-medium text-sky-700 hover:underline cursor-pointer"
            >
              {preferRecorderMode ? 'Use Browser Speech' : 'Use AI Audio Mode'}
            </button>
          )}
          {anyVoiceSupported &&
            (status === 'success' || status === 'error' || Boolean(recognizedPreview)) &&
            !isListening &&
            !isTranscribing && (
              <button
                type="button"
                onClick={handleRetryRecording}
                disabled={isRequesting}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#0b1f3a] bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Retry Recording</span>
              </button>
            )}
          {hasAnyText && !isListening && !isTranscribing && (
            <button
              type="button"
              onClick={handleClearText}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 border border-slate-300 rounded-md transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear Text</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Recognized Text Preview */}
      {livePreviewText && (
        <div className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs">
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              Recognized Speech Preview
            </span>
            <span className="text-[11px] font-mono text-slate-500">{selectedLocale}</span>
          </div>
          <p className="text-slate-800 leading-relaxed">
            {recognizedPreview}
            {interimPreview && (
              <span className="text-slate-400 italic">
                {recognizedPreview ? ' ' : ''}
                {interimPreview}
              </span>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

export function SpeakAnnouncementButton({
  text,
  language,
  compact = false,
}: {
  text: string;
  language: AppLanguage;
  compact?: boolean;
}) {
  const t = getTranslations(language);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const handleStop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      handleStop();
    };
  }, [handleStop]);

  const handleSpeak = async () => {
    if (playing) {
      handleStop();
      return;
    }
    if (!text.trim()) return;

    setLoading(true);
    try {
      const { audioBase64, mimeType } = await fetchSpeechAudio(text);
      const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => {
        setPlaying(false);
        audioRef.current = null;
      };
      audio.onerror = () => {
        setPlaying(false);
        audioRef.current = null;
      };
      setPlaying(true);
      await audio.play();
    } catch {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = language === 'kn' ? 'kn-IN' : 'en-IN';
        utterance.onend = () => setPlaying(false);
        utterance.onerror = () => setPlaying(false);
        setPlaying(true);
        window.speechSynthesis.speak(utterance);
      } else {
        setPlaying(false);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleSpeak}
      disabled={loading}
      className={`inline-flex items-center gap-1.5 font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
        compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
      } ${
        playing
          ? 'bg-sky-600 text-white border-sky-700'
          : 'bg-white text-[#0b1f3a] border-slate-200 hover:border-sky-500 hover:text-sky-800'
      }`}
      title={playing ? t.stopSpeaking : t.speakStatus}
    >
      {loading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : playing ? (
        <VolumeX className="w-3.5 h-3.5" />
      ) : (
        <Volume2 className="w-3.5 h-3.5 text-sky-700" />
      )}
      <span>{playing ? t.stopSpeaking : t.speakStatus}</span>
    </button>
  );
}
