/**
 * End-to-end client portal flow and audit trail against a real Postgres database.
 * Skipped unless TEST_DATABASE_URL points at a local, throwaway database with all migrations applied:
 *
 *   createdb -h localhost -p 5431 -U postgres lsptax_portal_test
 *   DATABASE_URL=postgresql://postgres@localhost:5431/lsptax_portal_test npx prisma migrate deploy
 *   TEST_DATABASE_URL=postgresql://postgres@localhost:5431/lsptax_portal_test node --test
 *
 * Every test truncates the portal tables, so this refuses to run against a non-local host.
 */
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { auditSqlCommenter, runWithAuditActor } from "../utils/auditContext.js";
import { clientScope } from "../utils/clientScope.js";
import {
  addClientProperty,
  archiveClientProperty,
  cancelClientRequest,
  confirmAllClientProperties,
  confirmClientProperty,
  getClientProperty,
  listClientProperties,
  listClientSubmissions as listMySubmissions,
  PROPERTY_EDITS_SETTING,
  restoreClientProperty,
  startClientDraft,
  submitClientDraft,
  updateClientProperty,
} from "./clientPortalService.js";
import {
  PROPERTY_CHANGED,
  approveClientSubmission,
  decideClientChange,
  getClientSubmission,
  listClientSubmissions,
} from "./clientChangeReviewService.js";
import { listAuditLog } from "./auditLogService.js";
import { OUTSTANDING_DUES } from "./clientDuesService.js";
import { getClientPortalActivity } from "./clientPortalActivityService.js";

const url = process.env.TEST_DATABASE_URL;
const isLocal = url && /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
const skip = !url ? "TEST_DATABASE_URL not set" : !isLocal ? "TEST_DATABASE_URL must be a local database" : false;

let db;
let pool;
let staffId;
const A = clientScope(1);
const B = clientScope(2);

// Prisma queries start when awaited, so the await has to happen inside the actor's context.
const asStaff = (fn) => runWithAuditActor({ type: "STAFF", userId: staffId, source: "test" }, async () => await fn());
const asClient = (clientId, fn) =>
  runWithAuditActor({ type: "CLIENT", clientId, source: "test" }, async () => await fn());

async function reset() {
  await db.$executeRawUnsafe(
    'TRUNCATE "AppSetting", "AuditLog", "PropertyChangeRequest", "PropertyListSubmission", "Invoice", "Property", "Client", "User" RESTART IDENTITY CASCADE'
  );
  const user = await db.user.create({
    data: { name: "Staff Reviewer", email: "reviewer@example.test", password: "x", type: "staff" },
  });
  staffId = user.id;
  await db.client.create({ data: { id: 1, type: "CLIENT", clientName: "Client A", clientNumber: "A-1", email: "a@example.test" } });
  await db.client.create({ data: { id: 2, type: "CLIENT", clientName: "Client B", clientNumber: "B-1", email: "b@example.test" } });
  for (let i = 1; i <= 10; i += 1) {
    await db.property.create({
      data: {
        id: i,
        clientId: 1,
        propertyAddress: `${i} Main St`,
        accountNumber: `R${i}`,
        cadCounty: "Harris",
        contingencyFee: "25",
        notes: "staff only",
      },
    });
  }
  await db.property.create({ data: { id: 50, clientId: 2, propertyAddress: "50 Client B Rd" } });
  await db.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"Property"', 'id'), 100)`);
  // The edit flow below needs property edits on; the "turned off" test sets it back.
  await setPropertyEdits("1");
  await db.auditLog.deleteMany();
}

const setPropertyEdits = (value) =>
  db.appSetting.upsert({
    where: { key: PROPERTY_EDITS_SETTING },
    create: { key: PROPERTY_EDITS_SETTING, value },
    update: { value },
  });

const activeCount = (clientId) => db.property.count({ where: { clientId, isArchived: false } });

