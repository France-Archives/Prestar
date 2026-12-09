// Server/controllers/signupController.js
import {
  createSignup,
  resendOtp,
  SignupError,
  verifyOtp,
} from "../services/signupService.js";
import generateToken from "../utils/generateToken.js";
import { canSignIn } from "../utils/accountStatus.js";

const COOKIE_NAME = "auth_token";
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};

export async function signup(req, res, next) {
  try {
    const result = await createSignup(req.body);
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof SignupError) {
      return res.status(error.status).json({ error: error.message, ...(error.meta ?? {}) });
    }
    return next(error);
  }
}

export async function verifySignupOtp(req, res, next) {
  try {
    const { email, otp } = req.body ?? {};
    if (!email || !otp) {
      return res.status(400).json({ error: "Email and OTP are required." });
    }
    const { _sessionUser, ...payload } = await verifyOtp(email, otp);
    if (_sessionUser && canSignIn(_sessionUser)) {
      const token = generateToken(_sessionUser);
      return res
        .cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: SIX_HOURS_MS })
        .set("Cache-Control", "no-store")
        .set("Pragma", "no-cache")
        .status(201)
        .json({ ...payload, authenticated: true });
    }
    return res.status(201).json(payload);
  } catch (error) {
    if (error instanceof SignupError) {
      return res.status(error.status).json({ error: error.message, ...(error.meta ?? {}) });
    }
    return next(error);
  }
}

export async function resendSignupOtp(req, res, next) {
  try {
    const { email } = req.body ?? {};
    if (!email) {
      return res.status(400).json({ error: "Email is required to resend OTP." });
    }
    const result = await resendOtp(email);
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof SignupError) {
      return res.status(error.status).json({ error: error.message, ...(error.meta ?? {}) });
    }
    return next(error);
  }
}