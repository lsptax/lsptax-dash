import crypto from "node:crypto";
import { buildClientLoginEmail } from "../utils/clientLoginEmail.js";

export const LOGIN_CODE_TTL_MINUTES = 15;
/** How long a client stays signed in after using a code or link. The JWT lifetime and the sign-in email both use it. */
export const CLIENT_SESSION_HOURS = 12;
export const LOGIN_CODES_PER_HOUR = 5;
/** Wrong code guesses allowed against one login code before it stops verifying. */
export const LOGIN_CODE_MAX_ATTEMPTS = 5;

const HOUR_MS = 60 * 60 * 1000;
/** First key of the Postgres advisory lock taken per client while issuing a code. */
const LOGIN_CODE_LOCK_NAMESPACE = 7301;

export function hashLoginSecret(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function hashesEqual(a, b) {
  const left = Buffer.from(String(a), "hex");
  const right = Buffer.from(String(b), "hex");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function generateLoginCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

export function generateLinkToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function normalizeLoginEmail(email) {
  return typeof email === "string" ? email.trim() : "";
}

/**
 * Active CLIENT rows for this email (at most 2 — enough to tell "one" from "shared").
 * Stored emails can carry stray spaces from imports, so the database narrows with `contains`
 * and the exact match is checked here on the trimmed value.
 */
async function findActiveClientsByEmail(db, email) {
  const normalized = normalizeLoginEmail(email).toLowerCase();
  if (!normalized) return [];
  const candidates = await db.client.findMany({
    where: {
      type: "CLIENT",
      isArchived: false,
      email: { contains: normalized, mode: "insensitive" },
    },
    select: { id: true, clientName: true, email: true },
    take: 20,
  });
  return candidates
    .filter((c) => normalizeLoginEmail(c.email).toLowerCase() === normalized)
    .slice(0, 2);
}

/**
 * The one active CLIENT row for this email, or null.
 * Zero matches and more than one match both return null: Client.email is not unique,
 * and a shared address must never sign someone into another person's account.
 */
export async function findLoginClient(db, email) {
  const matches = await findActiveClientsByEmail(db, email);
  return matches.length === 1 ? matches[0] : null;
}

function isActiveClient(client) {
  return !!client && client.type === "CLIENT" && !client.isArchived;
}

/**
 * Create a login code and email it, when the email belongs to exactly one active client.
 * Callers answer the request the same way whatever this returns, so the response never reveals
 * whether an email is on file.
 */
export async function requestClientLogin({ db, email, portalUrl, sendEmail, now = new Date() }) {
  const matches = await findActiveClientsByEmail(db, email);
  if (matches.length === 0) return { sent: false, reason: "no_active_client" };
  if (matches.length > 1) {
    return { sent: false, reason: "shared_email", clientIds: matches.map((c) => c.id) };
  }
  const client = matches[0];

  const code = generateLoginCode();
  const linkToken = generateLinkToken();

  // Count and insert under a per-client lock, so parallel requests cannot all see
  // fewer than LOGIN_CODES_PER_HOUR and each send an email.
  const issued = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOGIN_CODE_LOCK_NAMESPACE}::int, ${client.id}::int)`;
    const recentCodes = await tx.portalLoginCode.count({
      where: { clientId: client.id, createdAt: { gte: new Date(now.getTime() - HOUR_MS) } },
    });
    if (recentCodes >= LOGIN_CODES_PER_HOUR) return false;
    await tx.portalLoginCode.create({
      data: {
        clientId: client.id,
        codeHash: hashLoginSecret(code),
        linkTokenHash: hashLoginSecret(linkToken),
        expiresAt: new Date(now.getTime() + LOGIN_CODE_TTL_MINUTES * 60 * 1000),
        createdAt: now,
      },
    });
    return true;
  });
  if (!issued) return { sent: false, reason: "rate_limited" };

  const link = `${portalUrl.replace(/\/+$/, "")}/client/login?token=${encodeURIComponent(linkToken)}`;
  const { subject, htmlContent } = buildClientLoginEmail({
    clientName: client.clientName,
    code,
    link,
    expiresInMinutes: LOGIN_CODE_TTL_MINUTES,
    sessionHours: CLIENT_SESSION_HOURS,
  });
  await sendEmail({
    toEmail: client.email.trim(),
    toName: client.clientName || undefined,
    subject,
    htmlContent,
    tags: ["client-portal-login"],
  });

  return { sent: true, clientId: client.id, code, link };
}

async function latestOpenCode(db, clientId) {
  return db.portalLoginCode.findFirst({
    where: { clientId, consumedAt: null },
    orderBy: { id: "desc" },
  });
}

/** Mark the code used. Returns false when another request consumed it first. */
async function consume(db, codeRow, now) {
  const { count } = await db.portalLoginCode.updateMany({
    where: { id: codeRow.id, consumedAt: null },
    data: { consumedAt: now },
  });
  return count === 1;
}

/**
 * Check an email + 6-digit code, or a magic-link token. Returns the client on success, null otherwise.
 * Only the latest unconsumed, unexpired code for the client is accepted, and only once.
 */
export async function verifyClientLogin({ db, email, code, token, now = new Date() }) {
  if (token) {
    const row = await db.portalLoginCode.findUnique({
      where: { linkTokenHash: hashLoginSecret(token) },
    });
    if (!row || row.consumedAt || row.expiresAt <= now) return null;

    const client = await db.client.findUnique({
      where: { id: row.clientId },
      select: { id: true, type: true, isArchived: true, clientName: true, email: true },
    });
    if (!isActiveClient(client)) return null;

    const latest = await latestOpenCode(db, row.clientId);
    if (!latest || latest.id !== row.id) return null;

    return (await consume(db, row, now)) ? client : null;
  }

  const normalizedCode = typeof code === "string" ? code.trim() : "";
  if (!/^\d{6}$/.test(normalizedCode)) return null;

  const client = await findLoginClient(db, email);
  if (!client) return null;

  const row = await latestOpenCode(db, client.id);
  if (!row || row.expiresAt <= now) return null;

  // Claim this guess in one conditional update before comparing, so parallel requests
  // cannot all read the same attempts count and get past the limit.
  const { count: claimed } = await db.portalLoginCode.updateMany({
    where: { id: row.id, consumedAt: null, attempts: { lt: LOGIN_CODE_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (claimed !== 1) return null;

  if (!hashesEqual(row.codeHash, hashLoginSecret(normalizedCode))) return null;

  return (await consume(db, row, now)) ? client : null;
}