describe("client portal flow (Postgres)", { skip }, () => {
  before(() => {
    pool = new pg.Pool({ connectionString: url, max: 4 });
    db = new PrismaClient({ adapter: new PrismaPg(pool), comments: [auditSqlCommenter] });
  });
  after(async () => {
    await db?.$disconnect();
    await pool?.end().catch(() => {});
  });
  beforeEach(reset);

  /** Plan fixture: 10 active, archive 2, add 5, edit 1 address, confirm 1, then submit. */
  async function submitPlanFixture() {
    await archiveClientProperty(db, A, 1);
    await archiveClientProperty(db, A, 2);
    for (let i = 1; i <= 5; i += 1) {
      await addClientProperty(db, A, { propertyAddress: `${i} New Ave`, propertyType: "Residential" });
    }
    await updateClientProperty(db, A, 3, { propertyAddress: "3 Main Street", contingencyFee: "0" });
    await confirmClientProperty(db, A, 4);
    return submitClientDraft(db, A);
  }

  it("keeps Property unchanged until approval, then lands on 10 − 2 + 5 = 13", async () => {
    const rowsBefore = await db.property.count({ where: { clientId: 1 } });
    const list = await listClientProperties(db, A);
    assert.equal(list.editable, true);

    await submitPlanFixture();
    assert.equal(await db.property.count({ where: { clientId: 1 } }), rowsBefore);
    assert.equal(await activeCount(1), 10);
    assert.equal((await db.property.findUnique({ where: { id: 3 } })).propertyAddress, "3 Main St");

    const intended = await listClientProperties(db, A);
    assert.equal(intended.activeCount, 13);
    assert.equal(intended.editable, false);
    assert.equal(intended.archived.length, 2);
    assert.equal(intended.properties.filter((p) => p.listStatus === "NEW").length, 5);

    const [queued] = await listClientSubmissions(db);
    assert.deepEqual(
      { original: queued.counts.original, added: queued.counts.added, archived: queued.counts.archived, final: queued.counts.final },
      { original: 10, added: 5, archived: 2, final: 13 }
    );

    await asStaff(() => approveClientSubmission(db, { submissionId: queued.id, userId: staffId }));
    assert.equal(await activeCount(1), 13);
    const edited = await db.property.findUnique({ where: { id: 3 } });
    assert.equal(edited.propertyAddress, "3 Main Street");
    assert.equal(edited.contingencyFee, "25");
    assert.equal(edited.notes, "staff only");
    assert.ok(await db.property.findUnique({ where: { id: 1 } }), "archived row still exists");
    assert.equal(await db.property.count({ where: { clientId: 1 } }), rowsBefore + 5);

    const decided = await getClientSubmission(db, queued.id);
    assert.equal(decided.counts.original, 10);
    assert.equal(decided.counts.final, 13);
    assert.equal(decided.counts.pending, 0);

    const afterKeepAll = await listClientProperties(db, A);
    assert.equal(afterKeepAll.activeCount, 13);
    assert.ok(afterKeepAll.properties.every((p) => p.listStatus === "EXISTING"));
    assert.ok(!(await listClientProperties(db, B)).properties.some((p) => p.propertyAddress.includes("New Ave")));
  });

  it("rejecting an add and an archive leaves Property as it was; deciding twice is a 409", async () => {
    await submitPlanFixture();
    const [queued] = await listClientSubmissions(db);
    const add = queued.requests.find((r) => r.action === "ADD");
    const archive = queued.requests.find((r) => r.action === "ARCHIVE");

    await decideClientChange(db, { requestId: add.id, decision: "REJECTED", userId: staffId, note: "Not ours" });
    await decideClientChange(db, { requestId: archive.id, decision: "REJECTED", userId: staffId });
    assert.equal(await activeCount(1), 10);
    assert.equal(await db.property.count({ where: { clientId: 1 } }), 10);

    await assert.rejects(
      decideClientChange(db, { requestId: add.id, decision: "APPROVED", userId: staffId }),
      (err) => err.statusCode === 409
    );
    const otherAdd = queued.requests.filter((r) => r.action === "ADD")[1];
    await decideClientChange(db, { requestId: otherAdd.id, decision: "APPROVED", userId: staffId });
    await assert.rejects(
      decideClientChange(db, { requestId: otherAdd.id, decision: "APPROVED", userId: staffId }),
      (err) => err.statusCode === 409
    );
    assert.equal(await db.property.count({ where: { clientId: 1 } }), 11, "one property, not two");

    const counts = (await getClientSubmission(db, queued.id)).counts;
    assert.equal(counts.final, 10 - 1 + 4);
  });

  it("keeps clients apart", async () => {
    await assert.rejects(archiveClientProperty(db, B, 1), (err) => err.statusCode === 404);
    await assert.rejects(updateClientProperty(db, B, 1, { propertyAddress: "x" }), (err) => err.statusCode === 404);
    const mine = await archiveClientProperty(db, A, 1);
    await assert.rejects(cancelClientRequest(db, B, mine.requestId), (err) => err.statusCode === 404);
    assert.equal(await db.propertyChangeRequest.count({ where: { clientId: 2 } }), 0);
  });

  it("locks the list after submit until Update my list, and refuses a second submit", async () => {
    await confirmClientProperty(db, A, 1);
    await submitClientDraft(db, A);
    await assert.rejects(submitClientDraft(db, A), (err) => err.statusCode === 409);
    await assert.rejects(archiveClientProperty(db, A, 2), (err) => err.statusCode === 409);

    const first = await startClientDraft(db, A);
    const second = await startClientDraft(db, A);
    assert.equal(first.draftId, second.draftId);
    await archiveClientProperty(db, A, 2);
    assert.equal(await db.propertyListSubmission.count({ where: { clientId: 1, status: "SUBMITTED" } }), 1);
  });

  it("dedupes confirms, withdraws an edit set back, ignores extra fields, and restores", async () => {
    const one = await confirmClientProperty(db, A, 1);
    const two = await confirmClientProperty(db, A, 1);
    assert.equal(one.requestId, two.requestId);

    const edit = await updateClientProperty(db, A, 2, { accountNumber: "R2-new", contingencyFee: "0", notes: "hi" });
    const stored = await db.propertyChangeRequest.findUnique({ where: { id: edit.requestId } });
    assert.deepEqual(stored.payload, { accountNumber: "R2-new" });
    assert.equal(stored.before.accountNumber, "R2");
    assert.deepEqual(await updateClientProperty(db, A, 2, { accountNumber: "R2" }), { withdrawn: true });

    // Stray spaces in the stored value are not a change.
    await db.property.update({ where: { id: 3 }, data: { propertyAddress: "3 Main St " } });
    const trimmedOnly = await updateClientProperty(db, A, 3, { propertyAddress: "3 Main St", accountNumber: "R3-new" });
    assert.deepEqual(trimmedOnly.fields, { accountNumber: "R3-new" });

    await db.property.update({ where: { id: 9 }, data: { isArchived: true } });
    await restoreClientProperty(db, A, 9);
    const list = await listClientProperties(db, A);
    assert.equal(list.activeCount, 10);
    assert.equal(list.draft.restored, 1);
    await assert.rejects(submitClientDraft(db, B), (err) => err.statusCode === 409);
  });

  it("records who changed what, including approvals, scripts and transactions", async () => {
    await submitPlanFixture();
    const [queued] = await listClientSubmissions(db);
    const edit = queued.requests.find((r) => r.action === "UPDATE");
    await asStaff(() => decideClientChange(db, { requestId: edit.id, decision: "APPROVED", userId: staffId }));

    const { entries } = await listAuditLog(db, { table: "property", recordId: 3 });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].operation, "UPDATE");
    assert.deepEqual(entries[0].changedFields, ["propertyAddress"]);
    assert.equal(entries[0].oldData.propertyAddress, "3 Main St");
    assert.equal(entries[0].newData.propertyAddress, "3 Main Street");
    assert.equal(entries[0].actorType, "STAFF");
    assert.equal(entries[0].actorName, "Staff Reviewer");
    assert.equal(entries[0].source, `client-change-request:${edit.id}`);
    assert.equal(entries[0].actorUserId, staffId);
    assert.equal(entries[0].clientId, 1);

    // A write outside any request is SYSTEM; a client actor survives an interactive transaction.
    await db.property.update({ where: { id: 5 }, data: { notes: "by script" } });
    await asClient(2, () => db.$transaction((tx) => tx.property.update({ where: { id: 50 }, data: { cadCity: "Katy" } })));
    // A write that changes nothing is not logged.
    await asStaff(() => db.property.update({ where: { id: 6 }, data: { notes: "staff only" } }));

    const script = (await listAuditLog(db, { table: "property", recordId: 5 })).entries[0];
    assert.equal(script.actorType, "SYSTEM");
    assert.equal(script.source, "script:clientPortalFlow.integration.test.js");
    const client = (await listAuditLog(db, { table: "property", recordId: 50 })).entries[0];
    assert.equal(client.actorType, "CLIENT");
    assert.equal(client.actorClientId, 2);
    assert.equal(client.actorName, "Client B (client)");
    assert.equal((await listAuditLog(db, { table: "property", recordId: 6 })).total, 0);

    // Invoices are traced back to the property's client.
    await asStaff(() => db.invoice.create({ data: { propertyId: 7, year: 2026, invoiceAmount: 100 } }));
    await asStaff(() => db.invoice.updateMany({ where: { propertyId: 7 }, data: { isPaid: true } }));
    const invoiceTrail = await listAuditLog(db, { table: "invoice", clientId: 1 });
    assert.deepEqual(invoiceTrail.entries.map((e) => e.operation), ["UPDATE", "INSERT"]);
    assert.deepEqual(invoiceTrail.entries[0].changedFields, ["isPaid"]);
    assert.equal(invoiceTrail.entries[0].actorName, "Staff Reviewer");
    assert.match(invoiceTrail.entries[0].recordLabel, /2026 invoice · 7 Main St/);

    // A route with spaces and slashes survives the URL-encoding round trip.
    await runWithAuditActor({ type: "STAFF", userId: staffId, source: "PUT /action/edit-client" }, async () => {
      await db.client.update({ where: { id: 2 }, data: { phoneNumber: "713 555 0100" } });
    });
    const clientEdit = (await listAuditLog(db, { table: "client", recordId: 2 })).entries[0];
    assert.equal(clientEdit.source, "PUT /action/edit-client");
    assert.deepEqual(clientEdit.newData, { phoneNumber: "713 555 0100" });

    // psql and other tools without the comment can still say who they are.
    const raw = await pool.connect();
    try {
      await raw.query("BEGIN");
      await raw.query(`SELECT set_config('app.audit_actor', $1, true)`, [
        JSON.stringify({ type: "STAFF", userId: staffId, source: "psql" }),
      ]);
      await raw.query(`UPDATE "Property" SET notes = 'from psql' WHERE id = 10`);
      await raw.query("COMMIT");
    } finally {
      raw.release();
    }
    const manual = (await listAuditLog(db, { table: "property", recordId: 10 })).entries[0];
    assert.equal(manual.actorType, "STAFF");
    assert.equal(manual.source, "psql");

    await assert.rejects(listAuditLog(db, { table: "users" }), (err) => err.statusCode === 400);
  });

  it("refuses property edits while the owner setting is off, but still allows add, remove and undo", async () => {
    await updateClientProperty(db, A, 2, { accountNumber: "R2-new" });
    await setPropertyEdits("");

    await assert.rejects(updateClientProperty(db, A, 1, { accountNumber: "R1-new" }), (err) => err.statusCode === 403);
    const list = await listClientProperties(db, A);
    assert.equal(list.canEditDetails, false);
    assert.equal((await getClientProperty(db, A, 1)).canEditDetails, false);

    await addClientProperty(db, A, { propertyAddress: "9 New Ave" });
    await archiveClientProperty(db, A, 3);
    const pendingEdit = list.properties.find((p) => p.id === 2).pendingEdit;
    await cancelClientRequest(db, A, pendingEdit.requestId);
    assert.equal((await listClientProperties(db, A)).draft.totalChanges, 2);
  });

  it("saves a new property's name on the property once staff approve the add", async () => {
    await addClientProperty(db, A, { propertyAddress: "77 Name Rd", propertyName: "  Main St duplex  " });
    const { submissionId } = await submitClientDraft(db, A);
    await asStaff(() => approveClientSubmission(db, { submissionId, userId: staffId }));
    const created = await db.property.findFirst({ where: { clientId: 1, propertyAddress: "77 Name Rd" } });
    assert.equal(created.propertyName, "Main St duplex");
    await assert.rejects(
      addClientProperty(db, A, { propertyAddress: "78 Name Rd", propertyName: "x".repeat(201) }),
      (err) => err.statusCode === 400
    );
  });

  it("lets a client who owes submit, flags the list, and holds approval until the invoice is paid", async () => {
    const invoice = (propertyId, year, data) =>
      db.invoice.create({ data: { propertyId, year, invoiceAmount: "0", ...data } });
    // Counted: sent 2026 invoice, part paid (1000 − 400 = 600), on a property that is now archived.
    await invoice(1, 2026, { invoiceAmount: "1000", amountPaid: "400", status: "SENT", accountNumber: "R1" });
    await db.property.update({ where: { id: 1 }, data: { isArchived: true } });
    // Not counted: a draft, a voided one, one marked paid, an archived row, this year's, and client B's.
    await invoice(2, 2026, { invoiceAmount: "500", status: "DRAFT" });
    await invoice(3, 2026, { invoiceAmount: "300", status: "VOIDED" });
    await invoice(4, 2025, { invoiceAmount: "200", status: "PAST_DUE", isPaid: true });
    await invoice(5, 2026, { invoiceAmount: "100", status: "SENT", isArchived: true });
    await invoice(6, 2027, { invoiceAmount: "700", status: "SENT" });
    await invoice(50, 2026, { invoiceAmount: "900", status: "SENT" });

    const { dues } = await listClientProperties(db, A);
    assert.equal(dues.totalDue, 600);
    assert.deepEqual(dues.years, [2026]);
    assert.equal("blocksSubmit" in dues, false);
    assert.deepEqual(
      dues.invoices.map((i) => [i.invoiceNumber, i.propertyAddress, i.balance]),
      [["R1 / 2026", "1 Main St", 600]]
    );
    assert.equal((await listClientProperties(db, B)).dues.totalDue, 900);

    // Submitting is allowed; the staff queue carries the red-flag data.
    await confirmClientProperty(db, A, 7);
    await addClientProperty(db, A, { propertyAddress: "88 Owed Ln" });
    const { submissionId } = await submitClientDraft(db, A);
    const [queued] = await listClientSubmissions(db);
    assert.deepEqual(queued.dues, { totalDue: 600, years: [2026] });

    // Approve all and single approve are refused while the balance stands; nothing is written.
    const owes = (err) => err.statusCode === 409 && err.details.code === OUTSTANDING_DUES && err.details.totalDue === 600;
    await assert.rejects(asStaff(() => approveClientSubmission(db, { submissionId, userId: staffId })), owes);
    const addRequest = queued.requests.find((r) => r.action === "ADD");
    await assert.rejects(
      asStaff(() => decideClientChange(db, { requestId: addRequest.id, decision: "APPROVED", userId: staffId })),
      owes
    );
    assert.equal(await db.property.count({ where: { propertyAddress: "88 Owed Ln" } }), 0);

    // Rejecting is always allowed; staff can also approve anyway.
    const confirmRequest = queued.requests.find((r) => r.action === "CONFIRM");
    await asStaff(() => decideClientChange(db, { requestId: confirmRequest.id, decision: "REJECTED", userId: staffId }));
    await asStaff(() =>
      decideClientChange(db, { requestId: addRequest.id, decision: "APPROVED", userId: staffId, overrideDues: true })
    );
    assert.equal(await db.property.count({ where: { propertyAddress: "88 Owed Ln" } }), 1);

    // Staff record the payment as usual; the flag clears and approval goes through with no other step.
    await db.invoice.updateMany({ where: { propertyId: 1 }, data: { amountPaid: "1000", isPaid: true, status: "PAID" } });
    const [afterPayment] = await listClientSubmissions(db, { status: "all" });
    assert.equal(afterPayment.dues, null);
    // The client's balance card and pop-up go away too: the portal reads the same invoices.
    assert.deepEqual((await listClientProperties(db, A)).dues, { totalDue: 0, years: [], invoices: [] });
    await startClientDraft(db, A);
    await addClientProperty(db, A, { propertyAddress: "89 Paid Ln" });
    const second = await submitClientDraft(db, A);
    assert.deepEqual(
      await asStaff(() => approveClientSubmission(db, { submissionId: second.submissionId, userId: staffId })),
      { approved: 1, skipped: [] }
    );
  });

  it("counts the season's portal activity", async () => {
    await db.client.create({ data: { id: 3, type: "CLIENT", clientName: "Client C", email: "c@example.test" } });
    await db.client.create({ data: { id: 4, type: "CLIENT", clientName: "Archived", isArchived: true } });
    const code = (clientId, consumedAt = null) =>
      db.portalLoginCode.create({
        data: {
          clientId,
          codeHash: "x",
          linkTokenHash: `t-${clientId}-${Math.random()}`,
          expiresAt: new Date(Date.now() + 60_000),
          consumedAt,
        },
      });
    // A and B emailed (A twice) and both signed in; C emailed but never signed in.
    await code(1, new Date());
    await code(1);
    await code(2, new Date());
    await code(3);
    // A submits (one add, one confirm); B starts a list but does not send it.
    await confirmClientProperty(db, A, 4);
    await addClientProperty(db, A, { propertyAddress: "90 Count Rd" });
    const { submissionId } = await submitClientDraft(db, A);
    await confirmClientProperty(db, B, 50);
    const [queued] = await listClientSubmissions(db);
    const confirmRequest = queued.requests.find((r) => r.action === "CONFIRM");
    await asStaff(() => decideClientChange(db, { requestId: confirmRequest.id, decision: "APPROVED", userId: staffId }));
    // B owes on 2026; the archived client's debt is not counted.
    await db.invoice.create({ data: { propertyId: 50, year: 2026, invoiceAmount: "100", status: "SENT" } });
    await db.property.create({ data: { id: 60, clientId: 4, propertyAddress: "60 Archived Rd" } });
    await db.invoice.create({ data: { propertyId: 60, year: 2026, invoiceAmount: "100", status: "SENT" } });
    // C opens a draft and undoes their only answer: the empty draft does not count as opening the form.
    const C = clientScope(3);
    await db.property.create({ data: { id: 70, clientId: 3, propertyAddress: "70 Undo Rd" } });
    await confirmClientProperty(db, C, 70);
    const cDraft = await listClientProperties(db, C);
    const undo = cDraft.properties.find((p) => p.id === 70);
    await cancelClientRequest(db, C, undo.confirmation.requestId);

    assert.ok(submissionId);
    assert.deepEqual(await getClientPortalActivity(db), {
      taxYear: 2027,
      activeClients: 3,
      invited: 3,
      loggedIn: 2,
      startedList: 2,
      submitted: 1,
      pendingLists: 1,
      pendingRequests: 1,
      approvedRequests: 1,
      withDues: 1,
      withDuesSubmitted: 0,
    });
  });

  it("confirm all skips confirmed and removed properties, and is a no-op the second time", async () => {
    await confirmClientProperty(db, A, 1);
    await archiveClientProperty(db, A, 2);
    assert.deepEqual(await confirmAllClientProperties(db, A), { confirmed: 8 });
    assert.deepEqual(await confirmAllClientProperties(db, A), { confirmed: 0 });
    const list = await listClientProperties(db, A);
    assert.equal(list.properties.filter((p) => p.confirmation).length, 9);
    assert.equal(list.draft.totalChanges, 10);
    await submitClientDraft(db, A);
    // Nothing left to confirm, so no draft is needed and the submitted list is not reopened.
    assert.deepEqual(await confirmAllClientProperties(db, A), { confirmed: 0 });
    assert.equal((await listClientProperties(db, A)).editable, false);
  });

  it("keeps the client's note to staff with the submitted list, trimmed, and refuses one that is too long", async () => {
    await confirmClientProperty(db, A, 1);
    await assert.rejects(
      submitClientDraft(db, A, { note: "x".repeat(2001) }),
      (err) => err.statusCode === 400
    );
    await submitClientDraft(db, A, { note: "  Sold 4 Main St in March.  " });
    const [mine] = await listMySubmissions(db, A);
    assert.equal(mine.clientNote, "Sold 4 Main St in March.");
    const [staffView] = (await listClientSubmissions(db)).filter((s) => s.clientId === 1);
    assert.equal(staffView.clientNote, "Sold 4 Main St in March.");

    await startClientDraft(db, A);
    await confirmClientProperty(db, A, 2);
    await submitClientDraft(db, A, { note: "   " });
    assert.equal((await listMySubmissions(db, A))[0].clientNote, null);
  });

  it("still shows a keep as kept after staff approve it and the client reopens the list", async () => {
    await confirmClientProperty(db, A, 1);
    const { submissionId } = await submitClientDraft(db, A);
    await asStaff(() => approveClientSubmission(db, { submissionId, userId: staffId }));
    await startClientDraft(db, A);

    const list = await listClientProperties(db, A);
    const one = list.properties.find((p) => p.id === 1);
    assert.equal(one.confirmation?.status, "APPROVED");
    assert.equal(one.confirmation?.editable, false);
    assert.equal((await getClientProperty(db, A, 1)).confirmation?.status, "APPROVED");
    assert.deepEqual(await confirmAllClientProperties(db, A), { confirmed: 9 });
  });

  it("an approved keep stops counting after a later approved removal and add-back, and can itself be removed", async () => {
    const approveOpenList = async () => {
      const { submissionId } = await submitClientDraft(db, A);
      await asStaff(() => approveClientSubmission(db, { submissionId, userId: staffId }));
      await startClientDraft(db, A);
    };
    await confirmClientProperty(db, A, 1);
    await confirmClientProperty(db, A, 2);
    await approveOpenList();
    await archiveClientProperty(db, A, 1);
    await approveOpenList();
    await restoreClientProperty(db, A, 1);
    await approveOpenList();

    const list = await listClientProperties(db, A);
    assert.equal(list.properties.find((p) => p.id === 1).confirmation, null);
    assert.equal(list.properties.find((p) => p.id === 2).confirmation?.status, "APPROVED");
    assert.equal((await getClientProperty(db, A, 1)).confirmation, null);

    // Property 2's keep was approved; the client can still remove it.
    await archiveClientProperty(db, A, 2);
    const after = await listClientProperties(db, A);
    assert.ok(after.archived.find((p) => p.id === 2)?.pendingArchive);
    // 10 active again (1 was added back); only 2, now being removed, is skipped.
    assert.deepEqual(await confirmAllClientProperties(db, A), { confirmed: 9 });
  });

  it("refuses a blank address on an edit", async () => {
    await assert.rejects(updateClientProperty(db, A, 1, { propertyAddress: "  " }), (err) => err.statusCode === 400);
    assert.equal(await db.propertyChangeRequest.count(), 0);
  });

  it("lets the newer of confirm/remove win on the draft, and refuses one that contradicts a submitted list", async () => {
    await confirmClientProperty(db, A, 1);
    await archiveClientProperty(db, A, 1);
    const onDraft = await db.propertyChangeRequest.findMany({ where: { propertyId: 1 } });
    assert.deepEqual(onDraft.map((r) => r.action), ["ARCHIVE"]);

    await submitClientDraft(db, A);
    await startClientDraft(db, A);
    await assert.rejects(confirmClientProperty(db, A, 1), (err) => err.statusCode === 409 && /waiting/.test(err.message));
    await confirmClientProperty(db, A, 2);
    await submitClientDraft(db, A);
    await startClientDraft(db, A);
    await assert.rejects(archiveClientProperty(db, A, 2), (err) => err.statusCode === 409 && /waiting/.test(err.message));
  });

  it("ignores last year's lists when deciding whether this year's list is open", async () => {
    await db.propertyListSubmission.create({
      data: { clientId: 1, taxYear: 2026, status: "SUBMITTED", submittedAt: new Date() },
    });
    assert.equal((await listClientProperties(db, A)).editable, true);
    await confirmClientProperty(db, A, 1);
    const drafts = await db.propertyListSubmission.findMany({ where: { clientId: 1, status: "DRAFT" } });
    assert.deepEqual(drafts.map((d) => d.taxYear), [2027]);
  });

  it("will not overwrite a staff correction made after the client's edit unless forced", async () => {
    await updateClientProperty(db, A, 1, { accountNumber: "A1" });
    await addClientProperty(db, A, { propertyAddress: "9 New Ave" });
    await submitClientDraft(db, A);
    await db.property.update({ where: { id: 1 }, data: { accountNumber: "B2" } });
    const [queued] = await listClientSubmissions(db);
    const edit = queued.requests.find((r) => r.action === "UPDATE");

    await assert.rejects(
      decideClientChange(db, { requestId: edit.id, decision: "APPROVED", userId: staffId }),
      (err) =>
        err.statusCode === 409 &&
        err.details.code === PROPERTY_CHANGED &&
        err.details.conflicts[0].field === "accountNumber" &&
        err.details.conflicts[0].current === "B2"
    );
    assert.equal((await db.property.findUnique({ where: { id: 1 } })).accountNumber, "B2");

    // Approve all applies the rest and leaves the conflicting edit pending.
    const result = await approveClientSubmission(db, { submissionId: queued.id, userId: staffId });
    assert.equal(result.approved, 1);
    assert.deepEqual(result.skipped.map((s) => [s.requestId, s.code]), [[edit.id, PROPERTY_CHANGED]]);

    await decideClientChange(db, { requestId: edit.id, decision: "APPROVED", userId: staffId, force: true });
    assert.equal((await db.property.findUnique({ where: { id: 1 } })).accountNumber, "A1");
  });

  it("audits bulk writes once per row, keeps cascaded invoice deletes on the client, and honours SET app.audit_actor", async () => {
    await asStaff(async () => {
      await db.property.updateMany({ where: { clientId: 1 }, data: { cadCity: "Katy" } });
    });
    const bulk = await listAuditLog(db, { table: "property", clientId: 1 });
    assert.equal(bulk.total, 10);
    assert.ok(bulk.entries.every((e) => e.actorUserId === staffId && e.changedFields.join() === "cadCity"));

    await db.invoice.create({ data: { propertyId: 8, year: 2026 } });
    await db.$executeRawUnsafe('DELETE FROM "Property" WHERE id = 8');
    const invoiceDelete = (await listAuditLog(db, { table: "invoice", operation: "delete" })).entries[0];
    assert.equal(invoiceDelete.clientId, 1);

    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `SELECT set_config('app.audit_actor', '{"type":"STAFF","userId":${staffId},"source":"maintenance"}', true)`
      );
      await tx.property.update({ where: { id: 9 }, data: { notes: "fixed by a script" } });
    });
    const scripted = (await listAuditLog(db, { table: "property", recordId: 9 })).entries[0];
    assert.equal(scripted.actorType, "STAFF");
    assert.equal(scripted.source, "maintenance");
  });
});
