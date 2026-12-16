import { CLIENT_PROPERTY_FIELDS, pickClientFields, sameClientFieldValue } from "../utils/clientPortalFields.js";
import { httpError } from "../utils/httpError.js";
import { runWithAuditSource } from "../utils/auditContext.js";
import { OUTSTANDING_DUES, loadClientDues, loadDuesByClient } from "./clientDuesService.js";

/**
 * Staff side of the client portal: the queue of submitted lists, and approve / reject per request.
 * Approval is the only path from a client's change to the Property table.
 */

function parseId(rawId) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) throw httpError(404, "Not found");
  return id;
}

const PROPERTY_SELECT = {
  id: true,
  isArchived: true,
  ...Object.fromEntries(CLIENT_PROPERTY_FIELDS.map((field) => [field, true])),
};

const PROPERTY_SELECT_WITH_CLIENT = { ...PROPERTY_SELECT, clientId: true };

const SUBMISSION_SELECT = {
  id: true,
  clientId: true,
  taxYear: true,
  status: true,
  submittedAt: true,
  clientNote: true,
  client: { select: { id: true, clientName: true, clientNumber: true, email: true } },
  requests: {
    select: {
      id: true,
      propertyId: true,
      action: true,
      payload: true,
      before: true,
      status: true,
      decisionNote: true,
      decidedAt: true,
      createdAt: true,
      property: { select: PROPERTY_SELECT },
      decidedBy: { select: { id: true, name: true } },
    },
    orderBy: { id: "asc" },
  },
};

/**
 * Counts for the staff card. `original` is the active count before this list, rebuilt from today's
 * count by undoing what has already been approved. `final` is original − archives + adds + restores
 * for every request not rejected. With 10 active, 2 archived and 5 added: 10 − 2 + 5 = 13, before and
 * after approval.
 */
function submissionCounts(requests, currentActiveCount) {
  const tally = (action, statuses) =>
    requests.filter((r) => r.action === action && statuses.includes(r.status)).length;
  const live = ["PENDING", "APPROVED"];
  const approved = ["APPROVED"];
  const original =
    currentActiveCount - tally("ADD", approved) + tally("ARCHIVE", approved) - tally("RESTORE", approved);
  const added = tally("ADD", live);
  const archived = tally("ARCHIVE", live);
  const restored = tally("RESTORE", live);
  return {
    original,
    added,
    archived,
    restored,
    edited: tally("UPDATE", live),
    confirmed: tally("CONFIRM", live),
    final: original - archived + added + restored,
    pending: requests.filter((r) => r.status === "PENDING").length,
    rejected: requests.filter((r) => r.status === "REJECTED").length,
  };
}

/**
 * Adds the counts, and `dues`: what the client still owes from earlier years ({ totalDue, years }), or null.
 * The staff card shows a red flag when it is set.
 */
async function withCounts(db, submissions) {
  const clientIds = [...new Set(submissions.map((s) => s.clientId))];
  const [active, duesByClient] = await Promise.all([
    clientIds.length
      ? db.property.groupBy({
          by: ["clientId"],
          where: { clientId: { in: clientIds }, isArchived: false },
          _count: { _all: true },
        })
      : [],
    loadDuesByClient(db, clientIds),
  ]);
  const activeByClient = new Map(active.map((row) => [row.clientId, row._count._all]));
  return submissions.map((submission) => ({
    ...submission,
    counts: submissionCounts(submission.requests, activeByClient.get(submission.clientId) ?? 0),
    dues: duesByClient.get(submission.clientId) ?? null,
  }));
}

/**
 * Approval waits until the client's earlier-year invoices are paid: staff check the payment (often Zelle),
 * record it on the invoice, then approve. `overrideDues` lets staff approve anyway after confirming.
 * Rejecting is always allowed.
 */
async function assertNoDues(db, clientId) {
  const dues = await loadClientDues(db, clientId);
  if (dues.totalDue <= 0) return;
  throw httpError(
    409,
    "This client has an unpaid balance from an earlier year. Record the payment on the invoice first, or approve anyway.",
    { code: OUTSTANDING_DUES, totalDue: dues.totalDue, years: dues.years }
  );
}

/**
 * Submitted lists, newest first. `status=open` (the default) keeps lists with at least one undecided
 * request; `status=all` also returns fully decided ones. Drafts are never shown: the client is still
 * working on them.
 */
