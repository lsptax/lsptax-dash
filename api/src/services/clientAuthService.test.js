import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  LOGIN_CODE_MAX_ATTEMPTS,
  LOGIN_CODES_PER_HOUR,
  requestClientLogin,
  verifyClientLogin,
} from "./clientAuthService.js";
import { createClientPortalTestDb } from "./clientPortalTestDb.js";

const PORTAL_URL = "https://www.example.com/";
const T0 = new Date("2026-12-01T15:00:00Z");
const minutesAfter = (minutes) => new Date(T0.getTime() + minutes * 60 * 1000);

function fixtureDb() {
  return createClientPortalTestDb({
    clients: [
      { id: 1, type: "CLIENT", isArchived: false, clientName: "Client A", email: "a@example.com" },
      { id: 2, type: "CLIENT", isArchived: false, clientName: "Client B", email: "b@example.com" },
      { id: 3, type: "PROSPECT", isArchived: false, clientName: "Prospect", email: "p@example.com" },
      { id: 4, type: "CLIENT", isArchived: true, clientName: "Archived", email: "old@example.com" },
      { id: 5, type: "CLIENT", isArchived: false, clientName: "Shared 1", email: "shared@example.com" },
      { id: 6, type: "CLIENT", isArchived: false, clientName: "Shared 2", email: "shared@example.com" },
      { id: 7, type: "CLIENT", isArchived: false, clientName: "Spaced", email: "  spaced@example.com " },
      { id: 8, type: "CLIENT", isArchived: false, clientName: "Longer", email: "xa@example.com" },
    ],
  });
}

function request(db, email, now = T0) {
  return requestClientLogin({ db, email, portalUrl: PORTAL_URL, sendEmail: db.sendEmail, now });
}

describe("requestClientLogin", () => {
  it("sends one code to exactly one active client, matching email case-insensitively", async () => {
    const db = fixtureDb();
    const result = await request(db, "  A@Example.com ");
    assert.equal(result.sent, true);
    assert.equal(db.codes.length, 1);
    assert.equal(db.sentEmails.length, 1);
    assert.equal(db.sentEmails[0].toEmail, "a@example.com");
    assert.ok(db.sentEmails[0].htmlContent.includes(result.code));
    assert.ok(result.link.startsWith("https://www.example.com/client/login?token="));
  });

  it("matches a stored email that has stray spaces", async () => {
    const db = fixtureDb();
    const result = await request(db, "Spaced@example.com");
    assert.equal(result.sent, true);
    assert.equal(result.clientId, 7);
    assert.equal(db.sentEmails[0].toEmail, "spaced@example.com");
  });

  it("does not match an email that only contains the typed one", async () => {
    const db = fixtureDb();
    const result = await request(db, "a@example.com");
    assert.equal(result.clientId, 1);
  });

  it("stores hashes only", async () => {
    const db = fixtureDb();
    const result = await request(db, "a@example.com");
    const token = new URL(result.link).searchParams.get("token");
    const stored = JSON.stringify(db.codes);
    assert.ok(!stored.includes(result.code));
    assert.ok(!stored.includes(token));
  });

  for (const [label, email] of [
    ["unknown email", "nobody@example.com"],
    ["prospect", "p@example.com"],
    ["archived client", "old@example.com"],
    ["email shared by two clients", "shared@example.com"],
    ["blank email", ""],
  ]) {
    it(`creates no code and sends nothing for a ${label}`, async () => {
      const db = fixtureDb();
      const result = await request(db, email);
      assert.equal(result.sent, false);
      assert.equal(db.codes.length, 0);
      assert.equal(db.sentEmails.length, 0);
    });
  }

  it("says which clients share an email", async () => {
    const result = await request(fixtureDb(), "shared@example.com");
    assert.equal(result.reason, "shared_email");
    assert.deepEqual(result.clientIds, [5, 6]);
  });

  it(`stops after ${LOGIN_CODES_PER_HOUR} codes in an hour`, async () => {
    const db = fixtureDb();
    for (let i = 0; i < LOGIN_CODES_PER_HOUR; i += 1) {
      assert.equal((await request(db, "a@example.com", minutesAfter(i))).sent, true);
    }
    const sixth = await request(db, "a@example.com", minutesAfter(10));
    assert.equal(sixth.sent, false);
    assert.equal(db.codes.length, LOGIN_CODES_PER_HOUR);
    assert.equal((await request(db, "a@example.com", minutesAfter(61))).sent, true);
  });

  it(`sends at most ${LOGIN_CODES_PER_HOUR} codes when requests arrive at the same time`, async () => {
    const db = fixtureDb();
    const results = await Promise.all(Array.from({ length: 20 }, () => request(db, "a@example.com")));
    assert.equal(results.filter((r) => r.sent).length, LOGIN_CODES_PER_HOUR);
    assert.equal(db.codes.length, LOGIN_CODES_PER_HOUR);
    assert.equal(db.sentEmails.length, LOGIN_CODES_PER_HOUR);
  });
});

