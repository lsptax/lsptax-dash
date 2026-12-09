import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clientScope, ClientScopeError } from "../utils/clientScope.js";
import { CLIENT_PROPERTY_FIELDS } from "../utils/clientPortalFields.js";
import { getClientProperty, listClientProperties } from "./clientPortalService.js";
import { createClientPortalTestDb } from "./clientPortalTestDb.js";

const INTERNAL_FIELDS = [
  "contingencyFee",
  "flatFee",
  "bppFee",
  "notes",
  "lifecycleNotes",
  "lifecycleHistory",
  "consultantId",
  "clientId",
];

function property(id, clientId, overrides = {}) {
  return {
    id,
    clientId,
    propertyAddress: `${id} Main St, Houston, TX`,
    accountNumber: `R${id}`,
    cadCounty: "Harris",
    cadCity: "Houston",
    propertyType: "RESIDENTIAL",
    isArchived: false,
    contingencyFee: "25",
    flatFee: "100",
    bppFee: "50",
    notes: "staff only",
    lifecycleNotes: "internal",
    lifecycleHistory: [{ notes: "internal" }],
    consultantId: 9,
    ...overrides,
  };
}

// Client A: 3 active + 1 archived. Client B: 1 active.
function fixtureDb() {
  return createClientPortalTestDb({
    properties: [
      property(1, 1),
      property(2, 1),
      property(3, 1),
      property(4, 1, { isArchived: true, propertyAddress: "4 Archived Ln" }),
      property(10, 2, { propertyAddress: "10 Client B Rd" }),
    ],
  });
}

describe("clientScope", () => {
  it("throws a 404 error when a row belongs to another client", () => {
    const scope = clientScope(1);
    assert.throws(() => scope.assertOwns({ id: 10, clientId: 2 }), ClientScopeError);
    assert.throws(() => scope.assertOwns(null), (err) => err.statusCode === 404);
    assert.deepEqual(scope.assertOwns({ id: 1, clientId: 1 }), { id: 1, clientId: 1 });
  });

  it("keeps the session clientId even when the caller passes another one", () => {
    assert.deepEqual(clientScope(1).where({ id: 5, clientId: 2 }), { id: 5, clientId: 1 });
  });

  it("refuses to build a scope without a session clientId", () => {
    assert.throws(() => clientScope(undefined));
    assert.throws(() => clientScope("abc"));
  });
});

describe("listClientProperties", () => {
  it("counts only the session client's active properties", async () => {
    const result = await listClientProperties(fixtureDb(), clientScope(1));
    assert.equal(result.taxYear, 2027);
    assert.equal(result.activeCount, 3);
    assert.deepEqual(
      result.properties.map((p) => p.id),
      [1, 2, 3]
    );
    assert.ok(!result.properties.some((p) => p.propertyAddress === "4 Archived Ln"));
    assert.ok(result.properties.every((p) => p.listStatus === "EXISTING"));
  });

  it("does not show client A's addresses to client B", async () => {
    const result = await listClientProperties(fixtureDb(), clientScope(2));
    assert.deepEqual(
      result.properties.map((p) => p.propertyAddress),
      ["10 Client B Rd"]
    );
  });

  it("returns an empty list and a 0 count for a client with no properties", async () => {
    const result = await listClientProperties(fixtureDb(), clientScope(3));
    assert.equal(result.activeCount, 0);
    assert.deepEqual(result.properties, []);
  });

  it("returns no internal fields", async () => {
    const result = await listClientProperties(fixtureDb(), clientScope(1));
    for (const p of result.properties) {
      for (const field of INTERNAL_FIELDS) assert.ok(!(field in p), `${field} leaked`);
    }
  });
});

describe("getClientProperty", () => {
  it("returns only allowlisted fields for the client's own property", async () => {
    const result = await getClientProperty(fixtureDb(), clientScope(1), "2");
    const pendingKeys = ["pendingAdd", "pendingEdit", "pendingArchive", "pendingRestore", "confirmation", "editable", "canEditDetails", "taxYear"];
    assert.deepEqual(Object.keys(result).sort(), ["id", ...CLIENT_PROPERTY_FIELDS, ...pendingKeys].sort());
    for (const field of INTERNAL_FIELDS) assert.ok(!(field in result), `${field} leaked`);
  });

  it("gives the same 404 for another client's property and a missing id", async () => {
    const db = fixtureDb();
    await assert.rejects(getClientProperty(db, clientScope(1), "10"), (err) => err.statusCode === 404);
    await assert.rejects(getClientProperty(db, clientScope(1), "999"), (err) => err.statusCode === 404);
    await assert.rejects(getClientProperty(db, clientScope(1), "abc"), (err) => err.statusCode === 404);
  });

  it("gives a 404 for the client's own archived property, which is not on the list", async () => {
    await assert.rejects(getClientProperty(fixtureDb(), clientScope(1), "4"), (err) => err.statusCode === 404);
  });
});
