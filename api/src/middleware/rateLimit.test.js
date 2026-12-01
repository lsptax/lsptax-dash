import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clientIp, createRateLimit } from "./rateLimit.js";

function call(limit, ip) {
  const req = { headers: { "fly-client-ip": ip } };
  const res = {
    statusCode: 200,
    headers: {},
    set(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  };
  let passed = false;
  limit(req, res, () => {
    passed = true;
  });
  return passed ? "next" : res;
}

describe("createRateLimit", () => {
  it("allows max requests per window, then answers 429 with Retry-After", () => {
    let t = 0;
    const limit = createRateLimit({ windowMs: 60_000, max: 3, now: () => t });
    for (let i = 0; i < 3; i += 1) assert.equal(call(limit, "1.1.1.1"), "next");
    const blocked = call(limit, "1.1.1.1");
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.headers["Retry-After"], "60");

    t = 60_000;
    assert.equal(call(limit, "1.1.1.1"), "next");
  });

  it("counts each IP separately", () => {
    const limit = createRateLimit({ windowMs: 60_000, max: 1, now: () => 0 });
    assert.equal(call(limit, "1.1.1.1"), "next");
    assert.equal(call(limit, "2.2.2.2"), "next");
    assert.equal(call(limit, "1.1.1.1").statusCode, 429);
  });
});

describe("clientIp", () => {
  it("prefers Fly-Client-IP, then req.ip", () => {
    assert.equal(clientIp({ headers: { "fly-client-ip": "9.9.9.9" }, ip: "10.0.0.1" }), "9.9.9.9");
    assert.equal(clientIp({ headers: {}, ip: "10.0.0.1" }), "10.0.0.1");
  });
});
