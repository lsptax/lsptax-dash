import { httpError } from "../utils/httpError.js";

/**
 * Read side of the audit trail. Rows are written by the audit_row_change() database trigger; nothing in
 * the app inserts or edits them.
 */

const TABLES = Object.freeze({ client: "Client", property: "Property", invoice: "Invoice" });
const ACTOR_TYPES = new Set(["STAFF", "CLIENT", "SYSTEM"]);
const MAX_PAGE_SIZE = 200;

function optionalId(value, name) {
  if (value == null || value === "") return undefined;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, `${name} must be a positive whole number`);
  return id;
}

function optionalDate(value, name) {
  if (value == null || value === "") return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw httpError(400, `${name} must be a date`);
  return date;
}

/** Build the Prisma filter from query-string values. Unknown values are a 400, not ignored. */
export function auditLogWhere(query = {}) {
  const where = {};
  if (query.table) {
    const tableName = TABLES[String(query.table).toLowerCase()];
    if (!tableName) throw httpError(400, "table must be client, property, or invoice");
    where.tableName = tableName;
  }
  const recordId = optionalId(query.recordId, "recordId");
  if (recordId) {
    if (!where.tableName) throw httpError(400, "recordId needs a table");
    where.recordId = recordId;
  }
  const clientId = optionalId(query.clientId, "clientId");
  if (clientId) where.clientId = clientId;
  const actorUserId = optionalId(query.actorUserId, "actorUserId");
  if (actorUserId) where.actorUserId = actorUserId;
  if (query.actorType) {
    const actorType = String(query.actorType).toUpperCase();
    if (!ACTOR_TYPES.has(actorType)) throw httpError(400, "actorType must be staff, client, or system");
    where.actorType = actorType;
  }
  if (query.operation) {
    const operation = String(query.operation).toUpperCase();
    if (!["INSERT", "UPDATE", "DELETE"].includes(operation)) {
      throw httpError(400, "operation must be insert, update, or delete");
    }
    where.operation = operation;
  }
  if (query.field) where.changedFields = { has: String(query.field) };
  const from = optionalDate(query.from, "from");
  const to = optionalDate(query.to, "to");
  if (from || to) where.createdAt = { ...(from && { gte: from }), ...(to && { lte: to }) };
  return where;
}

function recordLabel(row, names) {
  const data = row.newData ?? row.oldData ?? {};
  if (row.tableName === "Client") return data.clientName ?? names.clients.get(row.recordId) ?? null;
  if (row.tableName === "Property") return data.propertyAddress ?? names.properties.get(row.recordId) ?? null;
  if (row.tableName === "Invoice") {
    // UPDATE rows hold only changed columns, so fall back to the invoice as it is now.
    const invoice = names.invoices.get(row.recordId);
    const year = data.year ?? invoice?.year;
    const address = names.properties.get(Number(data.propertyId ?? invoice?.propertyId)) ?? null;
    const title = year ? `${year} invoice` : "Invoice";
    return address ? `${title} · ${address}` : title;
  }
  return null;
}

/** Current names for the users, clients and properties a page of rows refers to. */
async function loadNames(db, rows) {
  const userIds = new Set();
  const clientIds = new Set();
  const propertyIds = new Set();
  const invoiceIds = new Set();
  for (const row of rows) {
    if (row.actorUserId) userIds.add(row.actorUserId);
    if (row.actorClientId) clientIds.add(row.actorClientId);
    if (row.clientId) clientIds.add(row.clientId);
    if (row.tableName === "Property") propertyIds.add(row.recordId);
    if (row.tableName === "Invoice") invoiceIds.add(row.recordId);
  }
  const invoices = invoiceIds.size
    ? await db.invoice.findMany({ where: { id: { in: [...invoiceIds] } }, select: { id: true, year: true, propertyId: true } })
    : [];
  for (const row of rows) {
    if (row.tableName !== "Invoice") continue;
    const propertyId = Number((row.newData ?? row.oldData)?.propertyId);
    if (Number.isInteger(propertyId)) propertyIds.add(propertyId);
  }
  for (const invoice of invoices) propertyIds.add(invoice.propertyId);
  const [users, clients, properties] = await Promise.all([
    userIds.size
      ? db.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true, email: true } })
      : [],
    clientIds.size
      ? db.client.findMany({ where: { id: { in: [...clientIds] } }, select: { id: true, clientName: true } })
      : [],
    propertyIds.size
      ? db.property.findMany({ where: { id: { in: [...propertyIds] } }, select: { id: true, propertyAddress: true } })
      : [],
  ]);
  return {
    users: new Map(users.map((u) => [u.id, u.name || u.email])),
    clients: new Map(clients.map((c) => [c.id, c.clientName])),
    properties: new Map(properties.map((p) => [p.id, p.propertyAddress])),
    invoices: new Map(invoices.map((i) => [i.id, i])),
  };
}

function actorName(row, names) {
  if (row.actorType === "STAFF") return names.users.get(row.actorUserId) ?? (row.actorUserId ? `User ${row.actorUserId}` : "Staff");
  if (row.actorType === "CLIENT") {
    const name = names.clients.get(row.actorClientId);
    return name ? `${name} (client)` : "Client";
  }
  return "System";
}

/** A page of audit rows, newest first, with readable names for who and what. */
export async function listAuditLog(db, query = {}) {
  const where = auditLogWhere(query);
  const pageSize = Math.min(Math.max(Number(query.pageSize) || 50, 1), MAX_PAGE_SIZE);
  const page = Math.max(Number(query.page) || 1, 1);

  const [rows, total] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.auditLog.count({ where }),
  ]);
  const names = await loadNames(db, rows);

  return {
    page,
    pageSize,
    total,
    entries: rows.map((row) => ({
      // BigInt does not serialize to JSON.
      id: String(row.id),
      table: row.tableName.toLowerCase(),
      recordId: row.recordId,
      recordLabel: recordLabel(row, names),
      clientId: row.clientId,
      clientName: row.clientId ? names.clients.get(row.clientId) ?? null : null,
      operation: row.operation,
      changedFields: row.changedFields,
      oldData: row.oldData,
      newData: row.newData,
      actorType: row.actorType,
      actorUserId: row.actorUserId,
      actorClientId: row.actorClientId,
      actorName: actorName(row, names),
      source: row.source,
      createdAt: row.createdAt,
    })),
  };
}
