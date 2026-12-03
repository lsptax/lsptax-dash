import prisma from "../../prisma/prismaClient.js";
import { blacklistToken } from "../middleware/auth.js";
import { signClientToken } from "../middleware/clientAuth.js";
import { requestClientLogin, verifyClientLogin } from "../services/clientAuthService.js";
import { sendTransactionalEmail } from "../services/brevoService.js";

const isProd = process.env.NODE_ENV === "production";

/** Same answer for every email, so the endpoint does not reveal who is a client. */
export const CLIENT_LOGIN_REQUEST_MESSAGE = "If this email is on file, we sent a sign-in link.";

/**
 * Site origin for the magic link. Production requires CLIENT_PORTAL_URL: a guessed origin would email
 * clients a broken link. Elsewhere it falls back to the first CORS origin, then the local web app.
 */
export function clientPortalUrl() {
  const explicit = (process.env.CLIENT_PORTAL_URL || "").trim();
  if (explicit) return explicit;
  if (isProd) {
    throw new Error("CLIENT_PORTAL_URL is not set; client portal sign-in emails are not being sent");
  }
  const firstCorsOrigin = (process.env.CORS_ORIGIN || "")
    .split(",")
    .map((o) => o.trim().replace(/^"|"$/g, ""))
    .find((o) => o && o !== "*");
  return firstCorsOrigin || "http://localhost:5173";
}

if (isProd && !(process.env.CLIENT_PORTAL_URL || "").trim()) {
  console.error("CLIENT_PORTAL_URL is not set. Client portal sign-in emails will not be sent until it is.");
}

// Local databases are often copies of real client data, so outside production the login email is only
// sent when CLIENT_PORTAL_SEND_EMAIL=true. Otherwise the code and link are logged to the server console.
const sendsRealEmail = isProd || process.env.CLIENT_PORTAL_SEND_EMAIL === "true";

async function sendLoginEmail(params) {
  if (!sendsRealEmail) {
    console.log(`[client-portal] email sending is off outside production; not emailing ${params.toEmail}`);
    return;
  }
  await sendTransactionalEmail(params);
}

const DEV_SKIP_REASONS = {
  no_active_client: () => "no code: no active CLIENT has this email (prospects and archived clients don't count)",
  shared_email: (result) =>
    `no code: this email is shared by active clients ${result.clientIds.join(", ")}` +
    " and must belong to exactly one (archive the extra or change its email)",
  rate_limited: () => "no code: 5 codes already sent to this client in the last hour",
};

/** Local testing only: print the code and link, or why none was made. Never runs in production. */
function logDevLoginResult(email, result) {
  if (!result.sent) {
    const reason = DEV_SKIP_REASONS[result.reason]?.(result) ?? result.reason;
    console.log(`[client-portal] ${email}: ${reason}`);
    return;
  }
  console.log(
    [
      "",
      "──────── client portal sign-in (dev) ────────",
      `  email:  ${email}  (client ${result.clientId})`,
      `  code:   ${result.code}`,
      `  link:   ${result.link}`,
      "─────────────────────────────────────────────",
      "",
    ].join("\n")
  );
}

export async function requestLogin(req, res) {
  // Respond before the lookup and send finish, so timing does not reveal whether the email matched.
  res.status(200).json({ message: CLIENT_LOGIN_REQUEST_MESSAGE });

  try {
    const result = await requestClientLogin({
      db: prisma,
      email: req.body?.email,
      portalUrl: clientPortalUrl(),
      sendEmail: sendLoginEmail,
    });
    if (!isProd) logDevLoginResult(req.body?.email, result);
  } catch (error) {
    console.error("Client login request failed:", error);
  }
}

export async function verifyLogin(req, res, next) {
  try {
    const { email, code, token } = req.body ?? {};
    const client = await verifyClientLogin({
      db: prisma,
      email,
      code: typeof code === "string" ? code : code != null ? String(code) : undefined,
      token: typeof token === "string" ? token : undefined,
    });
    if (!client) {
      return res.status(401).json({ message: "That code or link is invalid or has expired." });
    }
    res.status(200).json({
      token: signClientToken(client.id),
      client: { clientName: client.clientName, email: client.email },
    });
  } catch (error) {
    next(error);
  }
}

export function logoutClient(req, res) {
  blacklistToken(req.clientAuth.jti);
  res.status(200).json({ message: "Signed out" });
}

const INVITE_REFUSALS = {
  shared_email: (result) => ({
    status: 409,
    message: `This email is shared by more than one active client (ids ${result.clientIds.join(", ")}). Give each client its own email first.`,
  }),
  rate_limited: () => ({
    status: 429,
    message: "Five sign-in emails were already sent to this client in the last hour. Try again later.",
  }),
  no_active_client: () => ({ status: 409, message: "Only active clients can sign in to the portal." }),
};

/** Staff "Send portal link": email the sign-in link and code to one client. Staff see why a send failed. */
export async function invitePortalClient(req, res, next) {
  try {
    const clientId = Number(req.body?.clientId);
    if (!Number.isInteger(clientId) || clientId <= 0) {
      return res.status(400).json({ message: "clientId is required" });
    }
    const client = await prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, type: true, isArchived: true, email: true },
    });
    if (!client) return res.status(404).json({ message: "Client not found" });
    if (client.type !== "CLIENT" || client.isArchived) {
      return res.status(409).json({ message: "Only active clients can sign in to the portal." });
    }
    if (!client.email?.trim()) {
      return res.status(409).json({ message: "This client has no email address. Add one first." });
    }

    const result = await requestClientLogin({
      db: prisma,
      email: client.email,
      portalUrl: clientPortalUrl(),
      sendEmail: sendLoginEmail,
    });
    if (!isProd) logDevLoginResult(client.email, result);
    if (!result.sent) {
      const refusal = (INVITE_REFUSALS[result.reason] ?? INVITE_REFUSALS.no_active_client)(result);
      return res.status(refusal.status).json({ message: refusal.message });
    }
    res.status(200).json({ message: `Sign-in link sent to ${client.email.trim()}.` });
  } catch (error) {
    next(error);
  }
}
