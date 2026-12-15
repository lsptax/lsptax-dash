import { CLIENT_PORTAL_TAX_YEAR } from "../utils/clientPortalFields.js";
import { roundMoney } from "../utils/invoiceYearlyData.js";
import { balanceDue } from "./financialMetrics.js";

/**
 * What a client still owes from earlier tax years, shown in the portal before they confirm this year's list.
 *
 * Counted: invoices from before the portal year that were sent (SENT or PAST_DUE) and still have a balance,
 * on any of the client's properties, including archived ones, so removing a property does not clear its debt.
 * Not counted: drafts (never sent to the client), voided and written-off invoices, and archived invoice rows.
 * The balance uses the owner dashboard's rule: paid in full is 0, otherwise invoice amount minus amountPaid.
 * Staff "verify" a payment by recording it on the invoice as they do today; the block lifts on the next load.
 */

/**
 * Owner setting (Settings → Client portal). No row means off: a client who owes money from earlier years can
 * build their list but cannot submit it. Turn it on to let them submit anyway; they still see their balance.
 */
export const ALLOW_SUBMIT_WITH_DUES_SETTING = "CLIENT_PORTAL_ALLOW_SUBMIT_WITH_DUES";

export const DUES_BLOCK_MESSAGE =
  "Please pay your outstanding balance before submitting your list. If you have already paid, call or email us and we will update your account.";

async function submitWithDuesAllowed(db) {
  const row = await db.appSetting.findUnique({
    where: { key: ALLOW_SUBMIT_WITH_DUES_SETTING },
    select: { value: true },
  });
  return row?.value === "1";
}

/** Matches the printed invoice: "<account number> / <year>". */
function invoiceNumber(accountNumber, year) {
  return accountNumber ? `${accountNumber} / ${year}` : String(year);
}

export async function loadClientDues(db, clientId) {
  const [rows, allowed] = await Promise.all([
    db.invoice.findMany({
      where: {
        isArchived: false,
        year: { gt: 0, lt: CLIENT_PORTAL_TAX_YEAR },
        status: { in: ["SENT", "PAST_DUE"] },
        property: { clientId },
      },
      select: {
        id: true,
        year: true,
        invoiceAmount: true,
        amountPaid: true,
        isPaid: true,
        invoiceDate: true,
        dueDate: true,
        property: { select: { propertyAddress: true, accountNumber: true } },
      },
      orderBy: [{ year: "asc" }, { id: "asc" }],
    }),
    submitWithDuesAllowed(db),
  ]);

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

  return {
    totalDue,
    years: [...new Set(invoices.map((i) => i.year))],
    invoices,
    blocksSubmit: totalDue > 0 && !allowed,
  };
}
