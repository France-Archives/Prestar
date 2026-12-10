import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";

interface QrCameraProps {
  /** Called with the text of every QR the camera reads; the page decides what to do with repeats. */
  onCode: (code: string) => void;
}

const SCAN_SIDE = 640; // frames are shrunk to this before decoding: fast on phones, desk QRs still read

function describeCameraError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Camera access is needed to scan the QR. Allow camera permission in your browser settings, then reload.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device.";
  if (name === "NotReadableError" || name === "AbortError") return "The camera is in use by another app or tab. Close it and reload.";
  return "The camera could not be started. Reload and try again.";
}

/** Live back-camera view that reads QR codes from the video frames. */
export default function QrCamera({ onCode }: QrCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let stopped = false;
    let frame = 0;
    let stream: MediaStream | null = null;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const tick = () => {
      if (stopped) return;
      const video = videoRef.current;
      if (video && ctx && video.readyState >= 2 && video.videoWidth) {
        const scale = Math.min(1, SCAN_SIDE / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const hit = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, {
          inversionAttempts: "dontInvert",
        });
        if (hit?.data) onCodeRef.current(hit.data);
      }
      frame = requestAnimationFrame(tick);
    };

    void (async () => {
      // getUserMedia exists only on HTTPS pages (or localhost).
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("This browser cannot open the camera here. Use the code box on the desk page instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } });
        if (stopped || !videoRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
        tick();
      } catch (e) {
        if (!stopped) setError(describeCameraError(e));
      }
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (error) return <p className="qr-scan__error" role="alert">{error}</p>;
  return (
    <div className="qr-scan__stage">
      <video ref={videoRef} className="qr-scan__video" muted playsInline aria-label="Camera view" />
      <div className="qr-scan__frame" aria-hidden="true" />
    </div>
  );
}
