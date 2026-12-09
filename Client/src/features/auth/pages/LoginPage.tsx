import { Link, useLocation } from "react-router-dom";
import Alert from "@/components/feedback/Alert";
import { ROUTES } from "@/app/routeConfig";
import AuthLayout from "@/layouts/AuthLayout";
import LoginForm from "../components/LoginForm";

export default function LoginPage() {
  const location = useLocation();
  const state = (location.state as { notice?: unknown; email?: unknown } | null) ?? null;
  const notice = state?.notice;
  const initialEmail = typeof state?.email === "string" ? state.email.trim() : "";
  return (
    <AuthLayout
      title="Log in to PRESTAR"
      subtitle="Use your school email."
      footer={
        <>
          New here? <Link to={ROUTES.signup}>Create a student account</Link>
          <br />
          Library staff? <Link to={ROUTES.applyLibrarian}>Apply as librarian</Link>
        </>
      }
    >
      {typeof notice === "string" && <Alert kind="ok">{notice}</Alert>}
      <LoginForm initialEmail={initialEmail} focusPassword={Boolean(initialEmail)} />
    </AuthLayout>
  );
}