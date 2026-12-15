import { httpError } from "./httpError.js";

/**
 * The only Property columns the client portal may read or propose.
 * Fees, notes, consultant, contracts, invoices and lifecycle internals stay off every /client response.
 */
export const CLIENT_PROPERTY_FIELDS = Object.freeze([
  "propertyAddress",
  "propertyName",
  "accountNumber",
  "cadCounty",
  "cadCity",
  "propertyType",
]);

/** The client portal works on one tax year's property list. */
export const CLIENT_PORTAL_TAX_YEAR = 2027;

/** Prisma `select` for a client-facing property row. */
export function clientPropertySelect() {
  const select = { id: true };
  for (const field of CLIENT_PROPERTY_FIELDS) select[field] = true;
  return select;
}

/** Build the client-facing property by picking the allowlist; never spread the Prisma row. */
export function pickClientProperty(row) {
  const property = { id: row.id };
  for (const field of CLIENT_PROPERTY_FIELDS) {
    property[field] = row[field] ?? null;
  }
  return property;
}

export const CLIENT_PROPERTY_TYPES = Object.freeze(["RESIDENTIAL", "COMMERCIAL", "BPP", "LAND"]);

const FIELD_MAX_LENGTH = Object.freeze({
  propertyAddress: 300,
  propertyName: 200,
  accountNumber: 100,
  cadCounty: 100,
  cadCity: 100,
});

/**
 * Proposed property fields from a client request body. Keys outside CLIENT_PROPERTY_FIELDS are dropped,
 * not stored. Text is trimmed and blank becomes null. Only keys present in the body are returned, so an
 * edit can send just the fields it changes. An add must include an address.
 */
export function normalizeClientPropertyInput(body, { requireAddress = false } = {}) {
  const source = body && typeof body === "object" ? body : {};
  const fields = {};
  for (const field of CLIENT_PROPERTY_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue;
    const raw = source[field];
    if (raw != null && typeof raw !== "string") throw httpError(400, `${field} must be text`);
    const value = raw?.trim() || null;

    if (field === "propertyType") {
      const type = value?.toUpperCase().replace(/[\s-]+/g, "_") ?? null;
      if (type !== null && !CLIENT_PROPERTY_TYPES.includes(type)) {
        throw httpError(400, "propertyType must be Residential, Commercial, BPP, or Land");
      }
      fields[field] = type;
      continue;
    }
    if (value && value.length > FIELD_MAX_LENGTH[field]) {
      throw httpError(400, `${field} must be at most ${FIELD_MAX_LENGTH[field]} characters`);
    }
    fields[field] = value;
  }
  if (requireAddress && !fields.propertyAddress) throw httpError(400, "Property address is required");
  return fields;
}

/**
 * Whether two values of a client field are the same once trimmed. Stored rows often carry stray spaces
 * from imports, so "12/8 " and "12/8" must not count as an edit.
 */
export function sameClientFieldValue(a, b) {
  const clean = (value) => (typeof value === "string" ? value.trim() || null : value ?? null);
  return clean(a) === clean(b);
}

/** The allowlisted fields present in a stored request payload; keys it does not have are left out. */
export function pickClientFields(payload) {
  const fields = {};
  if (!payload || typeof payload !== "object") return fields;
  for (const field of CLIENT_PROPERTY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(payload, field)) fields[field] = payload[field] ?? null;
  }
  return fields;
}
