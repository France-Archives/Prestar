import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, CameraOff, RotateCcw } from "lucide-react";
import Button from "@/components/common/Button";
import { COR_UPLOAD } from "@/utils/constants";

type Phase = "idle" | "starting" | "live" | "captured";

interface CorCameraCaptureProps {
  /** Called with the captured photo, or null after "Retake". The page validates and submits it. */
  onCapture: (file: File | null) => void;
  disabled?: boolean;
  documentLabel?: string;
  allowUploadFallback?: boolean;
  /** Optional submit button rendered next to Retake in the sticky action bar. */
  submitAction?: ReactNode;
  /** Optional secondary link (e.g., Cancel text link) rendered in the bar. */
  cancelAction?: ReactNode;
}

const MAX_SIDE = 1600; // longest edge of the saved photo: small file, text still readable
const QUALITY_STEPS = [0.9, 0.8, 0.7, 0.6, 0.5]; // retry lower quality if the photo is over the upload size limit
const EXPOSURE_WARMUP_MS = 1000; // wait ~1s after video starts playing so camera auto-exposure adjusts
const MIN_AVG_BRIGHTNESS = 18; // 0..255 perceived luminance threshold below which a frame is nearly black

function measureAverageBrightness(ctx: CanvasRenderingContext2D, width: number, height: number): number {
  const { data } = ctx.getImageData(0, 0, width, height);
  let sum = 0;
  let count = 0;
  // Sample every 4th pixel for fast, accurate luminance check.
  for (let i = 0; i < data.length; i += 16) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    count++;
  }
  return count > 0 ? sum / count : 0;
}

/** Turns a getUserMedia failure into a clear, context-appropriate message. */
function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera access is needed to photograph your COR. Allow camera permission in your browser settings, then try again.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "No camera was found on this device. Connect or enable a camera to take a photo of your COR.";
    case "NotReadableError":
    case "AbortError":
      return "Your camera is in use by another app or tab. Close it and try again.";
    default:
      return "Camera access is needed, but the camera could not be started. Try again.";
  }
}

/**
 * Live camera preview + capture. Taking a photo does NOT verify or approve anything; the containing workflow
 * decides how the captured file is used.
 */
