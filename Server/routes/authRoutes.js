// Server/routes/authRoutes.js
import { Router } from "express";
import {
  deleteAvatar,
  getAvatar,
  getCurrentUser,
  login,
  logout,
  updateProfile,
  uploadAvatar,
} from "../controllers/authController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { handleAvatarUpload } from "../middleware/avatarUpload.js";
import {
  validateLogin,
  validateProfileUpdate,
  validateResendOtp,
  validateSignup,
  validateVerifyOtp,
} from "../validators/authValidator.js";
import {
  resendSignupOtp,
  signup,
  verifySignupOtp,
} from "../controllers/signupController.js";
import {
  forgotPasswordHandler,
  resetPasswordHandler,
  verifyResetCodeHandler,
} from "../controllers/passwordResetController.js";
import {
  applyHandler, resendHandler, verifyHandler,
} from "../controllers/librarianApplicationController.js";
import {
  forgotPasswordLimiter,
  loginRateLimiter,
  otpRateLimiter,
  resetPasswordLimiter,
  signupRateLimiter,
  signupOtpVerifyRateLimiter,
} from "../middleware/rateLimiters.js";

const router = Router();

router.post("/login",              loginRateLimiter,           validateLogin,     login);
router.post("/signup",             signupRateLimiter,          validateSignup,    signup);
router.post("/register",           signupRateLimiter,          validateSignup,    signup);
router.post("/signup/verify-otp",  signupOtpVerifyRateLimiter, validateVerifyOtp, verifySignupOtp);
router.post("/signup/resend-otp",  otpRateLimiter,             validateResendOtp, resendSignupOtp);
router.post("/librarian-applications",        signupRateLimiter,          applyHandler);
router.post("/librarian-applications/verify", signupOtpVerifyRateLimiter, verifyHandler);
router.post("/librarian-applications/resend", otpRateLimiter,             resendHandler);
router.post("/logout", logout);
router.get("/me",          authMiddleware, getCurrentUser);
router.patch("/me",        authMiddleware, validateProfileUpdate, updateProfile);
router.patch("/profile",   authMiddleware, validateProfileUpdate, updateProfile);
router.post("/me/avatar",  authMiddleware, handleAvatarUpload, uploadAvatar);
router.delete("/me/avatar", authMiddleware, deleteAvatar);
router.get("/avatar/:userId", authMiddleware, getAvatar);

// Password reset (unauthenticated)
router.post("/forgot-password",   forgotPasswordLimiter, forgotPasswordHandler);
router.post("/verify-reset-code", resetPasswordLimiter,  verifyResetCodeHandler);
router.post("/reset-password",    resetPasswordLimiter,  resetPasswordHandler);

export default router;