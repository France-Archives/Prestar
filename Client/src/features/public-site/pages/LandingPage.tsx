import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { homePathFor } from "@/app/routeConfig";
import { PageLoading } from "@/app/guards";
import HeroSection from "../components/HeroSection";
import HowItWorks from "../components/HowItWorks";
import WhyPrestar from "../components/WhyPrestar";
import FAQSection from "../components/FAQSection";
import CTABanner from "../components/CTABanner";
import SnapLanding from "../components/SnapLanding";

export default function LandingPage() {
  const { user, status } = useAuth();
  if (status === "loading") return <PageLoading />;
  if (user) return <Navigate to={homePathFor(user)} replace />;

  return (
    <SnapLanding>
      {/* 1: Hero */}
      <div id="snap-hero" className="snap-screen">
        <HeroSection />
      </div>

      {/* 2: How it works */}
      <div id="snap-how" className="snap-screen snap-screen--dark">
        <HowItWorks />
      </div>

      {/* 3: Why PRESTAR */}
      <div id="snap-why" className="snap-screen">
        <WhyPrestar />
      </div>

      {/* 5: FAQ */}
      <div id="snap-faq" className="snap-screen">
        <FAQSection />
      </div>

      {/* 6: Final CTA */}
      <div id="snap-cta" className="snap-screen snap-screen--final">
        <CTABanner />
      </div>
    </SnapLanding>
  );
}