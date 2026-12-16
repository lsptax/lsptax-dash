/**
 * Staff side of the client portal: the review queue for client change requests, the portal invite,
 * and the audit trail of Client, Property and Invoice changes.
 */
import { authFetch, getApiBaseUrl } from "@/api/client";

/** Root key for the review queue and the sidebar's pending count, so a decision refreshes both. */
export const CLIENT_REQUESTS_QUERY_KEY = ["client-requests"] as const;

export type ClientChangeAction = "ADD" | "UPDATE" | "ARCHIVE" | "RESTORE" | "CONFIRM";
export type ClientChangeStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface ClientChangeFields {
  propertyAddress?: string | null;
  propertyName?: string | null;
  accountNumber?: string | null;
  cadCounty?: string | null;
  cadCity?: string | null;
  propertyType?: string | null;
}

export interface ClientChangeRequest {
  id: number;
  propertyId: number | null;
  action: ClientChangeAction;
  payload: ClientChangeFields | null;
  before: ClientChangeFields | null;
  status: ClientChangeStatus;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
  property: (ClientChangeFields & { id: number; isArchived: boolean }) | null;
  decidedBy: { id: number; name: string } | null;
}

export interface ClientSubmissionCounts {
  original: number;
  added: number;
  archived: number;
  restored: number;
  edited: number;
  confirmed: number;
  final: number;
  pending: number;
  rejected: number;
}

export interface ClientSubmission {
  id: number;
  clientId: number;
  taxYear: number;
  status: "SUBMITTED";
  submittedAt: string;
  /** The client's optional message to staff, written when they submitted. */
  clientNote: string | null;
  client: { id: number; clientName: string | null; clientNumber: string | null; email: string | null };
  requests: ClientChangeRequest[];
  counts: ClientSubmissionCounts;
  /** Unpaid balance on the client's earlier-year invoices, or null. Approving waits until it is paid. */
  dues: ClientSubmissionDues | null;
}

export interface ClientSubmissionDues {
  totalDue: number;
  years: number[];
}

/** Season overview for the Client requests page. */
export interface ClientPortalActivity {
  taxYear: number;
  activeClients: number;
  /** Clients emailed a sign-in link from the dashboard or the login page. */
  invited: number;
  loggedIn: number;
  /** Saved at least one answer on this year's list. */
  startedList: number;
  submitted: number;
  pendingLists: number;
  pendingRequests: number;
  approvedRequests: number;
  withDues: number;
  withDuesSubmitted: number;
}

export type AuditTable = "client" | "property" | "invoice";
export type AuditActorType = "STAFF" | "CLIENT" | "SYSTEM";
export type AuditOperation = "INSERT" | "UPDATE" | "DELETE";

export interface AuditEntry {
  id: string;
  table: AuditTable;
  recordId: number;
  recordLabel: string | null;
  clientId: number | null;
  clientName: string | null;
  operation: AuditOperation;
  changedFields: string[];
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  actorType: AuditActorType;
  actorUserId: number | null;
  actorClientId: number | null;
  actorName: string;
  source: string | null;
  createdAt: string;
}

export interface AuditLogPage {
  page: number;
  pageSize: number;
  total: number;
  entries: AuditEntry[];
}

export interface AuditLogParams {
  table?: AuditTable;
  recordId?: number;
  clientId?: number;
  actorType?: AuditActorType;
  operation?: AuditOperation;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

/** A field an edit would overwrite although it changed after the client asked. */
export interface ClientChangeConflict {
  field: keyof ClientChangeFields;
  before: string | null;
  current: string | null;
  proposed: string | null;
}

/** An API error with the status and any structured details the server sent. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details: {
      code?: string;
      conflicts?: ClientChangeConflict[];
      totalDue?: number;
      years?: number[];
    } | null
  ) {
    super(message);
  }
}

/** Code on a 409 when the property changed after the client's edit; approve again with `force` to overwrite. */
export const PROPERTY_CHANGED = "PROPERTY_CHANGED";

/** Code on a 409 when the client owes money from an earlier year; approve again with `overrideDues`. */
export const OUTSTANDING_DUES = "OUTSTANDING_DUES";

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      typeof body?.message === "string" ? body.message : fallback,
      res.status,
      body?.details ?? null
    );
  }
  return body as T;
}

function post(path: string, body?: unknown) {
  return authFetch(`${getApiBaseUrl()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
}

export async function listClientSubmissions(
  status: "open" | "all" = "open"
): Promise<{ submissions: ClientSubmission[]; pendingCount: number }> {
  const res = await authFetch(`${getApiBaseUrl()}/api/client-submissions?status=${status}`);
  return readJson(res, "Failed to load client requests");
}

export async function getPendingClientChangeCount(): Promise<number> {
  const res = await authFetch(`${getApiBaseUrl()}/api/client-submissions/pending-count`);
  const data = await readJson<{ pendingCount?: number }>(res, "Failed to load the pending count");
  return data.pendingCount ?? 0;
}

export async function approveClientChange(
  id: number,
  { force = false, overrideDues = false }: { force?: boolean; overrideDues?: boolean } = {}
) {
  return readJson(
    await post(`/action/client-changes/${id}/approve`, {
      ...(force ? { force: true } : {}),
      ...(overrideDues ? { overrideDues: true } : {}),
    }),
    "Failed to approve the change"
  );
}

export async function getClientPortalActivity(): Promise<ClientPortalActivity> {
  const res = await authFetch(`${getApiBaseUrl()}/api/client-submissions/activity`);
  return readJson(res, "Failed to load portal activity");
}

export async function rejectClientChange(id: number, note?: string) {
  return readJson(
    await post(`/action/client-changes/${id}/reject`, { note: note?.trim() || undefined }),
    "Failed to reject the change"
  );
}

export interface ApproveAllResult {
  approved: number;
  /** Changes left pending because they could not be applied as-is (property changed or gone). */
  skipped: { requestId: number; message: string; code: string | null }[];
}

export async function approveAllClientChanges(
  submissionId: number,
  { overrideDues = false }: { overrideDues?: boolean } = {}
): Promise<ApproveAllResult> {
  return readJson(
    await post(`/action/client-submissions/${submissionId}/approve-all`, overrideDues ? { overrideDues: true } : {}),
    "Failed to approve the list"
  );
}

/** The server message says why a send was refused (no email, shared email, rate limit). */
export async function sendPortalLink(clientId: number | string): Promise<string> {
  const data = await readJson<{ message?: string }>(
    await post("/action/client-portal/invite", { clientId: Number(clientId) }),
    "Failed to send the portal link"
  );
  return data.message ?? "Sign-in link sent.";
}

export async function listAuditLog(params: AuditLogParams = {}): Promise<AuditLogPage> {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && String(value) !== "") usp.set(key, String(value));
  }
  const res = await authFetch(`${getApiBaseUrl()}/api/audit-log?${usp.toString()}`);
  return readJson(res, "Failed to load history");
}
