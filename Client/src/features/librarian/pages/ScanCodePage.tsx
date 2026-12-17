import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageHero from "@/components/layout/PageHero";
import BackButton from "@/components/navigation/BackButton";
import { ROUTES } from "@/app/routeConfig";
import * as librarianService from "@/services/librarianService";
import { describeError } from "@/utils/errors";
import QrCamera from "../components/QrCamera";

const RETRY_SAME_CODE_MS = 3000; // the camera reads the same QR every frame: ask the server about a bad one at most this often

/** Staff scan a student's pickup or return QR with the phone camera, then land on the matching desk page. */
export default function ScanCodePage() {
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const lastTried = useRef({ code: "", at: 0 });
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const onCode = useCallback(async (raw: string) => {
    const code = raw.trim();
    const now = Date.now();
    if (!code || busy.current || (code === lastTried.current.code && now - lastTried.current.at < RETRY_SAME_CODE_MS)) return;
    busy.current = true;
    lastTried.current = { code, at: now };
    setChecking(true);
    setError(null);
    try {
      const found = await librarianService.lookupDeskCode(code);
      if (!mounted.current) return;
      const q = `code=${encodeURIComponent(code)}`;
      navigate(found.kind === "RETURN" ? `${ROUTES.staff.returns}?${q}` : `${ROUTES.staff.requests}?tab=release&${q}`);
    } catch (e) {
      if (!mounted.current) return;
      setError(describeError(e));
      setChecking(false);
      busy.current = false;
    }
  }, [navigate]);

  return (
    <div className="page qr-scan-page">
      <PageHero
        compact
        leading={<BackButton fallback={ROUTES.staff.dashboard} />}
        title="Scan student QR"
        description="Point the camera at the student's pickup or return code."
      />
      <div className="qr-scan">
        <QrCamera onCode={(code) => void onCode(code)} />
        <p className="qr-scan__status" role="status" aria-live="polite">
          {checking ? "Checking the code…" : error ? null : "Looking for a QR code…"}
        </p>
        {error && <p className="qr-scan__error" role="alert">{error} Scan another code to try again.</p>}
      </div>
    </div>
  );
}
