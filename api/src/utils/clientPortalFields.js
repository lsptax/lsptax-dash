/**
 * The only Property columns the client portal may read or propose.
 * Fees, notes, consultant, contracts, invoices and lifecycle internals stay off every /client response.
 */
export const CLIENT_PROPERTY_FIELDS = Object.freeze([
  "propertyAddress",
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
