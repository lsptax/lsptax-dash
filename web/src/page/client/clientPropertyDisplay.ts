import type { ClientPendingChanges, ClientPropertyType } from "@/api/clientPortal";

const CLIENT_PROPERTY_TYPE_LABELS: Record<string, string> = {
  RESIDENTIAL: "Residential",
  COMMERCIAL: "Commercial",
  BPP: "Business personal property",
  LAND: "Land",
};

export function clientPropertyTypeLabel(type: ClientPropertyType) {
  return type ? CLIENT_PROPERTY_TYPE_LABELS[type] ?? type : "—";
}

export function dash(value: string | null | undefined) {
  return value?.trim() ? value : "—";
}

export type RowState = "new" | "confirmed" | "removing" | "removed" | "addingBack" | "toReview";

/** Where a property stands on the client's list, from its pending requests. Works for list rows and the detail page. */
export function rowState(item: ClientPendingChanges & { isArchived?: boolean }): RowState {
  if (item.pendingAdd) return "new";
  if (item.isArchived) return item.pendingRestore ? "addingBack" : "removed";
  if (item.pendingArchive) return "removing";
  if (item.confirmation) return "confirmed";
  return "toReview";
}

/** "Main St duplex · Residential · Katy, Harris County · Account R1", leaving out whatever is blank. */
export function propertyMetaLine(fields: {
  propertyName?: string | null;
  propertyType: ClientPropertyType;
  cadCounty: string | null;
  cadCity: string | null;
  accountNumber: string | null;
}) {
  const place = [fields.cadCity?.trim(), fields.cadCounty?.trim() ? `${fields.cadCounty.trim()} County` : null]
    .filter(Boolean)
    .join(", ");
  return [
    fields.propertyName?.trim() || null,
    fields.propertyType ? clientPropertyTypeLabel(fields.propertyType) : null,
    place || null,
    fields.accountNumber?.trim() ? `Account ${fields.accountNumber.trim()}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Addresses in the order people expect: 2 Main St before 10 Main St. */
export const addressCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function formatClientDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

/** Status chip colours on top of the Badge variants, so confirmed, removing and rejected never look alike. */
export const BADGE_CONFIRMED = "border-transparent bg-emerald-100 text-emerald-900 hover:bg-emerald-100";
export const BADGE_REMOVING = "border-transparent bg-amber-100 text-amber-900 hover:bg-amber-100";
export const BADGE_REJECTED = "border-transparent bg-red-100 text-red-900 hover:bg-red-100";

/** Left edge colour and status chip per state, shared by list rows and the detail page so they always agree. */
export const STATE_STYLE: Record<RowState, { rail: string; chip?: { label: string; className?: string } }> = {
  toReview: { rail: "border-l-site-line" },
  confirmed: { rail: "border-l-emerald-500", chip: { label: "Kept", className: BADGE_CONFIRMED } },
  new: { rail: "border-l-site-navy", chip: { label: "New" } },
  removing: { rail: "border-l-amber-500", chip: { label: "Will be removed", className: BADGE_REMOVING } },
  removed: { rail: "border-l-site-line", chip: { label: "Removed" } },
  addingBack: { rail: "border-l-site-navy", chip: { label: "Adding back" } },
};