describe("verifyClientLogin", () => {
  it("accepts the emailed code once and returns that client", async () => {
    const db = fixtureDb();
    const { code } = await request(db, "a@example.com");
    const client = await verifyClientLogin({ db, email: "a@example.com", code, now: minutesAfter(1) });
    assert.equal(client.id, 1);
    assert.equal(
      await verifyClientLogin({ db, email: "a@example.com", code, now: minutesAfter(2) }),
      null
    );
  });

  it("accepts the magic link once", async () => {
    const db = fixtureDb();
    const { link } = await request(db, "a@example.com");
    const token = new URL(link).searchParams.get("token");
    assert.equal((await verifyClientLogin({ db, token, now: minutesAfter(1) })).id, 1);
    assert.equal(await verifyClientLogin({ db, token, now: minutesAfter(2) }), null);
  });

  it("rejects a code older than 15 minutes", async () => {
    const db = fixtureDb();
    const { code, link } = await request(db, "a@example.com");
    const token = new URL(link).searchParams.get("token");
    assert.equal(await verifyClientLogin({ db, email: "a@example.com", code, now: minutesAfter(15) }), null);
    assert.equal(await verifyClientLogin({ db, token, now: minutesAfter(16) }), null);
  });

  it("rejects an older code once a newer one was sent", async () => {
    const db = fixtureDb();
    const first = await request(db, "a@example.com");
    await request(db, "a@example.com", minutesAfter(1));
    const token = new URL(first.link).searchParams.get("token");
    assert.equal(
      await verifyClientLogin({ db, email: "a@example.com", code: first.code, now: minutesAfter(2) }),
      null
    );
    assert.equal(await verifyClientLogin({ db, token, now: minutesAfter(2) }), null);
  });

  it("does not let client B's code sign in as client A", async () => {
    const db = fixtureDb();
    await request(db, "a@example.com");
    const b = await request(db, "b@example.com");
    assert.equal(
      await verifyClientLogin({ db, email: "a@example.com", code: b.code, now: minutesAfter(1) }),
      null
    );
  });

  it(`locks the code after ${LOGIN_CODE_MAX_ATTEMPTS} wrong guesses`, async () => {
    const db = fixtureDb();
    const { code } = await request(db, "a@example.com");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < LOGIN_CODE_MAX_ATTEMPTS; i += 1) {
      assert.equal(await verifyClientLogin({ db, email: "a@example.com", code: wrong, now: T0 }), null);
    }
    assert.equal(await verifyClientLogin({ db, email: "a@example.com", code, now: T0 }), null);
  });

  it(`allows only ${LOGIN_CODE_MAX_ATTEMPTS} guesses when they arrive at the same time`, async () => {
    const db = fixtureDb();
    const { code } = await request(db, "a@example.com");
    const wrong = code === "000000" ? "111111" : "000000";
    const guesses = Array.from({ length: 20 }, () =>
      verifyClientLogin({ db, email: "a@example.com", code: wrong, now: T0 })
    );
    await Promise.all(guesses);
    assert.equal(db.codes[0].attempts, LOGIN_CODE_MAX_ATTEMPTS);
    assert.equal(await verifyClientLogin({ db, email: "a@example.com", code, now: T0 }), null);
  });

  it("rejects a malformed code without touching attempts", async () => {
    const db = fixtureDb();
    await request(db, "a@example.com");
    assert.equal(await verifyClientLogin({ db, email: "a@example.com", code: "12ab", now: T0 }), null);
    assert.equal(db.codes[0].attempts, 0);
  });

  it("rejects a link once the client has been archived", async () => {
    const db = fixtureDb();
    const { link } = await request(db, "a@example.com");
    const token = new URL(link).searchParams.get("token");
    db.client.findUnique = async () => ({ id: 1, type: "CLIENT", isArchived: true });
    assert.equal(await verifyClientLogin({ db, token, now: minutesAfter(1) }), null);
  });
});
