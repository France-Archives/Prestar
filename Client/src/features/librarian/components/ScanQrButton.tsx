import { Link } from "react-router-dom";
import { ScanLine } from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import { useAuth } from "@/hooks/useAuth";
import { can } from "@/utils/permissions";

/** Dashboard hero link to the camera scan page; CSS shows it on phones only, where there is no USB scanner. */
export default function ScanQrButton() {
  const { user } = useAuth();
  if (!can(user, "CIRCULATION")) return null;
  return (
    <Link to={ROUTES.staff.scan} className="scan-qr-btn">
      <ScanLine size={16} aria-hidden="true" />
      Scan QR
    </Link>
  );
}
