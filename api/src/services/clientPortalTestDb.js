/**
 * In-memory stand-in for the Prisma calls the client portal services make. Test-only.
 * Supports just the query shapes those services use, so a new shape fails loudly instead of matching wrongly.
 */

function matchesEmail(value, filter) {
  if (filter === undefined) return true;
  return (value ?? "").toLowerCase().includes(filter.contains.toLowerCase());
}

function pickSelected(row, select) {
  if (!select) return { ...row };
  const out = {};
  for (const [key, on] of Object.entries(select)) if (on) out[key] = row[key];
  return out;
}

function matchesWhere(row, where = {}) {
  for (const [key, value] of Object.entries(where)) {
    if (key === "email") {
      if (!matchesEmail(row.email, value)) return false;
    } else if (value && typeof value === "object" && "gte" in value) {
      if (!(row[key] >= value.gte)) return false;
    } else if (value && typeof value === "object" && "lt" in value) {
      if (!(row[key] < value.lt)) return false;
    } else if (row[key] !== value) {
      return false;
    }
  }
  return true;
}

export function createClientPortalTestDb({
  clients = [],
  properties = [],
  submissions = [],
  requests = [],
  settings = [],
  invoices = [],
} = {}) {
  const codes = [];
  const sentEmails = [];
  let nextCodeId = 1;
  // Transactions run one at a time, standing in for the advisory lock the service takes.
  let transactionQueue = Promise.resolve();

  const db = {
    codes,
    sentEmails,
    sendEmail: async (params) => {
      sentEmails.push(params);
    },
    $executeRaw: async () => 0,
    $transaction: (fn) => {
      const run = transactionQueue.then(() => fn(db));
      transactionQueue = run.catch(() => {});
      return run;
    },
    client: {
      findMany: async ({ where, select, take }) =>
        clients
          .filter((c) => matchesWhere(c, where))
          .slice(0, take ?? Infinity)
          .map((c) => pickSelected(c, select)),
      findUnique: async ({ where, select }) => {
        const row = clients.find((c) => c.id === where.id);
        return row ? pickSelected(row, select) : null;
      },
    },
    property: {
      findMany: async ({ where, select }) =>
        properties
          .filter((p) => matchesWhere(p, where))
          .sort((a, b) => (a.propertyAddress ?? "").localeCompare(b.propertyAddress ?? "") || a.id - b.id)
          .map((p) => pickSelected(p, select)),
      findFirst: async ({ where, select }) => {
        const row = properties.find((p) => matchesWhere(p, where));
        return row ? pickSelected(row, select) : null;
      },
    },
    // Read-only here: list writes are covered by clientPortalFlow.integration.test.js against Postgres.
    propertyListSubmission: {
      findMany: async ({ where, select }) =>
        submissions
          .filter((r) => matchesWhere(r, where))
          .sort((a, b) => b.id - a.id)
          .map((r) => pickSelected(r, select)),
      findFirst: async ({ where, select }) => {
        const row = submissions.find((r) => matchesWhere(r, where));
        return row ? pickSelected(row, select) : null;
      },
    },
    // Only the shape clientDuesService uses. Each invoice fixture carries its property inline.
    invoice: {
      findMany: async ({ where }) =>
        invoices
          .filter(
            (i) =>
              i.isArchived === where.isArchived &&
              i.year > where.year.gt &&
              i.year < where.year.lt &&
              where.status.in.includes(i.status) &&
              i.property.clientId === where.property.clientId
          )
          .sort((a, b) => a.year - b.year || a.id - b.id)
          .map((i) => ({ ...i, property: { ...i.property } })),
    },
    appSetting: {
      findUnique: async ({ where, select }) => {
        const row = settings.find((r) => r.key === where.key);
        return row ? pickSelected(row, select) : null;
      },
    },
    propertyChangeRequest: {
      findMany: async ({ where, select }) =>
        requests
          .filter((r) => matchesWhere(r, where))
          .sort((a, b) => a.id - b.id)
          .map((r) => pickSelected(r, select)),
      findFirst: async ({ where, select }) => {
        const row = requests.filter((r) => matchesWhere(r, where)).sort((a, b) => a.id - b.id)[0];
        return row ? pickSelected(row, select) : null;
      },
    },
    portalLoginCode: {
      count: async ({ where }) => codes.filter((r) => matchesWhere(r, where)).length,
      create: async ({ data }) => {
        const row = { id: nextCodeId++, attempts: 0, consumedAt: null, ...data };
        codes.push(row);
        return { ...row };
      },
      findUnique: async ({ where }) => {
        const row = codes.find((r) => r.linkTokenHash === where.linkTokenHash);
        return row ? { ...row } : null;
      },
      findFirst: async ({ where }) => {
        const rows = codes.filter((r) => matchesWhere(r, where)).sort((a, b) => b.id - a.id);
        return rows[0] ? { ...rows[0] } : null;
      },
      // Applied in one synchronous step, like a single SQL UPDATE.
      updateMany: async ({ where, data }) => {
        const rows = codes.filter((r) => matchesWhere(r, where));
        for (const row of rows) {
          for (const [key, value] of Object.entries(data)) {
            row[key] = value && typeof value === "object" && "increment" in value ? row[key] + value.increment : value;
          }
        }
        return { count: rows.length };
      },
    },
  };
  return db;
}
