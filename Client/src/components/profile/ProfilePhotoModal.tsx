import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent } from "react";
import { Camera, Minus, Plus, RotateCcw, Upload } from "lucide-react";
import Alert from "@/components/feedback/Alert";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import Button from "@/components/common/Button";
import Modal from "@/components/ui/Modal";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import * as authService from "@/services/authService";
import { describeError } from "@/utils/errors";
import ProfileAvatar from "./ProfileAvatar";

interface ProfilePhotoModalProps {
  name: string;
  photoUrl?: string | null;
  onClose: () => void;
  /** Optional override for uploading the cropped avatar blob. Defaults to authService.uploadMyAvatar. */
  onUpload?: (blob: Blob) => Promise<void>;
  /** Optional override for removing the current avatar. Defaults to authService.deleteMyAvatar. */
  onRemove?: () => Promise<void>;
}

const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB before crop
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB server limit after crop
const CROP_VIEW_SIZE = 240; // px diameter of circular mask preview
const OUTPUT_SIZE = 512; // px square output

interface LoadedImage {
  url: string;
  el: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  minZoom: number;
}

function clampPan(
  pan: { x: number; y: number },
  img: LoadedImage,
  zoom: number,
): { x: number; y: number } {
  const halfW = (img.naturalWidth * zoom) / 2;
  const halfH = (img.naturalHeight * zoom) / 2;
  const radius = CROP_VIEW_SIZE / 2;
  const maxX = Math.max(0, halfW - radius);
  const maxY = Math.max(0, halfH - radius);
  return {
    x: Math.min(maxX, Math.max(-maxX, pan.x)),
    y: Math.min(maxY, Math.max(-maxY, pan.y)),
  };
}

