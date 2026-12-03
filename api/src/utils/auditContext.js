/**
 * Who is writing, for the audit trail. Prisma adds the current actor to every SQL statement as a
 * sqlcommenter comment (auditSqlCommenter, wired in prisma/prismaClient.js), and the audit trigger on
 * Client, Property and Invoice reads it back from current_query().
 *
 * Request handlers run inside runWithAuditActor (see protect and protectClient). Anything outside a
 * request (scripts, startup jobs) is recorded as SYSTEM with the script name as the source.
 *
 * Prisma queries are lazy: they start when awaited. A query must be awaited inside the callback, not
 * returned from it, or it runs outside the actor's context.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";

const storage = new AsyncLocalStorage();

const entryScript = path.basename(process.argv[1] || "");
const SYSTEM_ACTOR = Object.freeze({
  type: "SYSTEM",
  source: entryScript && entryScript !== "index.js" ? `script:${entryScript}` : "api",
});

// The audit trigger reads tags up to the next `*` and values up to the next `'`; keep both out of a source.
const UNSAFE_SOURCE_CHARS = /[*'\\]/g;

/** Run fn with this actor; writes made anywhere inside it are attributed to the actor. */
export function runWithAuditActor(actor, fn) {
  const source = actor.source ? String(actor.source).replace(UNSAFE_SOURCE_CHARS, "_") : actor.source;
  return storage.run(Object.freeze({ ...actor, source }), fn);
}

/**
 * Re-enter the actor that protect/protectClient saved on req. Use it after middleware that continues
 * the request from stream events (multer), which run outside the request's async context.
 */
export function restoreAuditActor(req, res, next) {
  if (!req.auditActor) return next();
  runWithAuditActor(req.auditActor, next);
}

/** Same actor, with a more specific source (e.g. the change request being applied). fn must await its queries. */
export function runWithAuditSource(source, fn) {
  return runWithAuditActor({ ...getAuditActor(), source }, fn);
}

export function getAuditActor() {
  return storage.getStore() ?? SYSTEM_ACTOR;
}

const idTag = (value) => (Number.isInteger(value) ? String(value) : undefined);

/** Prisma sqlcommenter plugin: tags each statement with the actor. Prisma URL-encodes the values. */
export function auditSqlCommenter() {
  const actor = getAuditActor();
  return {
    audit_type: actor.type,
    audit_user: idTag(actor.userId),
    audit_client: idTag(actor.clientId),
    audit_source: actor.source || undefined,
  };
}

function routeSource(req) {
  return `${req.method} ${(req.originalUrl || req.url || "").split("?")[0]}`;
}

export function staffAuditActor(req) {
  const userId = Number(req.user?.userId);
  return {
    type: "STAFF",
    userId: Number.isInteger(userId) ? userId : null,
    source: routeSource(req),
  };
}

export function clientAuditActor(req, clientId) {
  return { type: "CLIENT", clientId, source: routeSource(req) };
}

/** Express middleware for routes without a signed-in actor (public form, webhooks). */
export function systemAuditSource(source) {
  return (req, res, next) => runWithAuditActor({ type: "SYSTEM", source }, next);
}
