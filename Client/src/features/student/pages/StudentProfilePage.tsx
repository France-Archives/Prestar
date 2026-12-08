import { useState } from "react";
import { Barcode, Pencil } from "lucide-react";
import Button from "@/components/common/Button";
import ErrorState from "@/components/feedback/ErrorState";
import LoadingState from "@/components/feedback/LoadingState";
import StatusBadge from "@/components/data-display/StatusBadge";
import PageHero from "@/components/layout/PageHero";
import EditProfileModal from "@/components/profile/EditProfileModal";
import ProfileAvatar from "@/components/profile/ProfileAvatar";
import ProfilePhotoModal from "@/components/profile/ProfilePhotoModal";
import { useAsync } from "@/hooks/useAsync";
import { useAuth } from "@/hooks/useAuth";
import * as authService from "@/services/authService";
import AccountRestrictionAlert from "../components/AccountRestrictionAlert";
import StudentInterestsSection from "../components/StudentInterestsSection";
import "@/styles/profile.css";

export default function StudentProfilePage() {
  const { user } = useAuth();
  const profile = useAsync(() => authService.getMyProfile(), []);
  const [editOpen, setEditOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  if (profile.loading) return <div className="page"><LoadingState rows={4} /></div>;
  if (profile.error || !profile.data) return <div className="page"><ErrorState message={profile.error ?? "Could not load your profile."} onRetry={() => void profile.reload()} /></div>;
  const p = profile.data;

  const fullName = [p.firstName, p.middleName, p.lastName, p.suffix].filter(Boolean).join(" ");

  return (
    <div className="page profile-page">
      <PageHero title="My profile" compact />
      <div className="profile-content">
        {user && <AccountRestrictionAlert accountStatus={user.accountStatus} suspension={user.suspension} />}

        <section className="profile-identity profile-page__identity" aria-label="Account identity">
          <div className="profile-identity__top">
            <ProfileAvatar
              name={fullName}
              photoUrl={user?.avatarUrl}
              size="lg"
              onChangePhoto={() => setPhotoOpen(true)}
            />
            <div className="profile-identity__name">
              <p className="profile-identity__fullname">{fullName}</p>
              <div className="profile-pills">
                <StatusBadge status="STUDENT" />
                {user && <StatusBadge status={user.accountStatus} />}
              </div>
            </div>
            {user && (
              <div className="profile-identity__cta">
                <Button type="button" variant="primary" onClick={() => setEditOpen(true)}>
                  <Pencil size={15} aria-hidden="true" />
                  Edit profile
                </Button>
              </div>
            )}
          </div>
          <div className="profile-identity__number">
            <div>
              <span className="profile-eyebrow">Student number</span>
              <strong>{p.studentNumber}</strong>
            </div>
            <Barcode className="profile-barcode" size={24} aria-hidden="true" />
          </div>
        </section>

        <StudentInterestsSection />
      </div>
      {editOpen && user && (
        <EditProfileModal
          user={user}
          onClose={() => setEditOpen(false)}
          onSaved={() => void profile.reload()}
        />
      )}
      {photoOpen && (
        <ProfilePhotoModal
          name={fullName}
          photoUrl={user?.avatarUrl}
          onClose={() => setPhotoOpen(false)}
        />
      )}
    </div>
  );
}