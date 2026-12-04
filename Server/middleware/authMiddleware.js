// Server/middleware/authMiddleware.js
import jwt from "jsonwebtoken";
import { User } from "../models/index.js";
import { canSignIn } from "../utils/accountStatus.js";
export default async function authMiddleware(req, res, next) {
  const authHeader = req.headers?.authorization;
  const bearerToken = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;
  const token = req.cookies?.auth_token || bearerToken;
  if (!token) {
    return res.status(401).json({ error: "Authentication required." });
  }

  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    return next(new Error("JWT_SECRET must be set to a random value of at least 32 characters."));
  }

  let payload;
  try {
    payload = jwt.verify(token, secret);
  } catch {
    return res.status(401).json({ error: "Invalid or expired session." });
  }

  if (!payload || typeof payload !== "object" || !payload.id) {
    return res.status(401).json({ error: "Invalid or expired session." });
  }

  try {
    const user = await User.findByPk(payload.id);
    // Tokens issued before token_version existed carry no claim and count as version 0.
    const tokenVersion = payload.tv ?? 0;
    if (!canSignIn(user) || tokenVersion !== (user.token_version ?? 0)) {
      return res.status(401).json({ error: "Invalid or expired session." });
    }

    req.user = {
      id: user.user_id ?? user.id,
      user_id: user.user_id ?? user.id,
      email: user.email,
      role: user.role,
    };
    return next();
  } catch (error) {
    return next(error);
  }
}