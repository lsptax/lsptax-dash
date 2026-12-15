/**
 * Client portal API. Kept apart from the staff client in client.ts:
 * the client JWT lives under its own key and is never written to the staff `token` key.
 */
import { getApiBaseUrl } from "./client";

export const CLIENT_TOKEN_KEY = "clientToken";
export const CLIENT_LOGIN_PATH = "/client/login";

/** Root of every client portal query key. Removed on sign-in and sign-out so one client never sees another's cache. */
export const CLIENT_PORTAL_QUERY_KEY = ["client-portal"] as const;

/**
 * Client portal pages show their own error states, and a 401 already sends the client to sign in,
 * so the global "Couldn’t load data" toast is turned off for these queries.
 */
export const CLIENT_PORTAL_QUERY_OPTIONS = {
  meta: { suppressGlobalErrorToast: true },
  retry: false,
} as const;

export type ClientPropertyType = "RESIDENTIAL" | "COMMERCIAL" | "BPP" | "LAND" | null;

export interface ClientProperty {
  id: number;
  propertyAddress: string | null;
  propertyName: string | null;
  accountNumber: string | null;
  cadCounty: string | null;
  cadCity: string | null;
  propertyType: ClientPropertyType;
}

/** The client-editable fields of a property. */
export type ClientPropertyFields = Omit<ClientProperty, "id">;

export type ClientChangeAction = "ADD" | "UPDATE" | "ARCHIVE" | "RESTORE" | "CONFIRM";
export type ClientChangeStatus = "PENDING" | "APPROVED" | "REJECTED";

/** A change the client asked for. `editable` is true while it is on the open, unsubmitted list. */
export interface ClientChangeRequest {
  requestId: number;
  action: ClientChangeAction;
  status: ClientChangeStatus;
  editable: boolean;
  fields: Partial<ClientPropertyFields>;
}

export interface ClientPendingChanges {
  pendingAdd: ClientChangeRequest | null;
  pendingEdit: ClientChangeRequest | null;
  pendingArchive: ClientChangeRequest | null;
  pendingRestore: ClientChangeRequest | null;
  confirmation: ClientChangeRequest | null;
}

/** A row on the intended list. `id` is null for a new property that has not been approved yet. */
export interface ClientPropertyListItem extends Omit<ClientProperty, "id">, ClientPendingChanges {
  id: number | null;
  listStatus: "EXISTING" | "NEW";
  isArchived: boolean;
}

export interface ClientDraftSummary {
  originalActiveCount: number;
  added: number;
  edited: number;
  archived: number;
  restored: number;
  confirmed: number;
  totalChanges: number;
}

/** An earlier year's sent invoice that still has a balance. */
export interface ClientDueInvoice {
  invoiceId: number;
  /** As printed on the invoice: "<account number> / <year>". */
  invoiceNumber: string;
  year: number;
  propertyAddress: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  balance: number;
}

export interface ClientDues {
  totalDue: number;
  years: number[];
  invoices: ClientDueInvoice[];
  /** True while the client owes money and the owner has not allowed submitting anyway. */
  blocksSubmit: boolean;
}

export interface ClientPropertyList {
  taxYear: number;
  /** Active properties, plus pending adds and restores, minus pending removals. */
  activeCount: number;
  properties: ClientPropertyListItem[];
  archived: ClientPropertyListItem[];
  /** False after a submit, until the client chooses Update my list. */
  editable: boolean;
  /** Owner setting. False hides Edit details on existing properties; add and remove still work. */
  canEditDetails: boolean;
  /** Longest note the server accepts with a submitted list. */
  clientNoteMaxLength: number;
  lastSubmittedAt: string | null;
  awaitingReviewCount: number;
  draft: ClientDraftSummary;
  /** Unpaid balance from earlier tax years. */
  dues: ClientDues;
}

export interface ClientPropertyDetail extends ClientProperty, ClientPendingChanges {
  editable: boolean;
  canEditDetails: boolean;
  taxYear: number;
}

