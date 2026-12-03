import "../utils/loadEnv.js";
import jwt from "jsonwebtoken";
import { runWithAuditActor, staffAuditActor } from "../utils/auditContext.js";

export const SECRET_KEY = process.env.JWT_SECRET;
if (!SECRET_KEY || SECRET_KEY.length < 32) {
  console.warn("JWT_SECRET is missing or too short; set a strong secret in .env");
}

/** In-memory blacklist of invalidated token IDs (jti). For production use Redis/DB. */
const tokenBlacklist = new Set();

export const isTokenBlacklisted = (jti) => tokenBlacklist.has(jti);
export const blacklistToken = (jti) => {
  tokenBlacklist.add(jti);
};

/** `aud` on client portal tokens. Staff tokens have no audience. */
export const CLIENT_TOKEN_AUDIENCE = "client";

export const isClientToken = (decoded) =>
  [].concat(decoded?.aud ?? []).includes(CLIENT_TOKEN_AUDIENCE);

/**
 * Protect staff routes: require valid JWT in Authorization: Bearer <token>.
 * Client portal tokens are signed with the same secret, so they are rejected here explicitly.
 * Sets req.user = { userId, jti, ... } on success.
 */
export const protect = (req, res, next) => {
  if (!SECRET_KEY) {
    return res.status(503).json({ message: "Auth not configured" });
  }
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, SECRET_KEY);
    if (isClientToken(decoded) || (decoded.jti && isTokenBlacklisted(decoded.jti))) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    req.user = decoded;
  } catch (error) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  // Writes made while handling this request are attributed to this staff user in the audit trail.
  req.auditActor = staffAuditActor(req);
  runWithAuditActor(req.auditActor, next);
};