export async function listClientSubmissions(db, { status = "open", limit = 50 } = {}) {
  const where = { status: "SUBMITTED" };
  if (status !== "all") where.requests = { some: { status: "PENDING" } };
  const submissions = await db.propertyListSubmission.findMany({
    where,
    select: SUBMISSION_SELECT,
    orderBy: { submittedAt: "desc" },
    take: Math.min(Math.max(Number(limit) || 50, 1), 200),
  });
  return withCounts(db, submissions);
}

export async function getClientSubmission(db, rawId) {
  const submission = await db.propertyListSubmission.findFirst({
    where: { id: parseId(rawId), status: "SUBMITTED" },
    select: SUBMISSION_SELECT,
  });
  if (!submission) throw httpError(404, "Submission not found");
  return (await withCounts(db, [submission]))[0];
}

/** Number of requests waiting for a decision, for the sidebar badge. */
export function countPendingClientChanges(db) {
  return db.propertyChangeRequest.count({
    where: { status: "PENDING", submission: { status: "SUBMITTED" } },
  });
}

/** Matches the blank defaults staff "Add property" uses for a new row. */
const NEW_PROPERTY_DEFAULTS = Object.freeze({
  statusNotes: "",
  otherNotes: "",
  nameOnCad: "",
  mailingAddress: "",
  mailingAddressCityTxZip: "",
  propertyAddress: "",
  propertyName: null,
  cadMailingAddress: "",
  cadCity: "",
  cadZipCode: "",
  cadCounty: "",
  accountNumber: "",
  contactOwner: "",
  subcontractOwner: "",
  bppFee: "",
  flatFee: "",
  aoaSigned: "",
  hearingDate: "",
});

export const PROPERTY_CHANGED = "PROPERTY_CHANGED";

/**
 * Fields of an edit whose value on the property changed after the client asked (usually a staff
 * correction). Approving would overwrite those, so staff must choose to approve anyway.
 */
function staleFields(request, current) {
  const before = request.before && typeof request.before === "object" ? request.before : {};
  return Object.entries(pickClientFields(request.payload))
    .filter(([field]) => !sameClientFieldValue(current[field], before[field]))
    .map(([field, proposed]) => ({ field, before: before[field] ?? null, current: current[field] ?? null, proposed }));
}

/** Write an approved request to Property. The client always comes from the request row, never the body. */
async function applyRequest(tx, request, { force = false } = {}) {
  const data = pickClientFields(request.payload);
  switch (request.action) {
    case "ADD": {
      const client = await tx.client.findUnique({
        where: { id: request.clientId },
        select: { id: true, clientNumber: true },
      });
      if (!client) throw httpError(409, "The client for this request no longer exists.");
      const blanks = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v ?? NEW_PROPERTY_DEFAULTS[k] ?? null]));
      const property = await tx.property.create({
        data: { ...NEW_PROPERTY_DEFAULTS, ...blanks, clientId: client.id, clientNumber: client.clientNumber },
        select: { id: true },
      });
      // Point the request at the property it created, so the trail links the two.
      await tx.propertyChangeRequest.update({ where: { id: request.id }, data: { propertyId: property.id } });
      return;
    }
    case "UPDATE":
    case "ARCHIVE":
    case "RESTORE": {
      const property = request.propertyId
        ? await tx.property.findUnique({ where: { id: request.propertyId }, select: PROPERTY_SELECT_WITH_CLIENT })
        : null;
      if (!property || property.clientId !== request.clientId) {
        throw httpError(409, "This property no longer belongs to the client. Reject the request instead.");
      }
      if (request.action === "UPDATE" && !force) {
        const conflicts = staleFields(request, property);
        if (conflicts.length) {
          throw httpError(409, "This property was changed after the client asked for this edit.", {
            code: PROPERTY_CHANGED,
            conflicts,
          });
        }
      }
      // Archive and restore leave archivedWithClient alone: that flag belongs to client-level archiving.
      const update =
        request.action === "UPDATE" ? data : { isArchived: request.action === "ARCHIVE" };
      if (Object.keys(update).length) {
        await tx.property.update({ where: { id: property.id }, data: update });
      }
      return;
    }
    case "CONFIRM":
      return;
    default:
      throw httpError(400, `Unknown action ${request.action}`);
  }
}

