import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import prisma from "../../prisma/prismaClient.js";
import { clientAuditActor, runWithAuditActor } from "../utils/auditContext.js";
import { CLIENT_SESSION_HOURS } from "../services/clientAuthService.js";
import { CLIENT_TOKEN_AUDIENCE, SECRET_KEY, isTokenBlacklisted } from "./auth.js";

export const CLIENT_TOKEN_EXPIRES_IN = `${CLIENT_SESSION_HOURS}h`;

export function signClientToken(clientId, secret = SECRET_KEY) {
  return jwt.sign({ clientId, jti: crypto.randomUUID() }, secret, {
    audience: CLIENT_TOKEN_AUDIENCE,
    expiresIn: CLIENT_TOKEN_EXPIRES_IN,
  });
}

/**
 * Guard for /client routes. Accepts only client-audience tokens, and only for an active CLIENT row.
 * Sets req.client = { id, clientName, email } and req.clientAuth = { clientId, jti }.
 */
export function createProtectClient({ db = prisma, secret = SECRET_KEY } = {}) {
  return async function protectClient(req, res, next) {
    if (!secret) {
      return res.status(503).json({ message: "Auth not configured" });
    }
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    let decoded;
    try {
      decoded = jwt.verify(authHeader.split(" ")[1], secret, { audience: CLIENT_TOKEN_AUDIENCE });
    } catch {
      return res.status(401).json({ message: "Unauthorized" });
    }
    if (!decoded.jti || isTokenBlacklisted(decoded.jti) || !Number.isInteger(decoded.clientId)) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    try {
      const client = await db.client.findUnique({
        where: { id: decoded.clientId },
        select: { id: true, type: true, isArchived: true, clientName: true, email: true },
      });
      if (!client || client.type !== "CLIENT" || client.isArchived) {
        return res.status(401).json({ message: "Unauthorized" });
      }
      req.client = { id: client.id, clientName: client.clientName, email: client.email };
      req.clientAuth = { clientId: client.id, jti: decoded.jti };
    } catch (error) {
      return next(error);
    }
    req.auditActor = clientAuditActor(req, req.client.id);
    runWithAuditActor(req.auditActor, next);
  };
}

export const protectClient = createProtectClient();
