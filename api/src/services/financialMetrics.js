import { roundMoney } from "../utils/invoiceYearlyData.js";
import { intersectDateRange } from "../utils/reportFilters.js";
import {
  dateInInclusiveRange,
  parseInvoiceCalendarDate,
  parsedDateBefore,
} from "../utils/invoiceDateWindows.js";

/** Collected on paidDate: the full invoice when paid, otherwise the amount received. */
export const COLLECTED_DEFINITION_V1 = "amount_paid_on_paid_date";

export const BILLED_GROUP_BY = new Set(["taxYear", "county", "client", "property"]);

function money(value) {
  return roundMoney(Number(value) || 0);
}

/** Cash received: the amount due when the invoice is paid, otherwise amountPaid. */
function collectedPortion(invoice) {
  const due = money(invoice.invoiceAmount);
  if (due <= 0) return 0;
  if (invoice.isPaid) return due;
  const paid = money(invoice.amountPaid);
  if (paid <= 0) return 0;
  return roundMoney(Math.min(paid, due));
}

export function balanceDue(invoice) {
  return roundMoney(Math.max(0, money(invoice.invoiceAmount) - collectedPortion(invoice)));
}

function monthKey(parsed) {
  return `${parsed.y}-${String(parsed.m).padStart(2, "0")}`;
}

function emptyCounty(county) {
  const trimmed = String(county ?? "").trim();
  return trimmed || null;
}

export function sumBilledInRange(invoices, range) {
  if (!range) return { amount: 0, propertyCount: 0 };
  let amount = 0;
  const propertyIds = new Set();
  for (const invoice of invoices) {
    const parsed = parseInvoiceCalendarDate(invoice.invoiceDate);
    if (!dateInInclusiveRange(parsed, range.start, range.end)) continue;
    amount = roundMoney(amount + money(invoice.invoiceAmount));
    propertyIds.add(invoice.propertyId);
  }
  return { amount, propertyCount: propertyIds.size };
}

export function sumCollectedInRange(invoices, range) {
  if (!range) return 0;
  let amount = 0;
  for (const invoice of invoices) {
    const portion = collectedPortion(invoice);
    if (portion <= 0) continue;
    const parsed = parseInvoiceCalendarDate(invoice.paidDate);
    if (!dateInInclusiveRange(parsed, range.start, range.end)) continue;
    amount = roundMoney(amount + portion);
  }
  return amount;
}

export function collectionRate(collected, billed) {
  if (!billed) return null;
  return Math.round((collected / billed) * 10000) / 10000;
}

export function unpaidTotals(invoices) {
  let amount = 0;
  let invoiceCount = 0;
  const clientIds = new Set();
  for (const invoice of invoices) {
    const balance = balanceDue(invoice);
    if (balance <= 0) continue;
    amount = roundMoney(amount + balance);
    invoiceCount += 1;
    if (invoice.clientId != null) clientIds.add(invoice.clientId);
  }
  return {
    unpaidInvoiceCount: invoiceCount,
    unpaidClientCount: clientIds.size,
    totalUnpaid: amount,
  };
}

export function pastDueTotals(invoices, asOfIso) {
  let amount = 0;
  let invoiceCount = 0;
  for (const invoice of invoices) {
    const balance = balanceDue(invoice);
    if (balance <= 0) continue;
    const due = parseInvoiceCalendarDate(invoice.dueDate);
    if (!parsedDateBefore(due, asOfIso)) continue;
    amount = roundMoney(amount + balance);
    invoiceCount += 1;
  }
  return { pastDueReceivables: amount, pastDueInvoiceCount: invoiceCount };
}

export function paidUnpaidCounts(invoices) {
  let paidInvoiceCount = 0;
  let unpaidInvoiceCount = 0;
  for (const invoice of invoices) {
    if (invoice.isPaid) paidInvoiceCount += 1;
    else unpaidInvoiceCount += 1;
  }
  return { paidInvoiceCount, unpaidInvoiceCount };
}

export function protestTotals(invoices) {
  const propertyIds = new Set();
  let totalValueReductions = 0;
  let totalTaxSavings = 0;
  for (const invoice of invoices) {
    propertyIds.add(invoice.propertyId);
    totalValueReductions = roundMoney(
      totalValueReductions + money(invoice.appraisedReduction)
    );
    totalTaxSavings = roundMoney(totalTaxSavings + money(invoice.taxableSavings));
  }
  const invoiceCount = invoices.length;
  return {
    propertiesProtested: propertyIds.size,
    totalValueReductions,
    averageReduction: invoiceCount
      ? roundMoney(totalValueReductions / invoiceCount)
      : null,
    totalTaxSavings,
  };
}

