import { CLIENT_PORTAL_TAX_YEAR } from "../utils/clientPortalFields.js";
import { roundMoney } from "../utils/invoiceYearlyData.js";
import { balanceDue } from "./financialMetrics.js";

/**
 * What a client still owes from earlier tax years.
 *
 * Counted: invoices from before the portal year that were sent (SENT or PAST_DUE) and still have a balance,
 * on any of the client's properties, including archived ones, so removing a property does not clear its debt.
 * Not counted: drafts (never sent to the client), voided and written-off invoices, and archived invoice rows.
 * The balance uses the owner dashboard's rule: paid in full is 0, otherwise invoice amount minus amountPaid.
 *
 * Clients who owe can still build and submit their list; they see the balance in the portal. Staff see a red
 * flag on the request, and approving it is refused until the payment is recorded on the invoice (or staff
 * approve anyway). Staff "verify" a payment by recording it on the invoice as they do today.
 */

export const OUTSTANDING_DUES = "OUTSTANDING_DUES";

/** Matches the printed invoice: "<account number> / <year>". */
function invoiceNumber(accountNumber, year) {
  return accountNumber ? `${accountNumber} / ${year}` : String(year);
}

function duesWhere(clientFilter) {
  return {
    isArchived: false,
    year: { gt: 0, lt: CLIENT_PORTAL_TAX_YEAR },
    status: { in: ["SENT", "PAST_DUE"] },
    property: clientFilter,
  };
}

const BALANCE_SELECT = { id: true, year: true, invoiceAmount: true, amountPaid: true, isPaid: true };

export async function loadClientDues(db, clientId) {
  const rows = await db.invoice.findMany({
    where: duesWhere({ clientId }),
    select: {
      ...BALANCE_SELECT,
      invoiceDate: true,
      dueDate: true,
      property: { select: { propertyAddress: true, accountNumber: true } },
    },
    orderBy: [{ year: "asc" }, { id: "asc" }],
  });

  const invoices = [];
  let totalDue = 0;
  for (const row of rows) {
    const balance = balanceDue(row);
    if (balance <= 0) continue;
    totalDue = roundMoney(totalDue + balance);
    invoices.push({
      invoiceId: row.id,
      invoiceNumber: invoiceNumber(row.property?.accountNumber, row.year),
      year: row.year,
      propertyAddress: row.property?.propertyAddress ?? null,
      invoiceDate: row.invoiceDate ?? null,
      dueDate: row.dueDate ?? null,
      balance,
    });
  }

  return { totalDue, years: [...new Set(invoices.map((i) => i.year))], invoices };
}

/**
 * Earlier-year balance per client, for the staff review queue and the activity counts.
 * Pass clientIds to limit the query, or null for every client. Clients who owe nothing are left out of the map.
 */
export async function loadDuesByClient(db, clientIds = null) {
  if (Array.isArray(clientIds) && clientIds.length === 0) return new Map();
  const rows = await db.invoice.findMany({
    where: duesWhere(Array.isArray(clientIds) ? { clientId: { in: clientIds } } : undefined),
    select: { ...BALANCE_SELECT, property: { select: { clientId: true } } },
  });
  const byClient = new Map();
  for (const row of rows) {
    const balance = balanceDue(row);
    if (balance <= 0) continue;
    const clientId = row.property.clientId;
    const entry = byClient.get(clientId) ?? { totalDue: 0, years: new Set() };
    entry.totalDue = roundMoney(entry.totalDue + balance);
    entry.years.add(row.year);
    byClient.set(clientId, entry);
  }
  for (const [clientId, entry] of byClient) {
    byClient.set(clientId, { totalDue: entry.totalDue, years: [...entry.years].sort((a, b) => a - b) });
  }
  return byClient;
}
