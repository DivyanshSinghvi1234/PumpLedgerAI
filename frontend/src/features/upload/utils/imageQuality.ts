export interface SlipQualityResult {
  ok: boolean;
  reasons: string[];
  message: string | null;
}

/**
 * Fast client-side check for slip photo brightness, sharpness, and framing before upload.
 */
export async function checkSlipImageQuality(file: File): Promise<SlipQualityResult> {
  if (typeof window === "undefined" || !file.type.startsWith("image/")) {
    return { ok: true, reasons: [], message: null };
  }

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const reasons: string[] = [];

        if (w > 0 && h > 0 && (w < 300 || h < 300)) {
          reasons.push("Photo kati hui ya bahut chhoti hai");
        }

        try {
          const sampleSize = 128;
          const canvas = document.createElement("canvas");
          canvas.width = sampleSize;
          canvas.height = sampleSize;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
            const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);

            let lumaSum = 0;
            let edgeSum = 0;
            let count = 0;

            for (let y = 0; y < sampleSize; y++) {
              for (let x = 0; x < sampleSize; x++) {
                const idx = (y * sampleSize + x) * 4;
                const luma =
                  0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
                lumaSum += luma;
                count++;

                if (x + 1 < sampleSize && y + 1 < sampleSize) {
                  const rightIdx = (y * sampleSize + (x + 1)) * 4;
                  const downIdx = ((y + 1) * sampleSize + x) * 4;
                  const rightLuma =
                    0.299 * data[rightIdx] +
                    0.587 * data[rightIdx + 1] +
                    0.114 * data[rightIdx + 2];
                  const downLuma =
                    0.299 * data[downIdx] +
                    0.587 * data[downIdx + 1] +
                    0.114 * data[downIdx + 2];
                  edgeSum +=
                    Math.abs(luma - rightLuma) + Math.abs(luma - downLuma);
                }
              }
            }

            const avgLuma = count > 0 ? lumaSum / count : 128;
            const avgEdge = count > 0 ? edgeSum / count : 20;

            if (avgLuma < 42) {
              reasons.push("Bahut andhera hai — roshni mein photo lein");
            } else if (avgLuma > 246) {
              reasons.push("Zyada chamak hai — angle badlein");
            }
            if (avgEdge < 6.5) {
              reasons.push("Dhundhli photo lag rahi hai");
            }
          }
        } catch {
          // Canvas inspection not supported in this runtime
        }

        if (reasons.length > 0) {
          resolve({
            ok: false,
            reasons,
            message: `Dobara photo lein: ${reasons.join(" · ")}`,
          });
          return;
        }
        resolve({ ok: true, reasons: [], message: null });
      };
      img.onerror = () => resolve({ ok: true, reasons: [], message: null });
      img.src = (ev.target?.result as string) || "";
    };
    reader.onerror = () => resolve({ ok: true, reasons: [], message: null });
    reader.readAsDataURL(file);
  });
}