export function invoicesMatchingBilledDate(invoices, range) {
  if (!range) return invoices;
  return invoices.filter((invoice) => {
    const parsed = parseInvoiceCalendarDate(invoice.invoiceDate);
    return dateInInclusiveRange(parsed, range.start, range.end);
  });
}

export function invoicesMatchingCollectedDate(invoices, range) {
  if (!range) return invoices;
  return invoices.filter((invoice) => {
    if (collectedPortion(invoice) <= 0) return false;
    const parsed = parseInvoiceCalendarDate(invoice.paidDate);
    return dateInInclusiveRange(parsed, range.start, range.end);
  });
}

export function moneyWindows(invoices, windows, dateConstraint = null) {
  const billedThisMonth = sumBilledInRange(
    invoices,
    intersectDateRange(windows.thisMonth, dateConstraint)
  );
  const billedLastMonth = sumBilledInRange(
    invoices,
    intersectDateRange(windows.lastMonth, dateConstraint)
  );
  const billedYtd = sumBilledInRange(
    invoices,
    intersectDateRange(windows.ytd, dateConstraint)
  );
  const billedCalendarYear = sumBilledInRange(
    invoices,
    intersectDateRange(windows.calendarYear, dateConstraint)
  );
  const collectedThisMonth = sumCollectedInRange(
    invoices,
    intersectDateRange(windows.thisMonth, dateConstraint)
  );
  const collectedLastMonth = sumCollectedInRange(
    invoices,
    intersectDateRange(windows.lastMonth, dateConstraint)
  );
  const collectedYtd = sumCollectedInRange(
    invoices,
    intersectDateRange(windows.ytd, dateConstraint)
  );
  const collectedCalendarYear = sumCollectedInRange(
    invoices,
    intersectDateRange(windows.calendarYear, dateConstraint)
  );

  return {
    billedThisMonth: billedThisMonth.amount,
    billedLastMonth: billedLastMonth.amount,
    billedYtd: billedYtd.amount,
    billedCalendarYear: billedCalendarYear.amount,
    collectedThisMonth,
    collectedLastMonth,
    collectedYtd,
    collectedCalendarYear,
    collectionRate: collectionRate(collectedYtd, billedYtd.amount),
    propertiesInvoicedThisMonth: billedThisMonth.propertyCount,
    propertiesInvoicedYtd: billedYtd.propertyCount,
  };
}

export function collectedByPaidMonth(invoices) {
  const byMonth = new Map();
  for (const invoice of invoices) {
    const portion = collectedPortion(invoice);
    if (portion <= 0) continue;
    const parsed = parseInvoiceCalendarDate(invoice.paidDate);
    if (!parsed) continue;
    const key = monthKey(parsed);
    const current = byMonth.get(key) || { year: parsed.y, month: parsed.m, collected: 0 };
    current.collected = roundMoney(current.collected + portion);
    byMonth.set(key, current);
  }
  return [...byMonth.values()].sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month
  );
}

function inCashflowScope(parsed, { asOfIso = null, range = null } = {}) {
  if (!parsed) return false;
  if (asOfIso && parsed.iso > asOfIso) return false;
  if (range && !dateInInclusiveRange(parsed, range.start, range.end)) return false;
  return true;
}

/** Sent invoices: a real invoice date, on or before asOf, inside an optional date filter. */
export function sentInvoiceTotals(invoices, scope = {}) {
  let totalExpected = 0;
  let stillToCollect = 0;
  let sentInvoiceCount = 0;
  let unpaidSentCount = 0;
  for (const invoice of invoices) {
    const billed = parseInvoiceCalendarDate(invoice.invoiceDate);
    if (!inCashflowScope(billed, scope)) continue;
    const amount = money(invoice.invoiceAmount);
    totalExpected = roundMoney(totalExpected + amount);
    sentInvoiceCount += 1;
    const balance = balanceDue(invoice);
    if (balance > 0) {
      stillToCollect = roundMoney(stillToCollect + balance);
      unpaidSentCount += 1;
    }
  }
  return { totalExpected, stillToCollect, sentInvoiceCount, unpaidSentCount };
}

