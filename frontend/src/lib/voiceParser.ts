import type { FuelType, PaymentMode } from "@/types/voucher";

export interface ParsedVoiceSlip {
  rawTranscript: string;
  fuelType?: FuelType;
  paymentMode?: PaymentMode;
  amount?: number;
  liters?: number;
  vehicleHint?: string;
  customerHint?: string;
}

const FUEL_KEYWORDS: Array<[RegExp, FuelType]> = [
  [/\b(speed|xp\s?95|power|extra\s*premium)\b/i, "SPEED"],
  [/\b(diesel|hsd|डीजल)\b/i, "DIESEL"],
  [/\b(petrol|ms|पेट्रोल)\b/i, "PETROL"],
];

const MODE_KEYWORDS: Array<[RegExp, PaymentMode]> = [
  [/\b(udhaar|udhar|credit|khata|बाकी|उधार)\b/i, "CREDIT"],
  [/\b(upi|gpay|google\s*pay|phonepe|paytm|qr)\b/i, "UPI"],
  [/\b(card|swipe|edc)\b/i, "CARD"],
  [/\b(cash|nakad|nagad|नकद|कैश)\b/i, "CASH"],
];

/**
 * Deterministic voice transcript parser for pump attendant quick entry.
 * Example: "Sharma Transport 2000 ka diesel" -> { customerHint: "Sharma Transport", amount: 2000, fuelType: "DIESEL" }.
 * Assistive pre-fill ONLY: never auto-submits or mutates ledger.
 */
export function parseVoiceSlipTranscript(transcript: string): ParsedVoiceSlip {
  const raw = transcript.trim();
  const res: ParsedVoiceSlip = { rawTranscript: raw };
  if (!raw) return res;

  let working = raw.replace(/(\d),(?=\d{2,3}\b)/g, "$1");

  for (const [pattern, ft] of FUEL_KEYWORDS) {
    if (pattern.test(working)) {
      res.fuelType = ft;
      working = working.replace(pattern, " ");
      break;
    }
  }

  for (const [pattern, pm] of MODE_KEYWORDS) {
    if (pattern.test(working)) {
      res.paymentMode = pm;
      working = working.replace(pattern, " ");
      break;
    }
  }

  // Extract vehicle number (e.g. GJ12AX8910, RJ 14 GA 1234, or "gaadi 8910")
  const fullPlateMatch = working.match(/\b([a-z]{2}[\s-]?\d{1,2}[\s-]?[a-z]{0,3}[\s-]?\d{4})\b/i);
  if (fullPlateMatch) {
    res.vehicleHint = fullPlateMatch[1].replace(/[\s-]+/g, "").toUpperCase();
    working = working.replace(fullPlateMatch[0], " ");
  } else {
    const gaadiMatch = working.match(/\b(?:gaadi|gadi|vehicle|number|no\.?)\s+(\d{4})\b/i);
    if (gaadiMatch) {
      res.vehicleHint = gaadiMatch[1];
      working = working.replace(gaadiMatch[0], " ");
    }
  }

  // Extract explicit liters ("15 litre", "12.5 l", "10 liters", "20 लीटर")
  const litersMatch = working.match(/(\d+(?:\.\d+)?)\s*(?:litres?|liters?|ltrs?|l|लीटर)\b/i);
  if (litersMatch) {
    const val = Number(litersMatch[1]);
    if (Number.isFinite(val) && val > 0) res.liters = val;
    working = working.replace(litersMatch[0], " ");
  }

  // Extract explicit amount ("2000 ka", "₹500", "1500 rupay", "2000 rs")
  const amtMatch = working.match(/(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(?:ka|ke|rupay|rupees?|rs\.?|रुपये)?\b/i);
  if (amtMatch && res.liters === undefined) {
    const val = Number(amtMatch[1]);
    if (Number.isFinite(val) && val > 0) res.amount = val;
    working = working.replace(amtMatch[0], " ");
  } else if (res.amount === undefined) {
    const secondNum = working.match(/\b(\d+(?:\.\d+)?)\b/);
    if (secondNum) {
      const val = Number(secondNum[1]);
      if (Number.isFinite(val) && val >= 50) {
        res.amount = val;
        working = working.replace(secondNum[0], " ");
      }
    }
  }

  // Remove common filler words in Hindi/Hinglish/English to leave clean party name
  const cleanedCustomer = working
    .replace(/\b(ka|ki|ke|ko|se|mein|for|rs|rupay|rupees|ka\s+tel|tel|bhar\s*do|daal\s*do|slip|parchi)\b/gi, " ")
    .replace(/[^\p{L}\p{N}\s.&-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleanedCustomer.length >= 2) {
    res.customerHint = cleanedCustomer;
  }

  return res;
}
