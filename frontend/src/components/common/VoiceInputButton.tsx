import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { parseVoiceSlipTranscript, type ParsedVoiceSlip } from "@/lib/voiceParser";
import { StatusBanner } from "./StatusBanner";

interface Props {
  onParsed: (parsed: ParsedVoiceSlip) => void;
  className?: string;
}

const SILENCE_STOP_MS = 2500;
const NO_SPEECH_STOP_MS = 8000;
const MAX_LISTEN_MS = 20000;

/**
 * Assistive microphone pre-fill control.
 * Uses continuous SpeechRecognition with interim live preview, manual stop toggle,
 * and automatic silence/timeout stop so it neither cuts off mid-sentence nor hangs open.
 * NEVER auto-submits — callers only pre-fill fields and ask user to confirm visually.
 */
export function VoiceInputButton({ onParsed, className = "" }: Props) {
  const [listening, setListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [draftSpeech, setDraftSpeech] = useState("");
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  const recognitionRef = useRef<any>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const noSpeechTimerRef = useRef<number | null>(null);
  const maxTimerRef = useRef<number | null>(null);
  const finalTranscriptRef = useRef("");
  const interimTranscriptRef = useRef("");
  const committedRef = useRef(false);
  const stoppingRef = useRef(false);

  const SpeechRecognitionCtor =
    typeof window !== "undefined"
      ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
      : null;

  const clearTimers = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (noSpeechTimerRef.current !== null) {
      window.clearTimeout(noSpeechTimerRef.current);
      noSpeechTimerRef.current = null;
    }
    if (maxTimerRef.current !== null) {
      window.clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
  }, []);

  const commitCapturedSpeech = useCallback(() => {
    if (committedRef.current) return;
    const combined = `${finalTranscriptRef.current} ${interimTranscriptRef.current}`.trim();
    if (!combined) return;
    committedRef.current = true;
    const parsed = parseVoiceSlipTranscript(combined);
    setStatusNote(`Heard: "${combined}"`);
    setErrorNote(null);
    onParsed(parsed);
  }, [onParsed]);

  const stopListening = useCallback(
    (applyCaptured = true) => {
      clearTimers();
      stoppingRef.current = true;
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.stop();
        } catch {
          try {
            rec.abort();
          } catch {
            // ignore
          }
        }
      }
      if (applyCaptured) {
        commitCapturedSpeech();
      }
      setListening(false);
      setLiveTranscript("");
    },
    [clearTimers, commitCapturedSpeech],
  );

  useEffect(() => {
    return () => {
      clearTimers();
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      if (rec) {
        try {
          rec.abort();
        } catch {
          // ignore
        }
      }
    };
  }, [clearTimers]);

  const handleListen = () => {
    if (listening) {
      stopListening(true);
      return;
    }

    if (!SpeechRecognitionCtor) {
      setFallbackOpen((prev) => !prev);
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = "en-IN";
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognitionRef.current = recognition;
      finalTranscriptRef.current = "";
      interimTranscriptRef.current = "";
      committedRef.current = false;
      stoppingRef.current = false;

      setListening(true);
      setLiveTranscript("");
      setStatusNote(null);
      setErrorNote(null);

      // Stop if no speech is detected within NO_SPEECH_STOP_MS
      noSpeechTimerRef.current = window.setTimeout(() => {
        if (!finalTranscriptRef.current && !interimTranscriptRef.current) {
          setErrorNote("No speech detected. Try speaking closer or type below.");
          setFallbackOpen(true);
          stopListening(false);
        }
      }, NO_SPEECH_STOP_MS);

      // Hard cap so mic never remains open indefinitely
      maxTimerRef.current = window.setTimeout(() => {
        stopListening(true);
      }, MAX_LISTEN_MS);

      recognition.onresult = (event: any) => {
        if (noSpeechTimerRef.current !== null) {
          window.clearTimeout(noSpeechTimerRef.current);
          noSpeechTimerRef.current = null;
        }

        let finals = "";
        let interims = "";
        for (let i = 0; i < event.results.length; i++) {
          const segment = event.results[i]?.[0]?.transcript ?? "";
          if (event.results[i].isFinal) {
            finals += `${segment} `;
          } else {
            interims += `${segment} `;
          }
        }

        finalTranscriptRef.current = finals.trim();
        interimTranscriptRef.current = interims.trim();
        const combined = `${finalTranscriptRef.current} ${interimTranscriptRef.current}`.trim();
        setLiveTranscript(combined);

        // Reset silence auto-stop timer after each detected word/phrase
        if (combined) {
          if (silenceTimerRef.current !== null) {
            window.clearTimeout(silenceTimerRef.current);
          }
          silenceTimerRef.current = window.setTimeout(() => {
            stopListening(true);
          }, SILENCE_STOP_MS);
        }
      };

      recognition.onerror = (event: any) => {
        const err = event?.error;
        if (err === "aborted" && stoppingRef.current) return;

        clearTimers();
        recognitionRef.current = null;
        setListening(false);
        setLiveTranscript("");

        if (err === "not-allowed" || err === "service-not-allowed") {
          setErrorNote("Microphone permission denied. Allow mic access or type below.");
        } else if (err === "no-speech") {
          setErrorNote("No speech detected. Tap Voice Fill again or type below.");
        } else if (err === "audio-capture") {
          setErrorNote("No microphone found. Use the text box below instead.");
        } else if (err === "network") {
          setErrorNote("Voice recognition network error. Type or use your keyboard mic below.");
        } else {
          setErrorNote("Could not detect voice cleanly. You can type or use your keyboard mic below.");
        }
        setFallbackOpen(true);
      };

      recognition.onend = () => {
        clearTimers();
        recognitionRef.current = null;
        commitCapturedSpeech();
        setListening(false);
        setLiveTranscript("");
      };

      recognition.start();
    } catch {
      clearTimers();
      recognitionRef.current = null;
      setListening(false);
      setLiveTranscript("");
      setErrorNote("Voice recognition could not start. Type or use your keyboard mic below.");
      setFallbackOpen(true);
    }
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleListen}
          className={`min-h-[44px] rounded-[12px] border px-3.5 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
            listening
              ? "bg-[#B91C1C] text-white border-[#B91C1C] animate-pulse"
              : "bg-[#FFF7ED] text-[#C2410C] border-[#C2410C]/40 hover:bg-[#FFEDD5]"
          }`}
        >
          {listening ? <MicOff size={15} /> : <Mic size={15} />}
          {listening ? "Stop Listening" : "Voice Fill (Mic)"}
        </button>

        {listening && (
          <span className="text-[11px] font-medium text-[#C2410C]">
            Listening... auto-stops after pause
          </span>
        )}

        {!SpeechRecognitionCtor && (
          <span className="text-[11px] text-[#4B5563]">
            You can also use your phone keyboard mic
          </span>
        )}
      </div>

      {listening && liveTranscript && (
        <div className="rounded-[10px] border border-[#FDBA74] bg-[#FFF7ED] px-3 py-2 text-xs text-[#9A3412]">
          <span className="font-bold">Hearing:</span> {liveTranscript}
        </div>
      )}

      {errorNote && (
        <StatusBanner
          tone="warning"
          title={errorNote}
        />
      )}

      {statusNote && (
        <StatusBanner
          tone="warning"
          title="Please check — fields pre-filled from voice"
          description={`${statusNote}. Review all fields before saving.`}
        />
      )}

      {fallbackOpen && (
        <div className="rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] p-3 space-y-2">
          <p className="text-xs font-semibold text-[#111827]">
            Speak or type (or use keyboard mic):
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={draftSpeech}
              onChange={(e) => setDraftSpeech(e.target.value)}
              placeholder='e.g. "Sharma Transport 2000 ka diesel"'
              className="flex-1 min-h-[44px] rounded-[10px] border border-[#D1D5DB] bg-white px-3 text-sm text-[#111827]"
            />
            <button
              type="button"
              onClick={() => {
                if (!draftSpeech.trim()) return;
                const parsed = parseVoiceSlipTranscript(draftSpeech);
                setStatusNote(`Filled: "${draftSpeech.trim()}"`);
                setErrorNote(null);
                onParsed(parsed);
                setDraftSpeech("");
                setFallbackOpen(false);
              }}
              className="min-h-[44px] rounded-[10px] bg-[#C2410C] text-white px-3.5 text-xs font-bold cursor-pointer"
            >
              Pre-fill
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