/** Paid invoices with paidDate on or before asOf, inside an optional date filter. */
export function collectedThroughDate(invoices, scope = {}) {
  let amount = 0;
  for (const invoice of invoices) {
    const portion = collectedPortion(invoice);
    if (portion <= 0) continue;
    const paid = parseInvoiceCalendarDate(invoice.paidDate);
    if (!inCashflowScope(paid, scope)) continue;
    amount = roundMoney(amount + portion);
  }
  return amount;
}

/**
 * Billed and still-unpaid amounts are grouped by invoiceDate.
 * Collected is grouped by paidDate. A month can have one side without the other.
 */
export function cashflowByMonth(invoices, scope = {}) {
  const byMonth = new Map();
  const touch = (parsed) => {
    const key = monthKey(parsed);
    const current = byMonth.get(key) || {
      year: parsed.y,
      month: parsed.m,
      billed: 0,
      collected: 0,
      outstanding: 0,
    };
    byMonth.set(key, current);
    return current;
  };

  for (const invoice of invoices) {
    const billed = parseInvoiceCalendarDate(invoice.invoiceDate);
    if (inCashflowScope(billed, scope)) {
      const row = touch(billed);
      const amount = money(invoice.invoiceAmount);
      row.billed = roundMoney(row.billed + amount);
      const balance = balanceDue(invoice);
      if (balance > 0) row.outstanding = roundMoney(row.outstanding + balance);
    }
    const portion = collectedPortion(invoice);
    if (portion <= 0) continue;
    const paid = parseInvoiceCalendarDate(invoice.paidDate);
    if (inCashflowScope(paid, scope)) {
      const row = touch(paid);
      row.collected = roundMoney(row.collected + portion);
    }
  }

  return [...byMonth.values()].sort((a, b) =>
    a.year !== b.year ? a.year - b.year : a.month - b.month
  );
}

export function selectedMonthKeys(filters = {}) {
  const months = filters.months?.length ? filters.months : filters.month ? [filters.month] : [];
  return [...new Set(months.map((month) => String(month)))].sort();
}

export function filterByCalendarMonth(invoices, months, field) {
  if (!months?.length) return invoices;
  const selected = new Set(months);
  return invoices.filter((invoice) => {
    const parsed = parseInvoiceCalendarDate(invoice[field]);
    if (!parsed) return false;
    return selected.has(monthKey(parsed));
  });
}

/** One row per selected month, including months with no activity. Totals are the sum. */
export function cashflowForMonths(invoices, months, asOfIso) {
  const byKey = new Map(
    cashflowByMonth(invoices, { asOfIso }).map((row) => [
      `${row.year}-${String(row.month).padStart(2, "0")}`,
      row,
    ])
  );
  const byMonth = months.map((key) => {
    const [year, month] = key.split("-").map(Number);
    return byKey.get(key) || { year, month, billed: 0, collected: 0, outstanding: 0 };
  });
  const billed = byMonth.reduce((sum, row) => roundMoney(sum + row.billed), 0);
  const collected = byMonth.reduce((sum, row) => roundMoney(sum + row.collected), 0);
  return { billed, collected, byMonth };
}

function billedGroupKey(invoice, groupBy) {
  switch (groupBy) {
    case "taxYear":
      return {
        key: String(invoice.year ?? 0),
        taxYear: invoice.year ?? 0,
        label: String(invoice.year ?? 0),
      };
    case "county": {
      const county = emptyCounty(invoice.county);
      return {
        key: county ?? "",
        county: county ?? "",
        label: county || "(none)",
      };
    }
    case "client":
      return {
        key: String(invoice.clientId ?? ""),
        clientId: invoice.clientId ?? null,
        clientName: invoice.clientName || "",
        clientNumber: invoice.clientNumber || "",
        label: invoice.clientName || `Client ${invoice.clientId ?? ""}`,
      };
    case "property":
      return {
        key: String(invoice.propertyId ?? ""),
        propertyId: invoice.propertyId ?? null,
        county: emptyCounty(invoice.county) ?? "",
        clientId: invoice.clientId ?? null,
        clientName: invoice.clientName || "",
        label: invoice.accountNumber || `Property ${invoice.propertyId ?? ""}`,
      };
    default:
      return null;
  }
}

