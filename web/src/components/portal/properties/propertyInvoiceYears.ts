/**
 * Tax-season years.
 *
 * The active season is 2027: its column takes this year's values. 2026 stays visible beside it as history
 * (nothing is moved or deleted; each year is its own invoice row). 2025 is left off the property screens,
 * but its invoice rows stay in the database and in the invoice list's year filter.
 * To roll to the next season, bump CURRENT_TAX_YEAR here and CLIENT_PORTAL_TAX_YEAR in the API.
 */
export const CURRENT_TAX_YEAR = 2027;

/** Years shown on the property view and edit year tables and the view-property generate-invoice control. */
export const PROPERTY_INVOICE_YEARS: number[] = [CURRENT_TAX_YEAR - 1, CURRENT_TAX_YEAR];

/** Years offered by invoice filters and send dialogs, so older invoices stay reachable. */
export const INVOICE_YEARS: number[] = [2025, 2026, CURRENT_TAX_YEAR];

/** Column heading for a year on the property year tables, e.g. "2027 · Current" or "2026 · History". */
export function propertyYearLabel(year: number): string {
  return year === CURRENT_TAX_YEAR ? `${year} · Current` : `${year} · History`;
}

/** Default year for sending invoices: this calendar year, kept within the invoice years. */
export function defaultInvoiceYear(): number {
  const now = new Date().getFullYear();
  return Math.min(Math.max(now, INVOICE_YEARS[0]), INVOICE_YEARS[INVOICE_YEARS.length - 1]);
}
