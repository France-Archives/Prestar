import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Banknote,
  Camera,
  ChevronRight,
  FileCheck,
  KeyRound,
  LogOut,
  Sparkles,
  UserRound,
} from "lucide-react";
import { ROUTES } from "@/app/routeConfig";
import ConfirmDialog from "@/components/feedback/ConfirmDialog";
import PageHero from "@/components/layout/PageHero";
import ChangePasswordModal from "@/components/profile/ChangePasswordModal";
import EditProfileModal from "@/components/profile/EditProfileModal";
import ProfileAvatar from "@/components/profile/ProfileAvatar";
import ProfilePhotoModal from "@/components/profile/ProfilePhotoModal";
import InterestsPicker from "@/features/student/components/InterestsPicker";
import { useAuth } from "@/hooks/useAuth";
import "@/styles/profile.css";

/**
 * Shared personal Settings page for Student (/app/settings), Librarian (/staff/settings),
 * and Admin (/admin/account-settings). Admin's library-wide System settings (/admin/settings)
 * remains completely separate.
 *
 * Future sections once backend support is added:
 * - PREFERENCES (Notifications, Appearance) — between SECURITY and LIBRARY/SESSION
 * - PRIVACY & LEGAL (Terms & privacy acceptance history) — above SESSION
 */
