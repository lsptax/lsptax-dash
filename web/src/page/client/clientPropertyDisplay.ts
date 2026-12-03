import type { ClientPropertyType } from "@/api/clientPortal";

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

export function countyCityLine(cadCounty: string | null, cadCity: string | null) {
  const parts = [cadCity?.trim(), cadCounty?.trim() ? `${cadCounty.trim()} County` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

export function formatClientDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}