/** Shared Profile photo modal with file validation, interactive canvas crop, and confirm dialogs. */
export default function ProfilePhotoModal({
  name,
  photoUrl = null,
  onClose,
  onUpload,
  onRemove,
}: ProfilePhotoModalProps) {
  const { refresh } = useAuth();
  const toast = useToast();
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cropStageRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const [loaded, setLoaded] = useState<LoadedImage | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmUpload, setConfirmUpload] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  // Revoke object URL on unmount or file replace
  useEffect(() => {
    return () => {
      if (loaded?.url) URL.revokeObjectURL(loaded.url);
    };
  }, [loaded]);

  // Draw live preview onto the 240x240 crop canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loaded) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = CROP_VIEW_SIZE * dpr;
    canvas.height = CROP_VIEW_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, CROP_VIEW_SIZE, CROP_VIEW_SIZE);

    const drawW = loaded.naturalWidth * zoom;
    const drawH = loaded.naturalHeight * zoom;
    const drawX = CROP_VIEW_SIZE / 2 - drawW / 2 + pan.x;
    const drawY = CROP_VIEW_SIZE / 2 - drawH / 2 + pan.y;
    ctx.drawImage(loaded.el, drawX, drawY, drawW, drawH);
  }, [loaded, zoom, pan]);

  // Non-passive wheel zoom on the crop stage
  useEffect(() => {
    const stage = cropStageRef.current;
    if (!stage || !loaded) return;
    const onWheel = (e: globalThis.WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      setZoom((prev) => {
        const next = Math.min(loaded.minZoom * 3, Math.max(loaded.minZoom, prev * factor));
        setPan((p) => clampPan(p, loaded, next));
        return next;
      });
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [loaded]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);

    if (!ACCEPTED_TYPES.has(file.type)) {
      setError("Please choose a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Image must be 5 MB or smaller before cropping.");
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const minZoom = Math.max(CROP_VIEW_SIZE / img.naturalWidth, CROP_VIEW_SIZE / img.naturalHeight);
      setLoaded({
        url,
        el: img,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        minZoom,
      });
      setZoom(minZoom);
      setPan({ x: 0, y: 0 });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError("Could not read that image file. Try another JPG, PNG, or WebP photo.");
    };
    img.src = url;
  };

  const applyZoom = useCallback(
    (nextZoom: number) => {
      if (!loaded) return;
      const clamped = Math.min(loaded.minZoom * 3, Math.max(loaded.minZoom, nextZoom));
      setZoom(clamped);
      setPan((prev) => clampPan(prev, loaded, clamped));
    },
    [loaded],
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!loaded) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      pinchStartRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
      dragStartRef.current = null;
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!loaded || !pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStartRef.current.dist > 0) {
        applyZoom(pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist));
      }
      return;
    }

    if (pointersRef.current.size === 1 && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setPan(clampPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy }, loaded, zoom));
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    if (pointersRef.current.size === 0) dragStartRef.current = null;
  };

  const handleCropKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!loaded) return;
    const step = e.shiftKey ? 15 : 5;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setPan((p) => clampPan({ x: p.x - step, y: p.y }, loaded, zoom));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setPan((p) => clampPan({ x: p.x + step, y: p.y }, loaded, zoom));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setPan((p) => clampPan({ x: p.x, y: p.y - step }, loaded, zoom));
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setPan((p) => clampPan({ x: p.x, y: p.y + step }, loaded, zoom));
    }
  };

  const exportCroppedBlob = async (): Promise<Blob> => {
    if (!loaded) throw new Error("No image selected.");
    const out = document.createElement("canvas");
    out.width = OUTPUT_SIZE;
    out.height = OUTPUT_SIZE;
    const ctx = out.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available.");

    const scale = OUTPUT_SIZE / CROP_VIEW_SIZE;
    const drawW = loaded.naturalWidth * zoom * scale;
    const drawH = loaded.naturalHeight * zoom * scale;
    const drawX = OUTPUT_SIZE / 2 - drawW / 2 + pan.x * scale;
    const drawY = OUTPUT_SIZE / 2 - drawH / 2 + pan.y * scale;
    // Drawing through canvas strips all EXIF and location metadata.
    ctx.drawImage(loaded.el, drawX, drawY, drawW, drawH);

    const toBlob = (type: string, quality: number) =>
      new Promise<Blob | null>((resolve) => out.toBlob(resolve, type, quality));

    const webp = await toBlob("image/webp", 0.85);
    if (webp && webp.type === "image/webp" && webp.size <= MAX_UPLOAD_BYTES) return webp;

    const jpeg = await toBlob("image/jpeg", 0.85);
    if (jpeg && jpeg.size <= MAX_UPLOAD_BYTES) return jpeg;

    const smallerJpeg = await toBlob("image/jpeg", 0.72);
    if (smallerJpeg && smallerJpeg.size <= MAX_UPLOAD_BYTES) return smallerJpeg;

    throw new Error("Cropped photo exceeds the 2 MB upload limit. Try another image.");
  };

  const performUpload = async () => {
    setBusy(true);
    setError(null);
    try {
      const blob = await exportCroppedBlob();
      if (onUpload) {
        await onUpload(blob);
      } else {
        await authService.uploadMyAvatar(blob);
      }
      await refresh();
      toast.success("Profile photo updated.");
      onClose();
    } catch (cause) {
      setError(describeError(cause));
      throw cause;
    } finally {
      setBusy(false);
    }
  };

  const performRemove = async () => {
    setBusy(true);
    setError(null);
    try {
      if (onRemove) {
        await onRemove();
      } else {
        await authService.deleteMyAvatar();
      }
      await refresh();
      toast.success("Profile photo removed.");
      onClose();
    } catch (cause) {
      setError(describeError(cause));
      throw cause;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Modal
        title="Profile photo"
        subtitle="Choose a clear photo of yourself."
        size="confirm"
        initialFocus="dialog"
        onClose={busy ? () => undefined : onClose}
        closeBlocked={busy}
        className="profile-modal profile-modal--photo"
      >
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={handleFileChange}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="user"
          className="sr-only"
          onChange={handleFileChange}
        />

        {error && (
          <div className="profile-photo-error">
            <Alert kind="error">{error}</Alert>
            {loaded && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmUpload(true)} disabled={busy}>
                Retry
              </Button>
            )}
          </div>
        )}

        {!loaded ? (
          <div className="profile-photo-choose">
            <ProfileAvatar name={name} photoUrl={photoUrl} size="lg" className="profile-photo-avatar" />
            <div className="profile-photo-hints">
              <p>JPG, PNG or WebP, up to 5 MB.</p>
              <p>We&apos;ll crop it to a square.</p>
            </div>
            <div className="profile-photo-actions">
              <Button
                type="button"
                variant="primary"
                className="profile-photo-primary"
                onClick={() => uploadInputRef.current?.click()}
                disabled={busy}
              >
                <Upload size={16} aria-hidden="true" />
                {photoUrl ? "Change photo" : "Upload photo"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="profile-photo-take"
                onClick={() => cameraInputRef.current?.click()}
                disabled={busy}
              >
                <Camera size={16} aria-hidden="true" />
                Take photo
              </Button>
              {photoUrl && (
                <button
                  type="button"
                  className="profile-photo-text-btn profile-photo-text-btn--danger"
                  onClick={() => setConfirmRemove(true)}
                  disabled={busy}
                >
                  Remove photo
                </button>
              )}
              <button
                type="button"
                className="profile-photo-text-btn"
                onClick={onClose}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="profile-crop-wrap">
            <div
              ref={cropStageRef}
              className="profile-crop-stage"
              role="application"
              aria-label="Crop profile photo. Drag or use arrow keys to reposition."
              tabIndex={0}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onKeyDown={handleCropKeyDown}
            >
              <canvas ref={canvasRef} className="profile-crop-canvas" width={CROP_VIEW_SIZE} height={CROP_VIEW_SIZE} />
              <div className="profile-crop-mask" aria-hidden="true" />
            </div>

            <div className="profile-crop-controls">
              <button
                type="button"
                className="profile-crop-icon-btn"
                aria-label="Zoom out"
                onClick={() => applyZoom(zoom * 0.9)}
              >
                <Minus size={16} aria-hidden="true" />
              </button>
              <label className="profile-crop-slider-label">
                <span className="sr-only">Zoom</span>
                <input
                  type="range"
                  className="profile-crop-slider"
                  min={loaded.minZoom}
                  max={loaded.minZoom * 3}
                  step={loaded.minZoom * 0.02}
                  value={zoom}
                  onChange={(e) => applyZoom(Number(e.target.value))}
                />
              </label>
              <button
                type="button"
                className="profile-crop-icon-btn"
                aria-label="Zoom in"
                onClick={() => applyZoom(zoom * 1.1)}
              >
                <Plus size={16} aria-hidden="true" />
              </button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setZoom(loaded.minZoom);
                  setPan({ x: 0, y: 0 });
                }}
              >
                <RotateCcw size={14} aria-hidden="true" />
                Reset
              </Button>
            </div>

            <div className="profile-photo-actions">
              <Button
                type="button"
                variant="primary"
                className="profile-photo-primary"
                disabled={busy}
                loading={busy}
                onClick={() => setConfirmUpload(true)}
              >
                {busy ? "Saving…" : "Save photo"}
              </Button>
              <button
                type="button"
                className="profile-photo-text-btn"
                onClick={() => uploadInputRef.current?.click()}
                disabled={busy}
              >
                Choose another photo
              </button>
              <button
                type="button"
                className="profile-photo-text-btn"
                onClick={onClose}
                disabled={busy}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Modal>

      {confirmUpload && (
        <ConfirmDialog
          title="Use this photo as your profile picture?"
          message="Your cropped 512×512 photo will replace your current profile avatar."
          confirmLabel="Use photo"
          variant="positive"
          onClose={() => setConfirmUpload(false)}
          onConfirm={performUpload}
        />
      )}

      {confirmRemove && (
        <ConfirmDialog
          title="Remove your profile photo?"
          message="Your avatar will return to your initials."
          confirmLabel="Remove photo"
          variant="destructive"
          onClose={() => setConfirmRemove(false)}
          onConfirm={performRemove}
        />
      )}
    </>
  );
}
