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
  accountNumber: string | null;
  cadCounty: string | null;
  cadCity: string | null;
  propertyType: ClientPropertyType;
}

export interface ClientPropertyListItem extends ClientProperty {
  listStatus: "EXISTING";
}

export interface ClientPropertyList {
  taxYear: number;
  activeCount: number;
  properties: ClientPropertyListItem[];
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
export async function getClientProperty(id: string): Promise<ClientProperty | null> {
  const response = await clientFetch(`/client/properties/${encodeURIComponent(id)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Failed to load this property");
  return response.json();
}
