import { useRef, useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Upload,
  Camera,
  Sparkles,
  FileImage,
  Flashlight,
  Keyboard,
  X,
} from "lucide-react";

import { BigButton, StatusBanner } from "@/components/common";

import {
  uploadInvoices,
  uploadErrorMessage,
} from "./services/uploadService";
import { checkSlipImageQuality, type SlipQualityResult } from "./utils/imageQuality";

const MAX_BATCH_SIZE = 30;

type SelectedImage = {
  file: File;
  preview: string;
  quality?: SlipQualityResult;
};

export default function UploadPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const navigate = useNavigate();

  const [images, setImages] = useState<SelectedImage[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [dragActive, setDragActive] = useState(false);

  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      stopCamera();
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleFiles(files: Iterable<File>, keepCameraOpen = false) {
    const incoming = Array.from(files).filter((file) => file.type.startsWith("image/"));

    if (incoming.length === 0) {
      setError("Please select image files.");
      return;
    }

    const currentCount = images.length;
    const remaining = MAX_BATCH_SIZE - currentCount;
    if (remaining <= 0) {
      setError(`You can scan up to ${MAX_BATCH_SIZE} images at a time.`);
      if (!keepCameraOpen) stopCamera();
      return;
    }

    const slice = incoming.slice(0, remaining);
    const evaluated = await Promise.all(
      slice.map(async (file) => ({
        file,
        preview: URL.createObjectURL(file),
        quality: await checkSlipImageQuality(file),
      }))
    );
    const newTotal = currentCount + evaluated.length;
    setImages((current) => [...current, ...evaluated].slice(0, MAX_BATCH_SIZE));
    setError("");

    if (keepCameraOpen && newTotal < MAX_BATCH_SIZE) {
      setCaptureNotice(`✓ Photo #${newTotal} saved`);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = window.setTimeout(() => setCaptureNotice(null), 1600);
    } else {
      stopCamera();
    }

    if (incoming.length > remaining) {
      setError(
        `Only the first ${remaining} image${remaining === 1 ? "" : "s"} were added; the batch limit is ${MAX_BATCH_SIZE}.`
      );
    }
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files?.length) return;
    void handleFiles(e.target.files);
    e.target.value = "";
  }

  async function openCamera() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraInputRef.current?.click();
      return;
    }

    setCameraLoading(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      setCameraStream(stream);
      const videoTrack = stream.getVideoTracks()[0];
      const caps = (videoTrack?.getCapabilities?.() ?? {}) as { torch?: boolean };
      setTorchSupported(Boolean(caps.torch));
      setTorchOn(false);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 40);
    } catch (err) {
      console.error("Camera stream unavailable, using file capture fallback:", err);
      cameraInputRef.current?.click();
    } finally {
      setCameraLoading(false);
    }
  }

  async function toggleTorch() {
    if (!cameraStream) return;
    const track = cameraStream.getVideoTracks()[0];
    if (!track?.applyConstraints) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      setCameraStream(null);
      setTorchOn(false);
      setTorchSupported(false);
    }
  }

  function captureSnapshot() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || capturing) return;
    if (!video.videoWidth || !video.videoHeight) return;

    setCapturing(true);
    // Immediate visual shutter flash + gentle phone vibration feedback.
    setShutterFlash(true);
    window.setTimeout(() => setShutterFlash(false), 160);
    try {
      navigator.vibrate?.(40);
    } catch {
      // ignore if vibration is unsupported
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setCapturing(false);
      return;
    }
    ctx.drawImage(video, 0, 0);

    canvas.toBlob(
      async (blob) => {
        try {
          if (!blob) return;
          const file = new File([blob], `capture-${Date.now()}.jpg`, {
            type: "image/jpeg",
          });
          await handleFiles([file], true);
        } finally {
          setCapturing(false);
        }
      },
      "image/jpeg",
      0.92
    );
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);

    if (!e.dataTransfer.files?.length) return;
    void handleFiles(e.dataTransfer.files);
  }

  async function handleUpload() {
    if (images.length === 0) return;

    try {
      setLoading(true);
      setError("");

      const resizedImages = await Promise.all(
        images.map(({ file }) => resizeImage(file, 1600))
      );
      const results = await uploadInvoices(resizedImages);

      sessionStorage.removeItem("saved_image_base64");
      sessionStorage.removeItem("saved_image_name");
      sessionStorage.removeItem("saved_image_type");

      navigate("/dashboard/review", {
        state: { batch: results },
      });
    } catch (err) {
      console.error(err);
      setError(uploadErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  function removeImage(index: number) {
    setImages((current) => {
      URL.revokeObjectURL(current[index].preview);
      return current.filter((_, currentIndex) => currentIndex !== index);
    });
    setError("");
  }

  const qualityIssues = images.filter((img) => img.quality && !img.quality.ok);

  return (
    <div className="space-y-5 max-w-3xl">
      {/* Primary Camera Shutter + Always-visible Manual Fallback */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <BigButton
          variant="primary"
          fullWidth
          loading={cameraLoading}
          onClick={openCamera}
          icon={<Camera size={22} />}
        >
          {cameraLoading ? "Opening camera..." : "Take Photo with Camera"}
        </BigButton>

        <Link to="/dashboard/slips?tab=quick">
          <BigButton variant="secondary" fullWidth icon={<Keyboard size={20} />}>
            Enter Manually
          </BigButton>
        </Link>
      </div>

      {/* Drop / Gallery Zone */}
      <div
        className={`rounded-[14px] relative flex min-h-[148px] cursor-pointer flex-col items-center justify-center border-2 border-dashed bg-white p-5 text-center transition-all ${dragActive
          ? "border-[#C2410C] bg-[#FFF7ED]"
          : "border-[#D1D5DB] hover:border-[#9CA3AF]"
          }`}
        onClick={() => fileInputRef.current?.click()}
        onDrop={handleDrop}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
      >
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FFF7ED] text-[#C2410C]">
          <Upload size={20} />
        </div>

        <p className="mt-3 text-base font-semibold text-[#111827]">
          Choose from gallery or drop here (max {MAX_BATCH_SIZE})
        </p>

        <p className="mt-1 text-xs text-[#4B5563]">
          JPG, PNG, WEBP · Max 10MB
        </p>
      </div>

      {/* Full-Screen Slip-Framed Camera Overlay */}
      {cameraStream && (
        <div className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-black/75">
            <div className="min-w-0">
              <span className="text-sm sm:text-base font-bold block truncate">
                Keep slip inside the orange frame
              </span>
              {images.length > 0 && (
                <span className="inline-flex items-center gap-1 mt-0.5 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                  ✓ {images.length} / {MAX_BATCH_SIZE} photo{images.length === 1 ? "" : "s"} captured
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {torchSupported && (
                <button
                  type="button"
                  onClick={toggleTorch}
                  className={`min-h-[44px] min-w-[44px] rounded-xl px-3 flex items-center gap-1.5 text-sm font-semibold border cursor-pointer ${torchOn
                    ? "bg-[#F97316] text-white border-[#F97316]"
                    : "bg-white/10 text-white border-white/30"
                    }`}
                >
                  <Flashlight size={18} />
                  <span className="hidden sm:inline">Torch</span>
                </button>
              )}
              <button
                type="button"
                onClick={stopCamera}
                aria-label="Close camera"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <div className="relative flex-1 flex items-center justify-center overflow-hidden p-4">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              className="h-full w-full object-contain"
            />
            {/* Slip-shaped viewfinder guide */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 sm:inset-x-auto sm:w-[340px] top-8 bottom-8 rounded-2xl border-2 border-[#F97316] shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
            />
            {/* White shutter flash */}
            {shutterFlash && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-white/85 transition-opacity duration-150"
              />
            )}
            {/* Floating capture confirmation pill */}
            {captureNotice && (
              <div className="pointer-events-none absolute top-5 left-1/2 -translate-x-1/2 rounded-full bg-emerald-600 px-4 py-1.5 text-sm font-bold text-white shadow-lg">
                {captureNotice}
              </div>
            )}
          </div>

          <div className="p-3 sm:p-4 bg-black/85 space-y-2.5">
            {images.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {images.map((img, i) => (
                  <div
                    key={img.preview}
                    className={`relative shrink-0 h-14 w-12 rounded-lg overflow-hidden border-2 ${
                      img.quality && !img.quality.ok ? "border-amber-400" : "border-emerald-400"
                    }`}
                  >
                    <img
                      src={img.preview}
                      alt={`Captured ${i + 1}`}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute bottom-0 inset-x-0 bg-black/70 text-[9px] font-bold text-center text-white">
                      #{i + 1}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2.5 max-w-md mx-auto">
              <BigButton
                variant="primary"
                onClick={captureSnapshot}
                loading={capturing}
                disabled={images.length >= MAX_BATCH_SIZE}
                icon={<Camera size={22} />}
                className="flex-1"
              >
                {capturing ? "Saving..." : "Capture Photo"}
              </BigButton>
              {images.length > 0 && (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="min-h-[52px] shrink-0 rounded-[14px] bg-emerald-600 hover:bg-emerald-700 px-4 text-sm font-bold text-white cursor-pointer"
                >
                  Done ({images.length})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <canvas ref={canvasRef} hidden />

      <input
        ref={fileInputRef}
        hidden
        type="file"
        accept="image/*"
        multiple
        onChange={handleChange}
      />
      <input
        ref={cameraInputRef}
        hidden
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleChange}
      />

      {qualityIssues.length > 0 && (
        <StatusBanner
          tone="warning"
          title="Retake photo — some photos are unclear"
          description={qualityIssues[0]?.quality?.message || undefined}
          action={
            <button
              type="button"
              onClick={() => {
                setImages((curr) => curr.filter((img) => !img.quality || img.quality.ok));
              }}
              className="rounded-xl border border-[#92400E]/35 bg-white px-3 py-1.5 text-xs font-bold text-[#92400E] cursor-pointer"
            >
              Remove unclear photos
            </button>
          }
        />
      )}

      {/* Preview card */}
      {images.length > 0 && (
        <div className="rounded-[14px] border border-[#D1D5DB] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF7ED] text-[#C2410C]">
                <FileImage size={18} />
              </div>
              <div>
                <p className="text-base font-bold text-[#111827]">
                  {images.length} {images.length === 1 ? "photo" : "photos"} ready
                </p>
                <p className="text-xs text-[#4B5563]">
                  Scan and verify the 4 key fields.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
            {images.map(({ file, preview, quality }, index) => {
              const bad = quality && !quality.ok;
              return (
                <div
                  key={preview}
                  className={`relative overflow-hidden rounded-[12px] border bg-[#F9FAFB] ${bad ? "border-[#92400E] ring-2 ring-[#FEF3C7]" : "border-[#D1D5DB]"
                    }`}
                >
                  <img
                    src={preview}
                    alt={`Invoice ${index + 1} preview`}
                    className="h-36 w-full object-cover"
                  />
                  <div className="p-2 pr-8 space-y-0.5">
                    <p className="truncate text-xs font-semibold text-[#111827]">{file.name}</p>
                    {bad ? (
                      <p className="text-[11px] font-bold text-[#92400E]">
                        ⚠ Retake Photo
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#15803D] font-semibold">✓ Clear</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeImage(index)}
                    aria-label={`Remove ${file.name}`}
                    className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-lg bg-white/95 text-[#111827] border border-[#D1D5DB] cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="border-t border-[#E5E7EB] px-4 py-4 space-y-3">
            {error && <StatusBanner tone="problem" title={error} />}

            <div className="flex flex-col sm:flex-row gap-3 justify-end">
              <BigButton
                variant="primary"
                loading={loading}
                onClick={handleUpload}
                icon={<Sparkles size={18} />}
                className="sm:min-w-[240px]"
              >
                {loading
                  ? `Scanning (${images.length})...`
                  : `Scan Slips (${images.length})`}
              </BigButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Client-side image resizing and compression utility.
 */
function resizeImage(file: File, maxDimension: number): Promise<File> {
  return new Promise((resolve) => {
    if (!file.type.startsWith("image/") || file.size < 200 * 1024) {
      resolve(file);
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(file);
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              resolve(file);
              return;
            }
            const name = file.name.replace(/\.[^/.]+$/, "") + ".jpg";
            const resizedFile = new File([blob], name, {
              type: "image/jpeg",
              lastModified: Date.now(),
            });
            resolve(resizedFile);
          },
          "image/jpeg",
          0.85
        );
      };
      img.onerror = () => resolve(file);
      img.src = event.target?.result as string;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
}
