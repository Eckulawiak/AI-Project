// FRONTEND/src/services/apiClient.ts
import { loadSession, clearSession } from "../Session";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:3000";

/**
 * A centralized wrapper for the standard fetch API.
 * Automatically attaches authorization headers and handles 401 unauthenticated errors.
 */
export async function apiClient<T>(
  endpoint: string,
  options?: RequestInit,
): Promise<T> {
  const session = loadSession();

  const headers = new Headers({
    "Content-Type": "application/json",
    ...(options?.headers ?? {}),
  });

  // If a session exists, attach the JWT token
  if (session?.token) {
    headers.set("Authorization", `Bearer ${session.token}`);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  // Global handler for expired or invalid sessions
  if (response.status === 401) {
    await clearSession();
    window.location.href = "/";
    throw new Error("Session expired. Please log in again.");
  }

  // Handle standard HTTP errors
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(
      errorData?.error || `Request failed with status: ${response.status}`,
    );
  }

  // Handle empty responses gracefully (e.g., 204 No Content)
  const text = await response.text();
  if (!text) {
    return {} as T;
  }

  return JSON.parse(text) as T;
}

/**
 * Download a file from the API (for example an exported resume) and save it
 * in the browser. Errors come back as the server's message, like apiClient.
 */
export async function apiDownload(endpoint: string, fallbackName: string): Promise<void> {
  const session = loadSession();
  const headers = new Headers();
  if (session?.token) headers.set("Authorization", `Bearer ${session.token}`);

  const response = await fetch(`${API_BASE}${endpoint}`, { headers });
  if (response.status === 401) {
    await clearSession();
    window.location.href = "/";
    throw new Error("Session expired. Please log in again.");
  }
  if (!response.ok) {
    const errorData = await response.json().catch(() => null);
    throw new Error(errorData?.error || `Download failed with status: ${response.status}`);
  }

  const disposition = response.headers.get("Content-Disposition") ?? "";
  const fileName = /filename="([^"]+)"/.exec(disposition)?.[1] || fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Send a request that should still go out while the page is closing (for
 * example a last autosave). Uses fetch's keepalive, which browsers limit
 * to about 64 KB, so larger bodies are skipped. Nobody waits for the
 * answer; failures are ignored.
 */
export function apiSendOnExit(endpoint: string, method: string, body: unknown): void {
  const json = JSON.stringify(body);
  if (json.length > 60_000) return;
  const session = loadSession();
  if (!session?.token) return;
  try {
    void fetch(`${API_BASE}${endpoint}`, {
      method,
      keepalive: true,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` },
      body: json,
    }).catch(() => {});
  } catch {
    // the page is going away; the on-device copy covers this
  }
}
