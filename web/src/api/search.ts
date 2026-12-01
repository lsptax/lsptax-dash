import { authFetch, getApiBaseUrl } from "@/api/client";

export type PortalSearchSectionId = "clients" | "properties" | "prospects";

export type PortalSearchItem = {
  id: number;
  clientId?: number;
  title: string;
  subtitle: string;
  kind: string;
  ownerType: "CLIENT" | "PROSPECT";
  /** The record, or for a property its client, is archived. */
  archived?: boolean;
};

export type PortalSearchSection = {
  id: PortalSearchSectionId;
  label: string;
  total: number;
  items: PortalSearchItem[];
};

export type PortalSearchResponse = {
  query: string;
  /** Active records. */
  sections: PortalSearchSection[];
  /** Archived records (or properties of archived clients), shown only under the Archived filter. */
  archivedSections?: PortalSearchSection[];
};

export async function searchPortal(
  q: string,
  signal?: AbortSignal
): Promise<PortalSearchResponse> {
  const params = new URLSearchParams({ q });
  const response = await authFetch(`${getApiBaseUrl()}/api/search?${params.toString()}`, {
    signal,
  });
  if (!response.ok) throw new Error("Search failed");
  return response.json();
}
