import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { auditSqlCommenter, getAuditActor, restoreAuditActor, runWithAuditActor } from "./auditContext.js";

describe("auditContext", () => {
  it("tags statements with the current actor and falls back to SYSTEM", async () => {
    assert.equal(auditSqlCommenter().audit_type, "SYSTEM");
    await runWithAuditActor({ type: "STAFF", userId: 4, source: "PUT /action/edit-client" }, async () => {
      assert.deepEqual(auditSqlCommenter(), {
        audit_type: "STAFF",
        audit_user: "4",
        audit_client: undefined,
        audit_source: "PUT /action/edit-client",
      });
    });
  });

  it("keeps characters the trigger's parser stops at out of the source", () => {
    runWithAuditActor({ type: "STAFF", userId: 1, source: "GET /a*b/it's\\x" }, () => {
      assert.equal(getAuditActor().source, "GET /a_b/it_s_x");
    });
  });

  it("re-enters the request's actor when middleware continues outside its context", async () => {
    const req = { auditActor: { type: "STAFF", userId: 7, source: "POST /csv/upload-invoices" } };
    // Stand-in for multer, which calls next() from a stream event with no async context.
    const seen = await new Promise((resolve) => {
      setImmediate(() => restoreAuditActor(req, {}, () => resolve(getAuditActor())));
    });
    assert.equal(seen.userId, 7);
    assert.equal(seen.type, "STAFF");
  });
});
