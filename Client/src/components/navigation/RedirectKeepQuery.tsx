import { Navigate, useLocation } from "react-router-dom";

interface RedirectKeepQueryProps {
  to: string;
}

/**
 * Redirects to a new destination while keeping all existing query params and hash.
 * If `to` already specifies certain query params (e.g. `?tab=requests`), they take precedence.
 */
export default function RedirectKeepQuery({ to }: RedirectKeepQueryProps) {
  const location = useLocation();

  const [targetPath, targetQueryString] = to.split("?", 2);
  const targetParams = new URLSearchParams(targetQueryString ?? "");
  const currentParams = new URLSearchParams(location.search);

  // Preserve all current query params not overridden by target
  currentParams.forEach((value, key) => {
    if (!targetParams.has(key)) {
      targetParams.set(key, value);
    }
  });

  const search = targetParams.toString() ? `?${targetParams.toString()}` : "";
  const hash = location.hash || "";

  return <Navigate to={`${targetPath}${search}${hash}`} replace />;
}