export function billedByGroup(invoices, groupBy) {
  if (!BILLED_GROUP_BY.has(groupBy)) return [];
  const groups = new Map();
  for (const invoice of invoices) {
    const parsed = parseInvoiceCalendarDate(invoice.invoiceDate);
    if (!parsed) continue;
    const identity = billedGroupKey(invoice, groupBy);
    if (!identity) continue;
    const current = groups.get(identity.key) || { ...identity, billed: 0, invoiceCount: 0 };
    current.billed = roundMoney(current.billed + money(invoice.invoiceAmount));
    current.invoiceCount += 1;
    groups.set(identity.key, current);
  }
  return [...groups.values()]
    .map(({ key: _key, ...rest }) => rest)
    .sort((a, b) => b.billed - a.billed);
}

export function largestUnpaidClients(invoices, limit = 10, asOfIso = null) {
  const byClient = new Map();
  for (const invoice of invoices) {
    const balance = balanceDue(invoice);
    if (balance <= 0 || invoice.clientId == null) continue;
    const current = byClient.get(invoice.clientId) || {
      clientId: invoice.clientId,
      clientName: invoice.clientName || "",
      clientNumber: invoice.clientNumber || "",
      unpaidAmount: 0,
      unpaidInvoiceCount: 0,
      pastDueAmount: 0,
    };
    current.unpaidAmount = roundMoney(current.unpaidAmount + balance);
    current.unpaidInvoiceCount += 1;
    const due = parseInvoiceCalendarDate(invoice.dueDate);
    if (asOfIso && parsedDateBefore(due, asOfIso)) {
      current.pastDueAmount = roundMoney(current.pastDueAmount + balance);
    }
    byClient.set(invoice.clientId, current);
  }
  return [...byClient.values()]
    .map(({ pastDueAmount, ...rest }) => ({
      ...rest,
      status: pastDueAmount > 0 ? "Past due" : "Not due",
    }))
    .sort((a, b) => b.unpaidAmount - a.unpaidAmount)
    .slice(0, limit);
}

/**
 * Window for "collected so far" and the matching collection rate.
 * A from/to range wins. Otherwise a calendar year, otherwise year-to-date.
 */
export function collectionPeriod(filters = {}, windows, dateConstraint, actualAsOf) {
  const asOf = actualAsOf || windows?.asOf;
  if (filters.from || filters.to) {
    const start = dateConstraint?.start || "0000-01-01";
    let end = dateConstraint?.end || asOf;
    if (asOf && end > asOf) end = asOf;
    if (start > end) return { range: null, label: "Selected dates" };
    return { range: { start, end }, label: "Selected dates" };
  }
  const hasMonth = Boolean(filters.months?.length || filters.month);
  if (filters.calendarYear != null && !hasMonth) {
    const year = filters.calendarYear;
    const full = windows.calendarYear;
    const end = asOf && full.end > asOf ? asOf : full.end;
    const label = end < `${year}-12-31` ? `YTD · ${year}` : String(year);
    return { range: { start: full.start, end }, label };
  }
  return {
    range: windows.ytd,
    label: `YTD · ${String(windows.ytd.start).slice(0, 4)}`,
  };
}

export function reductionsByCounty(invoices) {
  const byCounty = new Map();
  for (const invoice of invoices) {
    const county = emptyCounty(invoice.county) ?? "";
    const current = byCounty.get(county) || {
      county: county || "(none)",
      totalValueReductions: 0,
      totalTaxSavings: 0,
      invoiceCount: 0,
      propertyIds: new Set(),
    };
    current.totalValueReductions = roundMoney(
      current.totalValueReductions + money(invoice.appraisedReduction)
    );
    current.totalTaxSavings = roundMoney(current.totalTaxSavings + money(invoice.taxableSavings));
    current.invoiceCount += 1;
    current.propertyIds.add(invoice.propertyId);
    byCounty.set(county, current);
  }
  return [...byCounty.values()]
    .map(({ propertyIds, invoiceCount, ...rest }) => ({
      ...rest,
      propertiesProtested: propertyIds.size,
      averageReduction: invoiceCount
        ? roundMoney(rest.totalValueReductions / invoiceCount)
        : null,
    }))
    .sort((a, b) => b.totalValueReductions - a.totalValueReductions);
}

export function averagePropertiesPerClient(clientCount, propertyCount) {
  if (!clientCount) return null;
  return roundMoney(propertyCount / clientCount);
}
