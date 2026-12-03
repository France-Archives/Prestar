import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { homePathFor } from "@/app/routeConfig";
import { PageLoading } from "@/app/guards";
import HeroSection from "../components/HeroSection";
import HowItWorks from "../components/HowItWorks";
import WhyPrestar from "../components/WhyPrestar";
import FeaturedBooks from "../components/FeaturedBooks";
import FAQSection from "../components/FAQSection";
import CTABanner from "../components/CTABanner";
import SnapLanding from "../components/SnapLanding";

// Section order for navigation and anchor links
const SNAP_SECTIONS = [
  { id: "snap-hero",  label: "Overview" },
  { id: "snap-how",   label: "How it works" },
  { id: "snap-why",   label: "Why PRESTAR" },
  { id: "snap-books", label: "Collection preview" },
  { id: "snap-faq",   label: "FAQ" },
  { id: "snap-cta",   label: "Get started" },
];

export default function LandingPage() {
  const { user, status } = useAuth();
  if (status === "loading") return <PageLoading />;
  if (user) return <Navigate to={homePathFor(user)} replace />;

  return (
    <SnapLanding sections={SNAP_SECTIONS}>
      {/* 1: Hero */}
      <div id="snap-hero" className="snap-screen">
        <HeroSection />
      </div>

      {/* 2: How it works */}
      <div id="snap-how" className="snap-screen snap-screen--dark">
        <HowItWorks />
      </div>

      {/* 3: Why PRESTAR */}
      <div id="snap-why" className="snap-screen snap-screen--mist">
        <WhyPrestar />
      </div>

      {/* 4: Browse the collection */}
      <div id="snap-books" className="snap-screen">
        <FeaturedBooks />
      </div>

      {/* 5: FAQ */}
      <div id="snap-faq" className="snap-screen snap-screen--paper">
        <FAQSection />
      </div>

      {/* 6: Final CTA */}
      <div id="snap-cta" className="snap-screen snap-screen--final">
        <CTABanner />
      </div>
    </SnapLanding>
  );
}