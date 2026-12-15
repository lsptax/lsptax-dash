import {
  CLIENT_PORTAL_TAX_YEAR,
  clientPropertySelect,
  normalizeClientPropertyInput,
  pickClientFields,
  pickClientProperty,
  sameClientFieldValue,
} from "../utils/clientPortalFields.js";
import { httpError } from "../utils/httpError.js";
import { ClientScopeError } from "../utils/clientScope.js";
import { DUES_BLOCK_MESSAGE, loadClientDues } from "./clientDuesService.js";

/**
 * The client side of the 2027 list. A client's adds, edits, archives, restores and confirms are stored as
 * PropertyChangeRequest rows on a DRAFT PropertyListSubmission. Nothing here writes Property: that happens
 * only when staff approve a request (clientChangeReviewService.js).
 */

/** Submissions and requests for the portal year only, so last year's lists never lock or reopen this one. */
const THIS_YEAR = Object.freeze({ taxYear: CLIENT_PORTAL_TAX_YEAR });
const THIS_YEAR_REQUEST = Object.freeze({ submission: THIS_YEAR });

/** First key of the Postgres advisory lock taken per client around every list write. */
const CLIENT_LIST_LOCK_NAMESPACE = 7302;

/**
 * Owner setting (Settings → Client portal). Off by default: clients add and remove properties but cannot
 * edit an existing property's details. Read from the database on each request so every API machine agrees;
 * process.env is skipped because it keeps the value from startup. No row means off.
 */
export const PROPERTY_EDITS_SETTING = "CLIENT_PORTAL_ALLOW_PROPERTY_EDITS";

export async function propertyEditsEnabled(db) {
  const row = await db.appSetting.findUnique({ where: { key: PROPERTY_EDITS_SETTING }, select: { value: true } });
  return row?.value === "1";
}

/** Longest note a client can send with their list; enough for a few paragraphs. */
export const CLIENT_NOTE_MAX_LENGTH = 2000;

function normalizeClientNote(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw httpError(400, "Your note must be text.");
  const note = raw.trim();
  if (note.length > CLIENT_NOTE_MAX_LENGTH) {
    throw httpError(400, `Please keep your note to ${CLIENT_NOTE_MAX_LENGTH} characters or fewer.`);
  }
  return note || null;
}

export const SUBMITTED_MESSAGE =
  "We received your property list. Our team will review it and update your account.";

function parseId(rawId) {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) throw new ClientScopeError();
  return id;
}

const REQUEST_SELECT = {
  id: true,
  submissionId: true,
  clientId: true,
  propertyId: true,
  action: true,
  payload: true,
  before: true,
  status: true,
  decisionNote: true,
  decidedAt: true,
  createdAt: true,
};

/** A request as the client sees it. `editable` is true while it sits on the open draft. */
function requestView(request, draftId) {
  return {
    requestId: request.id,
    action: request.action,
    status: request.status,
    editable: request.status === "PENDING" && request.submissionId === draftId,
    fields: pickClientFields(request.payload),
  };
}

/**
 * This year's requests a list view needs, in one query: everything pending, plus the approved keeps,
 * removals and add-backs that decide whether an approved keep still stands.
 */
function listRequestsWhere(clientId, extra = {}) {
  return {
    clientId,
    ...extra,
    OR: [{ status: "PENDING" }, { status: "APPROVED", action: { in: ["CONFIRM", "ARCHIVE", "RESTORE"] } }],
    ...THIS_YEAR_REQUEST,
  };
}

const byDecision = (a, b) => (a.decidedAt ?? 0) - (b.decidedAt ?? 0) || a.id - b.id;

/**
 * Split rows from listRequestsWhere into the pending requests and the keeps staff approved that still stand.
 * A keep stands only while it is the latest approved decision on that property this year; a later approved
 * removal or add-back means the client decides again.
 */