export default function SettingsPage() {
  const { user, logout, interests, interestsStatus } = useAuth();
  const navigate = useNavigate();

  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [editInterestsOpen, setEditInterestsOpen] = useState(false);
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signingOutRef = useRef(false);

  if (!user) return null;

  const isStudent = user.role === "STUDENT";
  const pageTitle = isStudent ? "Settings" : "Account settings";
  const interestSummary =
    interestsStatus === "loaded" && interests
      ? interests.length === 0
        ? "None selected"
        : `${interests.length} selected`
      : null;

  const performSignOut = async () => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    setSigningOut(true);
    try {
      await logout();
      navigate(ROUTES.login, { replace: true });
    } finally {
      signingOutRef.current = false;
      setSigningOut(false);
    }
  };

  return (
    <div className="page settings-page">
      <PageHero
        title={pageTitle}
        description={`Signed in as ${user.email}`}
        compact
      />

      <div className="settings-groups">
        {/* ACCOUNT */}
        <section className="settings-group" aria-labelledby="settings-account-heading">
          <h2 id="settings-account-heading" className="settings-group__label">Account</h2>
          <div className="settings-card">
            <button
              type="button"
              className="settings-item"
              onClick={() => setEditProfileOpen(true)}
            >
              <span className="settings-item__icon" aria-hidden="true">
                <UserRound size={18} strokeWidth={1.9} />
              </span>
              <span className="settings-item__copy">
                <span className="settings-item__title">Edit profile</span>
                <span className="settings-item__desc">View account details and update editable info</span>
              </span>
              <ChevronRight className="settings-item__chevron" size={18} strokeWidth={1.9} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="settings-item"
              onClick={() => setPhotoModalOpen(true)}
            >
              <span className="settings-item__icon" aria-hidden="true">
                <Camera size={18} strokeWidth={1.9} />
              </span>
              <span className="settings-item__copy">
                <span className="settings-item__title">Profile photo</span>
                <span className="settings-item__desc">Upload, crop, or remove your avatar</span>
              </span>
              <span className="settings-item__meta">
                <ProfileAvatar
                  name={user.displayName}
                  photoUrl={user.avatarUrl}
                  size="sm"
                  className="settings-item__avatar"
                />
                <ChevronRight className="settings-item__chevron" size={18} strokeWidth={1.9} aria-hidden="true" />
              </span>
            </button>

            {isStudent && (
              <button
                type="button"
                className="settings-item"
                disabled={interestsStatus === "loading"}
                onClick={() => setEditInterestsOpen(true)}
              >
                <span className="settings-item__icon" aria-hidden="true">
                  <Sparkles size={18} strokeWidth={1.9} />
                </span>
                <span className="settings-item__copy">
                  <span className="settings-item__title">Interests</span>
                  <span className="settings-item__desc">Topics used for book recommendations</span>
                </span>
                <span className="settings-item__meta">
                  {interestSummary && <span className="settings-item__value">{interestSummary}</span>}
                  <ChevronRight className="settings-item__chevron" size={18} strokeWidth={1.9} aria-hidden="true" />
                </span>
              </button>
            )}
          </div>
        </section>

        {/* SECURITY */}
        <section className="settings-group" aria-labelledby="settings-security-heading">
          <h2 id="settings-security-heading" className="settings-group__label">Security</h2>
          <div className="settings-card">
            <button
              type="button"
              className="settings-item"
              onClick={() => setChangePwOpen(true)}
            >
              <span className="settings-item__icon" aria-hidden="true">
                <KeyRound size={18} strokeWidth={1.9} />
              </span>
              <span className="settings-item__copy">
                <span className="settings-item__title">Change password</span>
                <span className="settings-item__desc">Update the password you use to sign in</span>
              </span>
              <ChevronRight className="settings-item__chevron" size={18} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* LIBRARY (Students only) */}
        {isStudent && (
          <section className="settings-group" aria-labelledby="settings-library-heading">
            <h2 id="settings-library-heading" className="settings-group__label">Library</h2>
            <div className="settings-card">
              <Link to={ROUTES.student.cor} className="settings-item">
                <span className="settings-item__icon" aria-hidden="true">
                  <FileCheck size={18} strokeWidth={1.9} />
                </span>
                <span className="settings-item__copy">
                  <span className="settings-item__title">Registration (COR)</span>
                  <span className="settings-item__desc">Check enrollment verification or upload a new COR</span>
                </span>
                <ChevronRight className="settings-item__chevron" size={18} strokeWidth={1.9} aria-hidden="true" />
              </Link>

              <Link to={ROUTES.student.penalties} className="settings-item">
                <span className="settings-item__icon" aria-hidden="true">
                  <Banknote size={18} strokeWidth={1.9} />
                </span>
                <span className="settings-item__copy">
                  <span className="settings-item__title">Fines</span>
                  <span className="settings-item__desc">Review library penalties and payment history</span>
                </span>
                <ChevronRight className="settings-item__chevron" size={18} strokeWidth={1.9} aria-hidden="true" />
              </Link>
            </div>
          </section>
        )}

        {/* SESSION */}
        <section className="settings-group" aria-labelledby="settings-session-heading">
          <h2 id="settings-session-heading" className="settings-group__label">Session</h2>
          <div className="settings-card">
            <button
              type="button"
              className="settings-item settings-item--danger"
              disabled={signingOut}
              onClick={() => setConfirmSignOut(true)}
            >
              <span className="settings-item__icon" aria-hidden="true">
                <LogOut size={18} strokeWidth={1.9} />
              </span>
              <span className="settings-item__copy">
                <span className="settings-item__title">Sign out</span>
                <span className="settings-item__desc">End your current session on this browser</span>
              </span>
            </button>
          </div>
        </section>
      </div>

      {editProfileOpen && (
        <EditProfileModal
          user={user}
          onClose={() => setEditProfileOpen(false)}
        />
      )}

      {photoModalOpen && (
        <ProfilePhotoModal
          name={user.displayName}
          photoUrl={user.avatarUrl}
          onClose={() => setPhotoModalOpen(false)}
        />
      )}

      {isStudent && editInterestsOpen && (
        <InterestsPicker
          key={`settings-interests-${interests?.map((i) => i.id).join("-") ?? ""}`}
          mode="edit"
          initialSelection={interests?.map((i) => i.id) ?? []}
          onClose={() => setEditInterestsOpen(false)}
        />
      )}

      {changePwOpen && <ChangePasswordModal onClose={() => setChangePwOpen(false)} />}

      {confirmSignOut && (
        <ConfirmDialog
          title="Sign out?"
          message="You will be signed out of this session and returned to the login page."
          confirmLabel="Sign out"
          variant="destructive"
          loading={signingOut}
          onClose={() => setConfirmSignOut(false)}
          onConfirm={performSignOut}
        />
      )}
    </div>
  );
}
