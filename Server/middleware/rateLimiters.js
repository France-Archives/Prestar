// Server/middleware/rateLimiters.js
import { rateLimit } from "express-rate-limit";

// Per-network limits stay high: a whole classroom on one Wi-Fi shares an address.
// Per-account protection (code cooldown, daily cap, wrong-code tries) lives in the services.

const rateLimitResponse = (_req, res) => {
  res.status(429).json({
    error: "Too many requests. Please try again later.",
  });
};

export const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 200,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

export const signupRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

/**
 * Rate limiter for OTP operations in signup: 30 requests per 1 minute window.
 */
export const otpRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: "Too many OTP requests. Please wait 1 minute.",
    });
  },
});

export const signupOtpVerifyRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

/**
 * Rate limiter for standalone OTP request: 100 requests per 15 minutes per IP.
 */
export const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

/**
 * Rate limiter for standalone OTP verify: 100 requests per 15 minutes per IP.
 */
export const otpVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

/**
 * Rate limiter for forgot-password requests: 100 per 15 minutes per IP.
 */
export const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: "Too many password reset requests. Please wait 15 minutes before trying again.",
    });
  },
});

/**
 * Rate limiter for reset-password (OTP verify + new password): 100 per 15 minutes per IP.
 */
export const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