function splitListRequests(requests) {
  const pending = requests.filter((r) => r.status === "PENDING");
  const latestApproved = new Map();
  for (const r of requests.filter((r) => r.status === "APPROVED").sort(byDecision)) {
    latestApproved.set(r.propertyId, r);
  }
  const approvedKeeps = [...latestApproved.values()].filter((r) => r.action === "CONFIRM");
  return { pending, approvedKeeps };
}

async function loadListState(db, clientId) {
  const [properties, submissions, requests] = await Promise.all([
    db.property.findMany({
      where: { clientId },
      select: { ...clientPropertySelect(), isArchived: true },
      orderBy: [{ propertyAddress: "asc" }, { id: "asc" }],
    }),
    db.propertyListSubmission.findMany({
      where: { clientId, taxYear: CLIENT_PORTAL_TAX_YEAR },
      select: { id: true, status: true, submittedAt: true },
      orderBy: { id: "desc" },
    }),
    db.propertyChangeRequest.findMany({
      where: listRequestsWhere(clientId),
      select: REQUEST_SELECT,
      orderBy: { id: "asc" },
    }),
  ]);
  const draft = submissions.find((s) => s.status === "DRAFT") ?? null;
  const lastSubmitted = submissions.find((s) => s.status === "SUBMITTED") ?? null;
  return { properties, draft, lastSubmitted, ...splitListRequests(requests) };
}

function emptyPending() {
  return { pendingAdd: null, pendingEdit: null, pendingArchive: null, pendingRestore: null, confirmation: null };
}

const PENDING_KEY = {
  UPDATE: "pendingEdit",
  ARCHIVE: "pendingArchive",
  RESTORE: "pendingRestore",
  CONFIRM: "confirmation",
};

/**
 * The intended list: active properties, plus pending adds, minus pending archives, plus pending restores.
 * Property rows are unchanged until staff approve, so this overlays pending requests on them.
 */
function buildIntendedList({ properties, draft, pending, approvedKeeps = [] }) {
  const draftId = draft?.id ?? null;
  const pendingByProperty = new Map();
  // An approved keep still shows as kept after the client reopens their list; a pending request replaces it.
  for (const request of approvedKeeps) {
    pendingByProperty.set(request.propertyId, { confirmation: requestView(request, draftId) });
  }
  const adds = [];
  for (const request of pending) {
    if (request.action === "ADD") {
      adds.push(request);
      continue;
    }
    if (!request.propertyId) continue;
    const entry = pendingByProperty.get(request.propertyId) ?? {};
    entry[PENDING_KEY[request.action]] = requestView(request, draftId);
    pendingByProperty.set(request.propertyId, entry);
  }

  const list = [];
  const archived = [];
  for (const row of properties) {
    const item = {
      ...pickClientProperty(row),
      listStatus: "EXISTING",
      isArchived: row.isArchived,
      ...emptyPending(),
      ...pendingByProperty.get(row.id),
    };
    const onList = row.isArchived ? Boolean(item.pendingRestore) : !item.pendingArchive;
    (onList ? list : archived).push(item);
  }
  for (const request of adds) {
    const view = requestView(request, draftId);
    list.push({
      id: null,
      ...pickClientProperty({ id: null, ...view.fields }),
      listStatus: "NEW",
      isArchived: false,
      ...emptyPending(),
      pendingAdd: view,
    });
  }
  return { list, archived };
}

function draftSummary(state) {
  const counts = { added: 0, edited: 0, archived: 0, restored: 0, confirmed: 0 };
  const key = { ADD: "added", UPDATE: "edited", ARCHIVE: "archived", RESTORE: "restored", CONFIRM: "confirmed" };
  for (const request of state.pending) {
    if (state.draft && request.submissionId === state.draft.id) counts[key[request.action]] += 1;
  }
  return {
    originalActiveCount: state.properties.filter((p) => !p.isArchived).length,
    ...counts,
    totalChanges: Object.values(counts).reduce((sum, n) => sum + n, 0),
  };
}

