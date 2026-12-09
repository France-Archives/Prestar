import { Navigate, useParams } from "react-router-dom";
import { ROUTES } from "@/app/routeConfig";

/** Old /staff/handover/:requestId links open the Requests page with the Handover modal. */
export default function HandoverDetailsPage() {
  const { requestId = "" } = useParams();
  const target = requestId
    ? `${ROUTES.staff.requests}?tab=release&handover=${encodeURIComponent(requestId)}`
    : `${ROUTES.staff.requests}?tab=release`;
  return <Navigate to={target} replace />;
}
