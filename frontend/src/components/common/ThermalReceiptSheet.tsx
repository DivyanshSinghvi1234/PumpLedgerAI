import { useState } from "react";
import { Bluetooth, Image as ImageIcon, MessageCircle, Printer } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BigButton } from "./BigButton";
import { StatusBanner } from "./StatusBanner";
import { getWhatsAppShareUrl } from "@/lib/whatsapp";
import {
  buildSlipPlainLines,
  buildSlipWhatsAppText,
  isWebBluetoothSupported,
  printHtmlSlip,
  printViaWebBluetooth,
  renderReceiptCanvasBlob,
  type PaperWidth,
  type ThermalSlipData,
} from "@/lib/thermalPrint";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slip: ThermalSlipData | null;
}

/**
 * 3-tier thermal printing dialog:
 * 1. Clean 58mm / 80mm system print
 * 2. Web Bluetooth BLE direct print
 * 3. Share Slip Image PNG to classic-BT printer app (RawBT) or WhatsApp
 */
export function ThermalReceiptSheet({ open, onOpenChange, slip }: Props) {
  const [paperWidth, setPaperWidth] = useState<PaperWidth>(() => {
    const saved = localStorage.getItem("pump_thermal_width");
    return saved === "80mm" ? "80mm" : "58mm";
  });
  const [blePrinting, setBlePrinting] = useState(false);

  if (!slip) return null;
  const lines = buildSlipPlainLines(slip, paperWidth);
  const bleSupported = isWebBluetoothSupported();

  const handleWidthChange = (next: PaperWidth) => {
    setPaperWidth(next);
    try {
      localStorage.setItem("pump_thermal_width", next);
    } catch { /* ignore */ }
  };

  const handleBlePrint = async () => {
    setBlePrinting(true);
    try {
      await printViaWebBluetooth(slip, paperWidth);
      toast.success("Thermal slip Bluetooth printer par bheja gaya.");
    } catch (err: any) {
      toast.error(err?.message || "Bluetooth print fail hua — Share Image ya System Print try karein.");
    } finally {
      setBlePrinting(false);
    }
  };

  const handleShareImage = async () => {
    const blob = await renderReceiptCanvasBlob(slip, paperWidth);
    if (!blob) {
      toast.error("Slip image nahi ban payi.");
      return;
    }
    const file = new File([blob], `slip-${slip.slipNumber || slip.dateStr}.png`, {
      type: "image/png",
    });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Fuel Slip ${slip.slipNumber || ""}`,
        });
        return;
      } catch {
        // fallback to download
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Slip image download ho gayi — printer app mein open karke print karein.");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border border-[#D1D5DB] rounded-[16px] sm:max-w-[440px] p-5 space-y-3">
        <DialogHeader>
          <DialogTitle className="text-[20px] font-bold text-[#111827] flex items-center gap-2">
            <Printer size={20} className="text-[#C2410C]" />
            Thermal Slip Print
          </DialogTitle>
          <DialogDescription className="text-xs text-[#4B5563]">
            58mm / 80mm thermal slip preview. Classic Bluetooth ya iPhone par Share Image use karein.
          </DialogDescription>
        </DialogHeader>

        {/* Paper width selector */}
        <div className="grid grid-cols-2 gap-2 rounded-[12px] border border-[#D1D5DB] bg-[#F5F6F8] p-1">
          {(["58mm", "80mm"] as PaperWidth[]).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => handleWidthChange(w)}
              className={`min-h-[40px] rounded-[8px] text-xs font-bold cursor-pointer ${
                paperWidth === w ? "bg-[#C2410C] text-white" : "text-[#4B5563]"
              }`}
            >
              {w} Roll
            </button>
          ))}
        </div>

        {/* Monospace preview */}
        <pre className="rounded-[12px] border border-dashed border-[#D1D5DB] bg-[#FFFDF9] p-3 font-mono text-xs leading-relaxed text-[#111827] overflow-x-auto">
          {lines.join("\n")}
        </pre>

        {!bleSupported && (
          <StatusBanner
            tone="info"
            title="Classic Bluetooth / iPhone Tip"
            description="Direct BLE is browser par band hai. Share Slip Image dabakar RawBT ya Printer app par print karein."
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <BigButton
            variant="primary"
            size="md"
            onClick={() => printHtmlSlip(slip, paperWidth)}
          >
            <Printer size={16} /> System Print ({paperWidth})
          </BigButton>
          <BigButton
            variant="secondary"
            size="md"
            onClick={handleShareImage}
          >
            <ImageIcon size={16} /> Share Slip Image
          </BigButton>
          {bleSupported && (
            <BigButton
              variant="secondary"
              size="md"
              loading={blePrinting}
              onClick={handleBlePrint}
            >
              <Bluetooth size={16} /> BLE Printer
            </BigButton>
          )}
          <a
            href={getWhatsAppShareUrl(undefined, buildSlipWhatsAppText(slip))}
            target="_blank"
            rel="noreferrer"
            className="min-h-[48px] rounded-[12px] border border-[#15803D]/35 bg-[#DCFCE7] text-[#15803D] font-bold text-sm flex items-center justify-center gap-2 hover:bg-[#BBF7D0]"
          >
            <MessageCircle size={16} /> WhatsApp
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
}