/**
 * The session client's 2027 list. `editable` is false after a submit until the client starts a new
 * draft with "Update my list"; a client who has never submitted can edit straight away.
 */
export async function listClientProperties(db, scope) {
  const [state, canEditDetails, dues] = await Promise.all([
    loadListState(db, scope.clientId),
    propertyEditsEnabled(db),
    loadClientDues(db, scope.clientId),
  ]);
  const { list, archived } = buildIntendedList(state);
  const awaitingReview = state.pending.filter((r) => !state.draft || r.submissionId !== state.draft.id);

  return {
    taxYear: CLIENT_PORTAL_TAX_YEAR,
    activeCount: list.length,
    properties: list,
    archived,
    editable: Boolean(state.draft) || !state.lastSubmitted,
    canEditDetails,
    clientNoteMaxLength: CLIENT_NOTE_MAX_LENGTH,
    lastSubmittedAt: state.lastSubmitted?.submittedAt ?? null,
    awaitingReviewCount: awaitingReview.length,
    draft: draftSummary(state),
    dues,
  };
}

/**
 * One of the session client's active properties, with any pending change on it. A missing id, another
 * client's id and an archived property are the same 404, matching what the list shows.
 */
export async function getClientProperty(db, scope, rawId) {
  const id = parseId(rawId);
  const row = await db.property.findFirst({
    where: scope.where({ id, isArchived: false }),
    select: { ...clientPropertySelect(), clientId: true },
  });
  scope.assertOwns(row);

  const [draft, lastSubmitted, requests, canEditDetails] = await Promise.all([
    db.propertyListSubmission.findFirst({
      where: { clientId: scope.clientId, status: "DRAFT", ...THIS_YEAR },
      select: { id: true },
    }),
    db.propertyListSubmission.findFirst({
      where: { clientId: scope.clientId, status: "SUBMITTED", ...THIS_YEAR },
      select: { id: true },
    }),
    db.propertyChangeRequest.findMany({
      where: listRequestsWhere(scope.clientId, { propertyId: id }),
      select: REQUEST_SELECT,
      orderBy: { id: "asc" },
    }),
    propertyEditsEnabled(db),
  ]);
  const { pending, approvedKeeps } = splitListRequests(requests);
  const property = { ...pickClientProperty(row), ...emptyPending() };
  if (approvedKeeps[0]) property.confirmation = requestView(approvedKeeps[0], draft?.id ?? null);
  for (const request of pending) {
    property[PENDING_KEY[request.action]] = requestView(request, draft?.id ?? null);
  }
  property.editable = Boolean(draft) || !lastSubmitted;
  property.canEditDetails = canEditDetails;
  property.taxYear = CLIENT_PORTAL_TAX_YEAR;
  return property;
}

