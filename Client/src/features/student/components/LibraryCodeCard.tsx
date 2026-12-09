import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import Button from "@/components/common/Button";
import Card from "@/components/ui/Card";
import LoadingState from "@/components/feedback/LoadingState";
import { getDeskCode } from "@/services/reportsService";
import { describeError } from "@/utils/errors";

const VALID_AFTER_REFRESH_MS = 5 * 60_000; // the server accepts a code until ~5 minutes after refreshAt
const BAD_REFRESH_RETRY_MS = 30_000;

interface Current {
  code: string;
  refreshAt: number;
  validUntil: number;
}

// Shown to every student, including suspended or deactivated ones: they can still return books.
// `plain` drops the card frame, for use inside the "Show library code" dialog.
// `requestIds` makes a code for just those ready books (the desk then shows only them).
export default function LibraryCodeCard({ plain = false, requestIds }: { plain?: boolean; requestIds?: string[] }) {
  const idsKey = requestIds?.join(",") ?? "";
  const [current, setCurrent] = useState<Current | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<{ code: string; url: string } | null>(null);
  const seq = useRef(0);
  const latest = useRef<Current | null>(null);
  latest.current = current;

  const load = useCallback(async () => {
    const id = ++seq.current;
    try {
      const data = await (idsKey ? getDeskCode(idsKey.split(",")) : getDeskCode());
      if (id !== seq.current) return;
      const now = Date.now();
      const parsed = Date.parse(data.refreshAt);
      setCurrent({
        code: data.code,
        // A past or invalid refreshAt would refetch in a tight loop; retry once after a pause instead.
        refreshAt: Number.isFinite(parsed) && parsed > now ? parsed : now + BAD_REFRESH_RETRY_MS,
        validUntil: (Number.isFinite(parsed) ? parsed : now) + VALID_AFTER_REFRESH_MS,
      });
      setError(null);
    } catch (e) {
      if (id === seq.current) setError(describeError(e));
    }
  }, [idsKey]);

  useEffect(() => {
    void load();
    return () => { seq.current += 1; };
  }, [load]);

  // Timers pause while a phone is locked or the tab is hidden, so also check when the page comes back.
  useEffect(() => {
    const check = () => {
      const c = latest.current;
      if (!c || Date.now() >= c.validUntil) setCurrent(null);
      if (!c || Date.now() >= c.refreshAt) void load();
    };
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
    };
  }, [load]);

  useEffect(() => {
    if (!current) return;
    const now = Date.now();
    const refresh = window.setTimeout(() => void load(), Math.max(0, current.refreshAt - now));
    const expire = window.setTimeout(() => setCurrent(null), Math.max(0, current.validUntil - now));
    return () => {
      window.clearTimeout(refresh);
      window.clearTimeout(expire);
    };
  }, [current, load]);

  const code = current?.code;
  useEffect(() => {
    if (!code) return;
    let live = true;
    // Dark modules on a white quiet zone stay scannable on a phone, in dark mode too.
    QRCode.toString(code, { type: "svg", margin: 4, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } })
      .then((svg) => { if (live) setQr({ code, url: `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` }); })
      .catch(() => { if (live) setQr(null); });
    return () => { live = false; };
  }, [code]);

  const body = (
    <>
      {!current && !error && <LoadingState rows={1} />}
      {current && (
        <div className="library-code">
          {qr?.code === current.code && (
            <div className="library-code__qr-frame">
              <img className="library-code__qr" src={qr.url} width={240} height={240} alt={`QR code for library code ${current.code}`} />
            </div>
          )}
          <div className="library-code__code-group">
            <span className="library-code__label">Or give this code</span>
            <p className="library-code__text">{current.code}</p>
          </div>
        </div>
      )}
      {error && (
        <div className="stack" role="alert">
          <p className="subtle">{error}</p>
          <div><Button variant="ghost" onClick={() => void load()}>Retry</Button></div>
        </div>
      )}
    </>
  );
  if (plain) return <div className="library-code-plain">{body}</div>;
  return (
    <Card title="Your library code" note="Show this at the library desk to pick up or return books." className="library-code-card">
      {body}
    </Card>
  );
}
