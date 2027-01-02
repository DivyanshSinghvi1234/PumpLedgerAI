import { useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { AlertTriangle, Download, Printer, X } from "lucide-react";
import type { DrawCampaign, DrawPrize } from "./luckyDrawApi";
import { formatTierRange, groupPrizesIntoTiers } from "./prizeTiers";

interface LuckyDrawQrModalProps {
  campaign: DrawCampaign;
  prizes: DrawPrize[];
  defaultUrl: string;
  pumpName?: string;
  onClose: () => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type PosterFormat = "landscape" | "square";

export default function LuckyDrawQrModal({
  campaign,
  prizes,
  defaultUrl,
  pumpName,
  onClose,
}: LuckyDrawQrModalProps) {
  const [url, setUrl] = useState(defaultUrl);
  const [firmName, setFirmName] = useState(pumpName || campaign.name);
  const [format, setFormat] = useState<PosterFormat>("landscape");
  const qrWrapRef = useRef<HTMLDivElement>(null);

  const isLocalUrl =
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url);

  function getSvgMarkup(): string | null {
    const svg = qrWrapRef.current?.querySelector("svg");
    if (!svg) return null;
    return new XMLSerializer().serializeToString(svg);
  }

  function handleDownloadSvg() {
    const markup = getSvgMarkup();
    if (!markup) return;
    const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = `${campaign.slug}-qr.svg`;
    a.click();
    URL.revokeObjectURL(dlUrl);
  }

  function handlePrintPoster() {
    const svgMarkup = getSvgMarkup();
    if (!svgMarkup) return;

    const totalPrizeValue = prizes.reduce((sum, p) => sum + (Number(p.value) || 0), 0);
    const drawTimeText = campaign.draw_at
      ? new Date(campaign.draw_at).toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        }) + " IST"
      : "To Be Announced";

    const groupedTiers = groupPrizesIntoTiers(prizes);
    const isFewPrizes = groupedTiers.length > 0 && groupedTiers.length <= 6;
    const prizeRowsHtml =
      groupedTiers.length > 0
        ? groupedTiers
            .map((t) => {
              const count = t.toRank - t.fromRank + 1;
              const rightLabel =
                t.value > 0
                  ? count > 1
                    ? `${count} × ₹${t.value.toLocaleString("en-IN")}`
                    : `₹${t.value.toLocaleString("en-IN")}`
                  : count > 1
                    ? `${count} Winners`
                    : "";
              return `
          <div class="prize-row ${isFewPrizes ? "prize-row-lg" : ""}">
            <span>${formatTierRange(t)} ${escapeHtml(t.title)}</span>
            <strong>${rightLabel}</strong>
          </div>`;
            })
            .join("")
        : `
          <div class="empty-prize-hero">
            <div class="empty-prize-tag">EXCITING PRIZES TO BE WON</div>
            <div class="empty-prize-title">EXCITING PRIZES<br/>UP FOR GRABS!</div>
            <div class="empty-prize-sub">Ask at the counter or scan QR to see the latest prize list</div>
          </div>`;

    const isLandscape = format === "landscape";
    const pageCss = isLandscape
      ? "@page { size: A4 landscape; margin: 0; }"
      : "@page { size: 210mm 210mm; margin: 0; }";
    const posterWidth = isLandscape ? "297mm" : "210mm";
    const posterHeight = "210mm";

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(campaign.name)} — ${isLandscape ? "Landscape" : "Square"} Poster</title>
  <style>
    ${pageCss}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #0F2744; color: #ffffff; }
    .poster {
      width: ${posterWidth}; height: ${posterHeight}; margin: 0 auto;
      padding: ${isLandscape ? "12mm 14mm" : "10mm 11mm"};
      background: linear-gradient(135deg, #0F2744 0%, #13315C 58%, #0B1D33 100%);
      display: flex; flex-direction: column; justify-content: space-between;
      border: 7px solid #FBBF24; overflow: hidden;
    }
    .header {
      display: flex; justify-content: space-between; align-items: center; gap: 14px;
      border-bottom: 1.5px solid rgba(251,191,36,0.35); padding-bottom: 8px;
    }
    .header-left { min-width: 0; }
    .badge {
      display: inline-block; background: #ffffff; color: #0F2744; font-weight: 800;
      font-size: ${isLandscape ? "11pt" : "9.5pt"}; letter-spacing: 0.05em; text-transform: uppercase;
      padding: 4px 12px; border-radius: 999px;
    }
    .headline {
      margin-top: 6px; font-size: ${isLandscape ? "29pt" : "21pt"}; font-weight: 900; line-height: 1.06;
      color: #FBBF24; text-transform: uppercase; letter-spacing: 0.01em;
    }
    .tagline-hi {
      margin-top: 4px; font-size: ${isLandscape ? "15pt" : "12pt"}; font-weight: 800; color: #ffffff;
    }
    .ribbon {
      flex-shrink: 0; background: #F97316; color: #fff; font-weight: 800;
      font-size: ${isLandscape ? "11pt" : "8.5pt"}; padding: 8px 16px; border-radius: 10px;
      text-align: center; line-height: 1.25; white-space: nowrap;
    }
    .body {
      display: grid;
      grid-template-columns: ${isLandscape ? "1.32fr 0.68fr" : "1.18fr 0.82fr"};
      gap: ${isLandscape ? "18px" : "12px"};
      align-items: stretch; flex: 1; margin: 12px 0; min-height: 0;
    }
    .left { display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }
    .prizes {
      background: rgba(255,255,255,0.08); border: 2px solid #FBBF24;
      border-radius: 14px; padding: ${isLandscape ? "14px 18px" : "10px 12px"};
      flex: 1; display: flex; flex-direction: column; justify-content: center;
    }
    .prizes-head {
      display: flex; justify-content: space-between; align-items: center;
      border-bottom: 1px solid rgba(251,191,36,0.4); padding-bottom: 6px; margin-bottom: 8px;
      font-size: ${isLandscape ? "12.5pt" : "10pt"}; font-weight: 800; color: #FBBF24; text-transform: uppercase;
    }
    .prize-grid {
      display: grid; grid-template-columns: ${groupedTiers.length > 6 && isLandscape ? "1fr 1fr" : "1fr"};
      column-gap: 20px;
    }
    .prize-row {
      display: flex; justify-content: space-between; gap: 8px;
      padding: ${isLandscape ? "4px 0" : "3px 0"};
      font-size: ${isLandscape ? "12pt" : "10pt"};
      border-bottom: 1px solid rgba(255,255,255,0.12);
    }
    .prize-row-lg {
      padding: ${isLandscape ? "9px 0" : "6px 0"};
      font-size: ${isLandscape ? "17pt" : "12.5pt"};
      font-weight: 700;
    }
    .prize-row:last-child { border-bottom: none; }
    .empty-prize-hero {
      text-align: center; padding: ${isLandscape ? "14px 10px" : "10px 6px"};
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
    }
    .empty-prize-tag {
      display: inline-block; background: #FBBF24; color: #0F2744; font-weight: 900;
      font-size: ${isLandscape ? "10.5pt" : "8.5pt"}; padding: 4px 14px; border-radius: 999px;
      letter-spacing: 0.08em;
    }
    .empty-prize-title {
      font-size: ${isLandscape ? "28pt" : "18pt"}; font-weight: 900; line-height: 1.08; color: #ffffff;
    }
    .empty-prize-sub {
      font-size: ${isLandscape ? "11.5pt" : "9pt"}; color: #E2E8F0;
    }
    .steps {
      display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
    }
    .step {
      background: rgba(255,255,255,0.09); border: 1px solid rgba(255,255,255,0.18);
      border-radius: 10px; padding: ${isLandscape ? "8px 10px" : "6px 7px"}; text-align: center;
    }
    .step-num {
      display: inline-block; width: ${isLandscape ? "22px" : "18px"}; height: ${isLandscape ? "22px" : "18px"};
      line-height: ${isLandscape ? "22px" : "18px"}; border-radius: 999px;
      background: #FBBF24; color: #0F2744; font-weight: 900; font-size: ${isLandscape ? "10pt" : "8.5pt"};
      margin-bottom: 3px;
    }
    .step-text {
      font-size: ${isLandscape ? "9.5pt" : "8pt"}; font-weight: 700; color: #F8FAFC; line-height: 1.25;
    }
    .elig {
      display: grid; grid-template-columns: 1fr 1fr; gap: 10px;
    }
    .elig-box {
      background: #F97316; color: #fff; border-radius: 12px; padding: ${isLandscape ? "12px" : "9px"};
      text-align: center; font-weight: 900; font-size: ${isLandscape ? "14pt" : "10.5pt"};
    }
    .elig-box.diesel { background: #2563EB; }
    .right {
      background: rgba(255,255,255,0.08); border: 1.5px solid rgba(251,191,36,0.45);
      border-radius: 14px; padding: ${isLandscape ? "14px" : "10px"};
      display: flex; flex-direction: column; justify-content: space-between; align-items: center; text-align: center;
    }
    .qr-card {
      background: #ffffff; color: #0F2744; border-radius: 12px; padding: ${isLandscape ? "12px" : "9px"};
      width: 100%;
    }
    .qr-card svg { width: 100%; height: auto; max-width: ${isLandscape ? "215px" : "160px"}; display: block; margin: 0 auto; }
    .qr-label { margin-top: 6px; font-size: ${isLandscape ? "11pt" : "9pt"}; font-weight: 900; text-transform: uppercase; }
    .qr-url { margin-top: 2px; font-size: 7pt; word-break: break-all; color: #475569; }
    .draw-info { width: 100%; margin-top: 8px; }
    .draw-label { font-size: 9pt; color: #FBBF24; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; }
    .draw-time { font-size: ${isLandscape ? "14.5pt" : "11pt"}; font-weight: 900; margin: 3px 0 4px; }
    .note { font-size: ${isLandscape ? "10pt" : "8.5pt"}; line-height: 1.35; color: #E2E8F0; }
    .footer {
      text-align: center; font-size: ${isLandscape ? "8.5pt" : "7.5pt"}; color: #CBD5E1; line-height: 1.35;
      border-top: 1px solid rgba(255,255,255,0.18); padding-top: 6px;
    }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="poster">
    <div class="header">
      <div class="header-left">
        <div class="badge">${escapeHtml(firmName)}</div>
        <div class="headline">${escapeHtml(campaign.name)}</div>
        <div class="tagline-hi">तेल भरवाएं, इनाम जीतें</div>
      </div>
      <div class="ribbon">100% FREE COUPON<br/>No Extra Charge Over RSP</div>
    </div>

    <div class="body">
      <div class="left">
        <div class="prizes">
          ${
            prizes.length > 0
              ? `<div class="prizes-head">
                   <span>Prizes (${prizes.length} Winner${prizes.length > 1 ? "s" : ""})</span>
                   ${totalPrizeValue > 0 ? `<span>Total ₹${totalPrizeValue.toLocaleString("en-IN")}</span>` : ""}
                 </div>
                 <div class="prize-grid">${prizeRowsHtml}</div>`
              : prizeRowsHtml
          }
        </div>

        <div class="steps">
          <div class="step">
            <div class="step-num">1</div>
            <div class="step-text">Fuel Up<br/>Petrol / Diesel</div>
          </div>
          <div class="step">
            <div class="step-num">2</div>
            <div class="step-text">Give Mobile No.<br/>at Counter</div>
          </div>
          <div class="step">
            <div class="step-num">3</div>
            <div class="step-text">Watch Live Draw<br/>&amp; Win Prizes!</div>
          </div>
        </div>

        <div class="elig">
          <div class="elig-box">PETROL: ₹${campaign.petrol_per_coupon} = 1 Coupon</div>
          <div class="elig-box diesel">DIESEL: ₹${campaign.diesel_per_coupon} = 1 Coupon</div>
        </div>
      </div>

      <div class="right">
        <div class="qr-card">
          ${svgMarkup}
          <div class="qr-label">Scan to Check Coupons, Results &amp; Rules</div>
          <div class="qr-url">${escapeHtml(url)}</div>
        </div>
        <div class="draw-info">
          <div class="draw-label">Live Draw</div>
          <div class="draw-time">${escapeHtml(drawTimeText)}</div>
          <div class="note">
            Just tell your mobile number at the counter.<br/>
            <strong>No smartphone or app needed!</strong>
            ${campaign.whatsapp_channel_url ? `<br/><span style="color:#86EFAC;font-weight:700;">Live updates on our WhatsApp Channel!</span>` : ""}
          </div>
        </div>
      </div>
    </div>

    <div class="footer">
      <strong>Terms &amp; Conditions*:</strong> 100% free digital coupon (regular fuel RSP applies; no extra fee). Per-bill calculation; no carryover. Max 1 prize per person / mobile number. Age 18+ only; staff, family &amp; credit/bulk accounts excluded. Claim prize within 7 days with valid Govt. photo ID &amp; registered mobile verification. Non-cash prizes cannot be exchanged for cash; images for illustration only. Management may modify or cancel the scheme anytime; decision is final. Scan QR for full rules.
    </div>
  </div>
  <script>window.onload = () => setTimeout(() => window.print(), 250);</script>
</body>
</html>`;

    const win = window.open("", "_blank", "width=900,height=1000");
    if (!win) {
      alert("Pop-up blocked. Please allow pop-ups to print the poster.");
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#D1D5DB] shadow-xl overflow-hidden">
        <div className="bg-[#0F2744] text-white px-5 py-4 flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-mono uppercase tracking-widest text-amber-300">
              Built-in QR &amp; Standee
            </p>
            <h3 className="text-base font-bold">{campaign.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
            aria-label="Close QR modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {isLocalUrl && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex items-start gap-2 text-xs text-amber-900">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>
                This URL uses a local address. Replace it below with your live{" "}
                <strong>https://pumpledger-frontend.onrender.com/...</strong> URL before printing
                posters for customers!
              </span>
            </div>
          )}

          <div
            ref={qrWrapRef}
            className="mx-auto w-fit rounded-2xl border-2 border-[#0F2744] bg-white p-4"
          >
            <QRCodeSVG value={url || defaultUrl} size={200} level="M" includeMargin={false} />
          </div>

          <div className="space-y-2.5 text-xs">
            <div>
              <label className="font-semibold text-[#4B5563]">Poster Format</label>
              <div className="mt-1 grid grid-cols-2 gap-1.5 rounded-xl bg-[#F3F4F6] p-1">
                <button
                  type="button"
                  onClick={() => setFormat("landscape")}
                  className={`h-9 rounded-lg font-bold transition cursor-pointer ${
                    format === "landscape"
                      ? "bg-[#0F2744] text-white"
                      : "text-[#4B5563] hover:text-[#111827]"
                  }`}
                >
                  Landscape (A4 Wide)
                </button>
                <button
                  type="button"
                  onClick={() => setFormat("square")}
                  className={`h-9 rounded-lg font-bold transition cursor-pointer ${
                    format === "square"
                      ? "bg-[#0F2744] text-white"
                      : "text-[#4B5563] hover:text-[#111827]"
                  }`}
                >
                  Square (1:1)
                </button>
              </div>
            </div>
            <div>
              <label className="font-semibold text-[#4B5563]">Firm / Station Name on Poster</label>
              <input
                value={firmName}
                onChange={(e) => setFirmName(e.target.value)}
                className="mt-1 w-full h-9 rounded-lg border border-[#D1D5DB] px-3 text-sm"
              />
            </div>
            <div>
              <label className="font-semibold text-[#4B5563]">QR Target URL</label>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="mt-1 w-full h-9 rounded-lg border border-[#D1D5DB] px-3 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleDownloadSvg}
              className="h-11 rounded-xl border border-[#D1D5DB] bg-white hover:bg-[#F9FAFB] text-xs font-bold text-[#111827] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download size={14} /> Download QR
            </button>
            <button
              type="button"
              onClick={handlePrintPoster}
              className="h-11 rounded-xl bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Printer size={14} /> Print Poster
            </button>
          </div>
          <p className="text-[11px] text-center text-[#6B7280]">
            Tip: Place the printed poster at your office/billing counter, away from fuel nozzles.
          </p>
        </div>
      </div>
    </div>
  );
}