export default function CorCameraCapture({
  onCapture,
  disabled = false,
  documentLabel = "COR",
  submitAction,
  cancelAction,
}: CorCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const warmupTimerRef = useRef<number | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [cameraReady, setCameraReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [darkPhotoError, setDarkPhotoError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ url: string; name: string; sizeKb: number } | null>(null);

  // getUserMedia only exists on HTTPS pages (or localhost) and in browsers with a camera API.
  const supported = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

  const clearWarmupTimer = useCallback(() => {
    if (warmupTimerRef.current !== null) {
      window.clearTimeout(warmupTimerRef.current);
      warmupTimerRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    clearWarmupTimer();
    setCameraReady(false);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [clearWarmupTimer]);

  // Safety net: the camera is always released when this component goes away (tab switch, route change, submit).
  useEffect(() => stopCamera, [stopCamera]);

  // Free the preview image URL when the photo is replaced or the component unmounts.
  useEffect(() => {
    return () => {
      if (photo) URL.revokeObjectURL(photo.url);
    };
  }, [photo]);

  const startCamera = async () => {
    if (!supported) {
      setError("Camera access is needed, but this browser or connection cannot open the camera (HTTPS or localhost required).");
      return;
    }
    clearWarmupTimer();
    setCameraReady(false);
    setError(null);
    setDarkPhotoError(null);
    setPhase("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // ideal = a preference, never a hard requirement: rear camera on phones, any camera on laptops.
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stopCamera(); // unmounted while the permission prompt was open
        return;
      }
      video.srcObject = stream;
      await video.play();

      // Wait until the video has valid dimensions and decoded frame data, then ~1s for auto-exposure.
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        await new Promise<void>((resolve) => {
          const onReady = () => {
            if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
              video.removeEventListener("loadeddata", onReady);
              video.removeEventListener("playing", onReady);
              resolve();
            }
          };
          video.addEventListener("loadeddata", onReady);
          video.addEventListener("playing", onReady);
          window.setTimeout(() => {
            video.removeEventListener("loadeddata", onReady);
            video.removeEventListener("playing", onReady);
            resolve();
          }, 2500);
        });
      }

      if (!streamRef.current) return;
      setPhase("live");
      warmupTimerRef.current = window.setTimeout(() => {
        warmupTimerRef.current = null;
        if (
          streamRef.current
          && videoRef.current
          && videoRef.current.readyState >= 2
          && videoRef.current.videoWidth > 0
          && videoRef.current.videoHeight > 0
        ) {
          setCameraReady(true);
        }
      }, EXPOSURE_WARMUP_MS);
    } catch (err) {
      stopCamera();
      setPhase("idle");
      setError(describeCameraError(err));
    }
  };

  const turnOff = () => {
    stopCamera();
    setPhase("idle");
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!cameraReady || !video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      setError("The camera is still adjusting. Wait a moment and try again.");
      return;
    }
    setError(null);
    setDarkPhotoError(null);

    // Draw the current frame to a canvas, scaled down so the longest edge is MAX_SIDE.
    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError("Could not capture the photo. Try again.");
      return;
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const avgBrightness = measureAverageBrightness(ctx, canvas.width, canvas.height);

    // Lower the JPEG quality step by step until the photo fits the upload limit.
    let blob: Blob | null = null;
    for (const quality of QUALITY_STEPS) {
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= COR_UPLOAD.MAX_BYTES) break;
    }
    if (!blob) {
      setError("Could not capture the photo. Try again.");
      return;
    }

    const file = new File([blob], `${documentLabel.toLowerCase().replace(/\s+/g, "-")}-photo-${Date.now()}.jpg`, { type: "image/jpeg" });
    stopCamera(); // photo taken: release the camera right away
    setPhoto({ url: URL.createObjectURL(file), name: file.name, sizeKb: Math.round(file.size / 1024) });
    setPhase("captured");

    if (avgBrightness < MIN_AVG_BRIGHTNESS) {
      setDarkPhotoError("Photo is too dark. Retake.");
      onCapture(null);
      return;
    }

    onCapture(file);
  };

  const retake = () => {
    stopCamera();
    setPhoto(null);
    setError(null);
    setDarkPhotoError(null);
    setPhase("idle");
    onCapture(null); // the old photo can no longer be submitted
  };

  const showVideo = phase === "live" || phase === "starting";
  const hasError = Boolean(error) || !supported;
  const errorText = error ?? "Camera access is needed, but this browser or connection cannot open the camera (HTTPS or localhost required).";

  return (
    <div className="cor-camera">
      <div className="cor-camera-stage">
        {/* The <video> stays mounted so its ref exists before the stream starts. */}
        <video
          ref={videoRef}
          className={`cor-camera-stage__media${showVideo ? "" : " cor-camera-stage__media--hidden"}`}
          hidden={!showVideo}
          playsInline
          muted
          aria-label="Live camera preview"
        />

        {phase === "captured" && photo && (
          <img
            src={photo.url}
            alt={`Captured ${documentLabel} photo preview`}
            className="cor-camera-stage__media cor-camera-stage__preview"
          />
        )}

        {/* Document guide outline shown in idle and live states */}
        {phase !== "captured" && (
          <div className="cor-camera-guide" aria-hidden="true">
            <span className="cor-camera-guide__corner cor-camera-guide__corner--tl" />
            <span className="cor-camera-guide__corner cor-camera-guide__corner--tr" />
            <span className="cor-camera-guide__corner cor-camera-guide__corner--bl" />
            <span className="cor-camera-guide__corner cor-camera-guide__corner--br" />
          </div>
        )}

        {phase === "idle" && (
          <div className="cor-camera-overlay">
            {hasError ? (
              <>
                <span className="cor-camera-overlay__icon cor-camera-overlay__icon--warn" aria-hidden="true">
                  <CameraOff size={24} strokeWidth={1.8} />
                </span>
                <p className="cor-camera-overlay__text" role="alert">{errorText}</p>
                <Button type="button" onClick={() => void startCamera()} disabled={disabled}>
                  Try again
                </Button>
              </>
            ) : (
              <>
                <span className="cor-camera-overlay__icon" aria-hidden="true">
                  <Camera size={24} strokeWidth={1.8} />
                </span>
                <p className="cor-camera-overlay__text">Take a clear photo of your {documentLabel}</p>
                <Button type="button" onClick={() => void startCamera()} disabled={disabled}>
                  Start camera
                </Button>
              </>
            )}
          </div>
        )}

        {phase === "starting" && (
          <div className="cor-camera-overlay" role="status">
            <p className="cor-camera-overlay__text">Starting camera… allow access if your browser asks.</p>
          </div>
        )}
      </div>

      {darkPhotoError ? (
        <p className="cor-camera-tip cor-camera-tip--error" role="alert">
          {darkPhotoError}
        </p>
      ) : (
        <p className="cor-camera-tip">
          {phase === "captured" && photo
            ? `Photo ready (${photo.sizeKb} KB). Check that every line is readable, then submit.`
            : phase === "live" && !cameraReady
              ? "Adjusting camera exposure…"
              : "Lay the COR flat in good light with all four corners inside the guide."}
        </p>
      )}

      <div className="cor-camera-bar">
        <div className="cor-camera-bar__left">
          {cancelAction}
        </div>
        <div className="cor-camera-bar__center">
          {phase === "live" && (
            <button
              type="button"
              className="cor-camera-shutter"
              aria-label="Capture photo"
              onClick={() => void capture()}
              disabled={disabled || !cameraReady}
            >
              <span className="cor-camera-shutter__ring" aria-hidden="true" />
              <span className="sr-only">Capture</span>
            </button>
          )}
          {phase === "captured" && (
            <div className="cor-camera-bar__actions">
              <Button type="button" variant="ghost" onClick={retake} disabled={disabled}>
                <RotateCcw size={15} aria-hidden="true" />
                Retake
              </Button>
              {submitAction}
            </div>
          )}
          {phase !== "live" && phase !== "captured" && submitAction}
        </div>
        <div className="cor-camera-bar__right">
          {phase === "live" && (
            <Button type="button" variant="ghost" size="sm" onClick={turnOff} disabled={disabled}>
              Stop camera
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}