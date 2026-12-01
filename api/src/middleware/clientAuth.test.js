import { describe, it } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET ||= "test-secret-test-secret-test-secret-1234";
const { protect, SECRET_KEY } = await import("./auth.js");
const { createProtectClient, signClientToken } = await import("./clientAuth.js");

const clients = {
  1: { id: 1, type: "CLIENT", isArchived: false, clientName: "Client A", email: "a@example.com" },
  2: { id: 2, type: "PROSPECT", isArchived: false, clientName: "Prospect", email: "p@example.com" },
  3: { id: 3, type: "CLIENT", isArchived: true, clientName: "Archived", email: "old@example.com" },
};
const db = { client: { findUnique: async ({ where }) => clients[where.id] ?? null } };
const protectClient = createProtectClient({ db });

function staffToken() {
  return jwt.sign({ userId: 1, jti: "staff-jti", type: "admin" }, SECRET_KEY, { expiresIn: "1h" });
}

async function run(middleware, token) {
  const req = { headers: token ? { authorization: `Bearer ${token}` } : {} };
  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  };
  let nextCalled = false;
  await middleware(req, res, () => {
    nextCalled = true;
  });
  return { status: nextCalled ? "next" : res.statusCode, req };
}

describe("staff protect", () => {
  it("rejects a client token signed with the real secret", async () => {
    assert.equal((await run(protect, signClientToken(1))).status, 401);
  });

  it("still accepts a staff token", async () => {
    assert.equal((await run(protect, staffToken())).status, "next");
  });
});

describe("protectClient", () => {
  it("accepts a client token and loads the session client", async () => {
    const { status, req } = await run(protectClient, signClientToken(1));
    assert.equal(status, "next");
    assert.deepEqual(req.client, { id: 1, clientName: "Client A", email: "a@example.com" });
    assert.equal(req.clientAuth.clientId, 1);
  });

  it("rejects a staff token", async () => {
    assert.equal((await run(protectClient, staffToken())).status, 401);
  });

  it("rejects a missing or forged token", async () => {
    assert.equal((await run(protectClient, null)).status, 401);
    const forged = jwt.sign({ clientId: 1, jti: "x" }, "another-secret", { audience: "client" });
    assert.equal((await run(protectClient, forged)).status, 401);
  });

  it("rejects prospects, archived clients and unknown ids", async () => {
    assert.equal((await run(protectClient, signClientToken(2))).status, 401);
    assert.equal((await run(protectClient, signClientToken(3))).status, 401);
    assert.equal((await run(protectClient, signClientToken(99))).status, 401);
  });
});
