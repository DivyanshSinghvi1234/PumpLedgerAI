import { useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { parseVoiceSlipTranscript, type ParsedVoiceSlip } from "@/lib/voiceParser";
import { StatusBanner } from "./StatusBanner";

interface Props {
  onParsed: (parsed: ParsedVoiceSlip) => void;
  className?: string;
}

/**
 * Assistive microphone pre-fill control.
 * Listens once via SpeechRecognition (hi-IN / en-IN) or allows typing/keyboard-mic dictation.
 * NEVER auto-submits — callers only pre-fill fields and ask user to confirm visually.
 */
export function VoiceInputButton({ onParsed, className = "" }: Props) {
  const { lang } = useLanguage();
  const [listening, setListening] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [draftSpeech, setDraftSpeech] = useState("");
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const SpeechRecognitionCtor =
    typeof window !== "undefined"
      ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition)
      : null;

  const handleListen = () => {
    if (!SpeechRecognitionCtor) {
      setFallbackOpen((prev) => !prev);
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = lang === "en" ? "en-IN" : "hi-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      setListening(true);
      setStatusNote(null);

      recognition.onresult = (event: any) => {
        const text = event?.results?.[0]?.[0]?.transcript ?? "";
        if (text) {
          const parsed = parseVoiceSlipTranscript(text);
          setStatusNote(`Suna: "${text}"`);
          onParsed(parsed);
        }
        setListening(false);
      };

      recognition.onerror = () => {
        setListening(false);
        setFallbackOpen(true);
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognition.start();
    } catch {
      setListening(false);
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
          {listening ? "Sun rahe hain..." : "Bolkar Bharein (Mic)"}
        </button>

        {!SpeechRecognitionCtor && (
          <span className="text-[11px] text-[#4B5563]">
            Phone keyboard ka mic bhi use kar sakte hain
          </span>
        )}
      </div>

      {statusNote && (
        <StatusBanner
          tone="warning"
          title="Check karein — Voice se fields bhare gaye hain"
          description={`${statusNote}. Save dabane se pehle sab milayein.`}
        />
      )}

      {fallbackOpen && (
        <div className="rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] p-3 space-y-2">
          <p className="text-xs font-semibold text-[#111827]">
            Bolein ya type karein (keyboard mic dabayein):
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
                setStatusNote(`Bhara: "${draftSpeech.trim()}"`);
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