/** Run fn in a transaction holding this client's list lock, so two tabs cannot open two drafts. */
function withClientLock(db, clientId, fn) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CLIENT_LIST_LOCK_NAMESPACE}::int, ${clientId}::int)`;
    return fn(tx);
  });
}

async function findDraft(tx, clientId) {
  return tx.propertyListSubmission.findFirst({
    where: { clientId, status: "DRAFT", ...THIS_YEAR },
    select: { id: true },
  });
}

function createDraft(tx, clientId) {
  return tx.propertyListSubmission.create({
    data: { clientId, taxYear: CLIENT_PORTAL_TAX_YEAR, status: "DRAFT" },
    select: { id: true },
  });
}

/**
 * The draft a change goes on. A client who has never submitted gets one on their first change. After a
 * submit the list is read-only until they choose "Update my list" (startDraft).
 */
async function writableDraft(tx, clientId) {
  const draft = await findDraft(tx, clientId);
  if (draft) return draft;
  const submitted = await tx.propertyListSubmission.findFirst({
    where: { clientId, status: "SUBMITTED", ...THIS_YEAR },
    select: { id: true },
  });
  if (submitted) {
    throw httpError(409, "Your list was submitted. Choose Update my list to make more changes.");
  }
  return createDraft(tx, clientId);
}

async function findOwnedProperty(tx, scope, rawId) {
  const row = await tx.property.findFirst({
    where: scope.where({ id: parseId(rawId) }),
    select: { ...clientPropertySelect(), clientId: true, isArchived: true },
  });
  return scope.assertOwns(row);
}

function findPending(tx, clientId, propertyId, action) {
  return tx.propertyChangeRequest.findFirst({
    where: { clientId, propertyId, action, status: "PENDING", ...THIS_YEAR_REQUEST },
    select: REQUEST_SELECT,
  });
}

/** Requests already sent for review cannot change; the client waits for the decision. */
function assertOnDraft(request, draft) {
  if (request.submissionId !== draft.id) {
    throw httpError(409, "This change was already sent for review.");
  }
}

/** ADD: a new property for the list. No Property row is created until staff approve it. */
export async function addClientProperty(db, scope, body) {
  const fields = normalizeClientPropertyInput(body, { requireAddress: true });
  const payload = pickClientProperty({ id: null, ...fields });
  delete payload.id;

  return withClientLock(db, scope.clientId, async (tx) => {
    const draft = await writableDraft(tx, scope.clientId);
    const request = await tx.propertyChangeRequest.create({
      data: { submissionId: draft.id, clientId: scope.clientId, propertyId: null, action: "ADD", payload },
      select: REQUEST_SELECT,
    });
    return requestView(request, draft.id);
  });
}

/**
 * UPDATE: proposed corrections to an existing property. `before` holds the allowlisted fields as they
 * are now and `payload` only the fields that differ, so approval never overwrites a field the client
 * did not touch. Editing again on the same draft replaces the pending edit; editing back to the current
 * values withdraws it. Refused while the owner has property edits turned off; undo still works.
 */
export async function updateClientProperty(db, scope, rawId, body) {
  if (!(await propertyEditsEnabled(db))) {
    throw httpError(403, "Property details can't be edited online. Please contact us to correct them.");
  }
  const fields = normalizeClientPropertyInput(body);
  if (Object.prototype.hasOwnProperty.call(fields, "propertyAddress") && !fields.propertyAddress) {
    throw httpError(400, "Property address is required");
  }

  return withClientLock(db, scope.clientId, async (tx) => {
    const property = await findOwnedProperty(tx, scope, rawId);
    if (property.isArchived) throw new ClientScopeError();

    const existing = await findPending(tx, scope.clientId, property.id, "UPDATE");
    const draft = await writableDraft(tx, scope.clientId);
    if (existing) assertOnDraft(existing, draft);

    const before = pickClientProperty(property);
    delete before.id;
    const proposed = { ...pickClientFields(existing?.payload), ...fields };
    const payload = {};
    for (const [field, value] of Object.entries(proposed)) {
      if (!sameClientFieldValue(value, before[field])) payload[field] = value;
    }

    if (Object.keys(payload).length === 0) {
      if (!existing) throw httpError(400, "Nothing changed.");
      await tx.propertyChangeRequest.delete({ where: { id: existing.id } });
      return { withdrawn: true };
    }
    const request = existing
      ? await tx.propertyChangeRequest.update({
          where: { id: existing.id },
          data: { payload, before },
          select: REQUEST_SELECT,
        })
      : await tx.propertyChangeRequest.create({
          data: {
            submissionId: draft.id,
            clientId: scope.clientId,
            propertyId: property.id,
            action: "UPDATE",
            payload,
            before,
          },
          select: REQUEST_SELECT,
        });
    return requestView(request, draft.id);
  });
}

/**
 * ARCHIVE, RESTORE and CONFIRM on an existing property. Asking twice returns the request already
 * pending rather than creating a second one.
 */
async function requestPropertyAction(db, scope, rawId, action) {
  return withClientLock(db, scope.clientId, async (tx) => {
    const property = await findOwnedProperty(tx, scope, rawId);
    const wantsArchived = action === "RESTORE";
    if (property.isArchived !== wantsArchived) {
      // Archive and confirm need an active property; restore needs an archived one.
      throw httpError(
        409,
        action === "RESTORE" ? "This property is already on your list." : "This property is not on your list."
      );
    }

    const existing = await findPending(tx, scope.clientId, property.id, action);
    const draft = existing ? await findDraft(tx, scope.clientId) : await writableDraft(tx, scope.clientId);
    if (existing) return requestView(existing, draft?.id ?? null);

    // Confirm and remove contradict each other. On the draft the newer choice replaces the older one;
    // once the older one was sent for review it stands until our team decides it.
    const opposite = action === "CONFIRM" ? "ARCHIVE" : action === "ARCHIVE" ? "CONFIRM" : null;
    const conflict = opposite ? await findPending(tx, scope.clientId, property.id, opposite) : null;
    if (conflict && conflict.submissionId !== draft.id) {
      throw httpError(
        409,
        action === "CONFIRM"
          ? "This property's removal is waiting for our team's review. You can confirm it again after that."
          : "This property's confirmation is waiting for our team's review. You can remove it after that."
      );
    }
    if (conflict) await tx.propertyChangeRequest.delete({ where: { id: conflict.id } });

    const request = await tx.propertyChangeRequest.create({
      data: { submissionId: draft.id, clientId: scope.clientId, propertyId: property.id, action },
      select: REQUEST_SELECT,
    });
    return requestView(request, draft.id);
  });
}

export const archiveClientProperty = (db, scope, rawId) =>
  requestPropertyAction(db, scope, rawId, "ARCHIVE");
export const restoreClientProperty = (db, scope, rawId) =>
  requestPropertyAction(db, scope, rawId, "RESTORE");
export const confirmClientProperty = (db, scope, rawId) =>
  requestPropertyAction(db, scope, rawId, "CONFIRM");

/**
 * "Confirm all": confirm every active property the client has not already confirmed or asked to remove.
 * One lock and one draft for the lot, so a long list is a single click and a single transaction.
 */
export async function confirmAllClientProperties(db, scope) {
  return withClientLock(db, scope.clientId, async (tx) => {
    const [properties, requests] = await Promise.all([
      tx.property.findMany({ where: { clientId: scope.clientId, isArchived: false }, select: { id: true } }),
      tx.propertyChangeRequest.findMany({ where: listRequestsWhere(scope.clientId), select: REQUEST_SELECT }),
    ]);
    const { pending, approvedKeeps } = splitListRequests(requests);
    const decided = new Set([
      ...pending.filter((r) => r.action === "CONFIRM" || r.action === "ARCHIVE").map((r) => r.propertyId),
      ...approvedKeeps.map((r) => r.propertyId),
    ]);
    const ids = properties.map((p) => p.id).filter((id) => !decided.has(id));
    if (ids.length === 0) return { confirmed: 0 };
    const draft = await writableDraft(tx, scope.clientId);
    await tx.propertyChangeRequest.createMany({
      data: ids.map((propertyId) => ({ submissionId: draft.id, clientId: scope.clientId, propertyId, action: "CONFIRM" })),
    });
    return { confirmed: ids.length };
  });
}

async function findOwnedDraftRequest(tx, scope, rawId) {
  const request = await tx.propertyChangeRequest.findFirst({
    where: scope.where({ id: parseId(rawId) }),
    select: REQUEST_SELECT,
  });
  scope.assertOwns(request);
  const draft = await findDraft(tx, scope.clientId);
  if (request.status !== "PENDING" || !draft) throw httpError(409, "This change was already sent for review.");
  assertOnDraft(request, draft);
  return { request, draft };
}

/** Change a new property's details while it is still on the draft. Edits to existing ones use PATCH /properties/:id. */
export async function updateClientRequest(db, scope, rawId, body) {
  return withClientLock(db, scope.clientId, async (tx) => {
    const { request, draft } = await findOwnedDraftRequest(tx, scope, rawId);
    if (request.action !== "ADD") throw httpError(400, "Only a new property's details can be changed here.");
    const fields = normalizeClientPropertyInput(
      { ...pickClientFields(request.payload), ...(body && typeof body === "object" ? body : {}) },
      { requireAddress: true }
    );
    const payload = pickClientProperty({ id: null, ...fields });
    delete payload.id;
    const updated = await tx.propertyChangeRequest.update({
      where: { id: request.id },
      data: { payload },
      select: REQUEST_SELECT,
    });
    return requestView(updated, draft.id);
  });
}

/** Undo a change that has not been submitted yet. */
export async function cancelClientRequest(db, scope, rawId) {
  return withClientLock(db, scope.clientId, async (tx) => {
    const { request } = await findOwnedDraftRequest(tx, scope, rawId);
    await tx.propertyChangeRequest.delete({ where: { id: request.id } });
    return { cancelled: true, requestId: request.id };
  });
}

/** "Update my list": open a new draft after a submit. The submitted list stays as history. */
export async function startClientDraft(db, scope) {
  return withClientLock(db, scope.clientId, async (tx) => {
    const draft = (await findDraft(tx, scope.clientId)) ?? (await createDraft(tx, scope.clientId));
    return { draftId: draft.id };
  });
}

/**
 * Send the draft for review, with an optional note to staff. A second submit, with no draft open, is a 409,
 * and so is a submit while the client owes money from earlier years (unless the owner allows it).
 */
export async function submitClientDraft(db, scope, { note } = {}, now = new Date()) {
  const clientNote = normalizeClientNote(note);
  return withClientLock(db, scope.clientId, async (tx) => {
    const draft = await findDraft(tx, scope.clientId);
    if (!draft) throw httpError(409, "There is no open list to submit.");
    const changes = await tx.propertyChangeRequest.count({ where: { submissionId: draft.id } });
    if (changes === 0) {
      throw httpError(400, "Add, change, remove or confirm at least one property before submitting.");
    }
    const dues = await loadClientDues(tx, scope.clientId);
    if (dues.blocksSubmit) throw httpError(409, DUES_BLOCK_MESSAGE, { reason: "OUTSTANDING_DUES", totalDue: dues.totalDue });
    const submission = await tx.propertyListSubmission.update({
      where: { id: draft.id },
      data: { status: "SUBMITTED", submittedAt: now, clientNote },
      select: { id: true, submittedAt: true },
    });
    return { submissionId: submission.id, submittedAt: submission.submittedAt, changes, message: SUBMITTED_MESSAGE };
  });
}

/**
 * The client's submitted lists and what happened to each change, newest first. Staff decision notes
 * are shown to the client, so the staff screen says so next to the note field.
 */
export async function listClientSubmissions(db, scope) {
  const submissions = await db.propertyListSubmission.findMany({
    where: { clientId: scope.clientId, status: "SUBMITTED", ...THIS_YEAR },
    select: {
      id: true,
      submittedAt: true,
      clientNote: true,
      requests: {
        select: { ...REQUEST_SELECT, property: { select: { propertyAddress: true } } },
        orderBy: { id: "asc" },
      },
    },
    orderBy: { submittedAt: "desc" },
    take: 20,
  });
  return submissions.map((submission) => ({
    submissionId: submission.id,
    submittedAt: submission.submittedAt,
    clientNote: submission.clientNote,
    changes: submission.requests.map((request) => ({
      ...requestView(request, null),
      propertyId: request.propertyId,
      propertyAddress: request.property?.propertyAddress ?? request.payload?.propertyAddress ?? null,
      decidedAt: request.decidedAt,
      decisionNote: request.status === "REJECTED" ? request.decisionNote : null,
    })),
  }));
}