async function decideInTransaction(tx, { requestId, decision, userId, note, now, force }) {
  const claimed = await tx.propertyChangeRequest.updateMany({
    where: { id: requestId, status: "PENDING", submission: { status: "SUBMITTED" } },
    data: {
      status: decision,
      decidedByUserId: userId ?? null,
      decidedAt: now,
      decisionNote: note || null,
    },
  });
  if (claimed.count === 0) {
    const existing = await tx.propertyChangeRequest.findUnique({
      where: { id: requestId },
      select: { status: true, submission: { select: { status: true } } },
    });
    if (!existing) throw httpError(404, "Request not found");
    if (existing.submission.status !== "SUBMITTED") throw httpError(409, "The client has not submitted this change yet.");
    throw httpError(409, `This request was already ${existing.status.toLowerCase()}.`);
  }
  if (decision === "APPROVED") {
    const request = await tx.propertyChangeRequest.findUnique({
      where: { id: requestId },
      select: { id: true, clientId: true, propertyId: true, action: true, payload: true, before: true },
    });
    // Property rows written here show the request they came from in the audit trail.
    await runWithAuditSource(`client-change-request:${requestId}`, async () => {
      await applyRequest(tx, request, { force });
    });
  }
}

function normalizeNote(note) {
  if (note == null) return null;
  if (typeof note !== "string") throw httpError(400, "note must be text");
  const trimmed = note.trim();
  if (trimmed.length > 1000) throw httpError(400, "note must be at most 1000 characters");
  return trimmed || null;
}

/**
 * Approve or reject one request. Approval and the Property write happen in one transaction; a request
 * already decided is a 409 and nothing is written twice. An edit to a property that changed since the
 * request is a 409 with code PROPERTY_CHANGED unless `force` is set. Approving for a client who owes money
 * from earlier years is a 409 with code OUTSTANDING_DUES unless `overrideDues` is set.
 */
export async function decideClientChange(
  db,
  { requestId: rawId, decision, userId, note, force = false, overrideDues = false, now = new Date() }
) {
  if (decision !== "APPROVED" && decision !== "REJECTED") throw httpError(400, "Unknown decision");
  const requestId = parseId(rawId);
  const cleanNote = normalizeNote(note);
  if (decision === "APPROVED" && overrideDues !== true) {
    const request = await db.propertyChangeRequest.findUnique({
      where: { id: requestId },
      select: { clientId: true, status: true, submission: { select: { status: true } } },
    });
    // Only a request still waiting on a submitted list is gated; anything else gets its usual 404/409 below.
    if (request?.status === "PENDING" && request.submission.status === "SUBMITTED") {
      await assertNoDues(db, request.clientId);
    }
  }
  await db.$transaction((tx) =>
    decideInTransaction(tx, { requestId, decision, userId, note: cleanNote, now, force: force === true })
  );
  return db.propertyChangeRequest.findUnique({
    where: { id: requestId },
    select: { id: true, status: true, decidedAt: true, decisionNote: true, propertyId: true },
  });
}

/**
 * Approve every undecided request on one submitted list, each in its own transaction. A request that
 * cannot be applied as-is (its property changed or is gone) is skipped and stays pending for staff to
 * look at, rather than blocking the rest. Nothing is approved while the client owes money from earlier
 * years, unless `overrideDues` is set (409 OUTSTANDING_DUES).
 */
export async function approveClientSubmission(db, { submissionId: rawId, userId, overrideDues = false, now = new Date() }) {
  const submissionId = parseId(rawId);
  const submission = await db.propertyListSubmission.findFirst({
    where: { id: submissionId, status: "SUBMITTED" },
    select: {
      clientId: true,
      requests: { where: { status: "PENDING" }, select: { id: true }, orderBy: { id: "asc" } },
    },
  });
  if (!submission) throw httpError(404, "Submission not found");
  if (overrideDues !== true && submission.requests.length) await assertNoDues(db, submission.clientId);

  let approved = 0;
  const skipped = [];
  for (const { id } of submission.requests) {
    try {
      await db.$transaction((tx) =>
        decideInTransaction(tx, { requestId: id, decision: "APPROVED", userId, note: null, now, force: false })
      );
      approved += 1;
    } catch (error) {
      if (error.statusCode !== 409) throw error;
      skipped.push({ requestId: id, message: error.message, code: error.details?.code ?? null });
    }
  }
  return { approved, skipped };
}
