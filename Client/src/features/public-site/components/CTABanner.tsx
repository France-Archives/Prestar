import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import "../styles/landing.css";

export default function CTABanner() {
  return (
    <div className="cta-screen-wrap">
      <div className="cta-banner-inner">
        <div className="cta-banner__content">
          <h2 className="cta-banner__headline">Ready to borrow?</h2>
          <p className="cta-banner__lead">
            Join university students borrowing textbooks online. Set up your verified student account with your school email.
          </p>
          <div className="cta-banner__actions">
            <Link to={ROUTES.signup} className="hero-btn-primary" aria-label="Create account">
              <span>Create account</span>
              <ArrowRight size={18} className="hero-btn-primary__arrow" aria-hidden="true" />
            </Link>
            <Link to={ROUTES.contact} className="cta-banner__login-link">
              Questions? Contact the library
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