export interface ClientSubmissionChange extends ClientChangeRequest {
  propertyId: number | null;
  propertyAddress: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export interface ClientSubmission {
  submissionId: number;
  submittedAt: string;
  /** What the client wrote to our team when they sent this list. */
  clientNote: string | null;
  changes: ClientSubmissionChange[];
}

export interface ClientSubmitResult {
  submissionId: number;
  submittedAt: string;
  changes: number;
  message: string;
}

export interface ClientProfile {
  clientName: string | null;
  email: string | null;
}

export const getClientToken = () => localStorage.getItem(CLIENT_TOKEN_KEY);

export const clearClientSession = () => localStorage.removeItem(CLIENT_TOKEN_KEY);

async function clientFetch(path: string, init?: RequestInit): Promise<Response> {
  const token = getClientToken();
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  if (response.status === 401) {
    clearClientSession();
    if (window.location.pathname !== CLIENT_LOGIN_PATH) {
      window.location.assign(CLIENT_LOGIN_PATH);
    }
  }
  return response;
}

const TOO_MANY_ATTEMPTS = "Too many attempts. Please wait a few minutes and try again.";

export async function requestClientLoginCode(email: string): Promise<string> {
  const response = await fetch(`${getApiBaseUrl()}/client-auth/request`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (response.status === 429) throw new Error(TOO_MANY_ATTEMPTS);
  if (!response.ok) throw new Error("We couldn’t send a sign-in code. Please try again.");
  const json = await response.json();
  return json.message as string;
}

export async function verifyClientLogin(
  credentials: { email: string; code: string } | { token: string }
): Promise<ClientProfile> {
  const response = await fetch(`${getApiBaseUrl()}/client-auth/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  if (!response.ok) {
    throw new Error(
      response.status === 401
        ? "That code or link is invalid or has expired."
        : response.status === 429
          ? TOO_MANY_ATTEMPTS
          : "Something went wrong. Please try again."
    );
  }
  const json = await response.json();
  localStorage.setItem(CLIENT_TOKEN_KEY, json.token);
  return json.client as ClientProfile;
}

export async function logoutClient(): Promise<void> {
  try {
    if (getClientToken()) await clientFetch("/client-auth/logout", { method: "POST" });
  } finally {
    clearClientSession();
  }
}

export async function getClientMe(): Promise<ClientProfile> {
  const response = await clientFetch("/client/me");
  if (!response.ok) throw new Error("Failed to load your account");
  return response.json();
}

export async function getClientProperties(): Promise<ClientPropertyList> {
  const response = await clientFetch("/client/properties");
  if (!response.ok) throw new Error("Failed to load your properties");
  return response.json();
}

/** Returns null when the property is not found (or belongs to someone else — the API does not say which). */
export async function getClientProperty(id: string): Promise<ClientPropertyDetail | null> {
  const response = await clientFetch(`/client/properties/${encodeURIComponent(id)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Failed to load this property");
  return response.json();
}

/** Send a list change and return the JSON, or throw with the server's message. */
async function clientWrite<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await clientFetch(path, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof json?.message === "string" && response.status !== 500
        ? json.message
        : "Something went wrong. Please try again."
    );
  }
  return json as T;
}

export const addClientProperty = (fields: ClientPropertyFields) =>
  clientWrite<ClientChangeRequest>("/client/properties", "POST", fields);

/** Resolves to `{ withdrawn: true }` when the edit puts every field back to its current value. */
export const editClientProperty = (id: number, fields: Partial<ClientPropertyFields>) =>
  clientWrite<ClientChangeRequest | { withdrawn: true }>(`/client/properties/${id}`, "PATCH", fields);

export const archiveClientProperty = (id: number) =>
  clientWrite<ClientChangeRequest>(`/client/properties/${id}/archive`, "POST");

export const restoreClientProperty = (id: number) =>
  clientWrite<ClientChangeRequest>(`/client/properties/${id}/restore`, "POST");

export const confirmClientProperty = (id: number) =>
  clientWrite<ClientChangeRequest>(`/client/properties/${id}/confirm`, "POST");

/** Confirm every property not already confirmed or marked for removal. */
export const confirmAllClientProperties = () =>
  clientWrite<{ confirmed: number }>("/client/properties/confirm-all", "POST");

/** Change a new property's details while the list is still open. */
export const editClientRequest = (requestId: number, fields: ClientPropertyFields) =>
  clientWrite<ClientChangeRequest>(`/client/requests/${requestId}`, "PATCH", fields);

/** Undo a change that has not been submitted. */
export const cancelClientRequest = (requestId: number) =>
  clientWrite<{ cancelled: true }>(`/client/requests/${requestId}`, "DELETE");

export const startClientDraft = () => clientWrite<{ draftId: number }>("/client/submission/draft", "POST");

/** Send the open list for review, with an optional note to our team. */
export const submitClientList = (note?: string) =>
  clientWrite<ClientSubmitResult>("/client/submission/submit", "POST", { note: note?.trim() || null });

export async function getClientSubmissions(): Promise<ClientSubmission[]> {
  const response = await clientFetch("/client/submissions");
  if (!response.ok) throw new Error("Failed to load your submitted lists");
  return response.json();
}
