/**
 * Candidate portal: candidates sign in with a code emailed to them (no
 * password) and see their own applications. Their session is NOT the
 * recruiter session: it lives in its own storage key, is sent only to
 * /candidate-portal/*, and never touches the recruiter `auth_token` cookie
 * (so a recruiter and a candidate on one browser don't sign each other out).
 */
import { api, apiPost, apiUpload, ApiError } from "@/lib/api";

const TOKEN_KEY = "candidate_portal_session";

interface StoredSession {
  token: string;
  email: string;
  expiresAt: number;
}

export interface PortalInterview {
  label: string;
  at: string | null;
  timezone: string | null;
  join_url: string | null;
}

export interface PortalApplication {
  ref: string;
  candidate_id: string | null;
  job_title: string;
  company: string | null;
  job_location: string | null;
  applied_at: string | null;
  status: string;
  closed: boolean;
  interview: PortalInterview;
  resume_on_file: boolean;
  can_update_resume: boolean;
}

export interface PortalDashboard {
  email: string;
  name: string | null;
  phone: string | null;
  location: string | null;
  applications: PortalApplication[];
}

export function getPortalSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as StoredSession;
    if (!session.token || session.expiresAt <= Date.now()) {
      localStorage.removeItem(TOKEN_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function clearPortalSession(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage unavailable: nothing kept
  }
}

function authHeaders(): Record<string, string> {
  const session = getPortalSession();
  if (!session) throw new ApiError(401, "Please sign in.");
  return { Authorization: `Bearer ${session.token}` };
}

export async function requestCode(email: string): Promise<string> {
  const res = await apiPost<{ message: string }>("/candidate-portal/request-code", { email }, { skipAuth: true });
  return res.message;
}

export async function verifyCode(email: string, code: string): Promise<void> {
  const res = await apiPost<{ access_token: string; expires_in: number; email: string }>(
    "/candidate-portal/verify",
    { email, code },
    { skipAuth: true },
  );
  const session: StoredSession = {
    token: res.access_token,
    email: res.email,
    expiresAt: Date.now() + Math.max(60, res.expires_in - 60) * 1000,
  };
  localStorage.setItem(TOKEN_KEY, JSON.stringify(session));
}

export function loadDashboard(): Promise<PortalDashboard> {
  return api<PortalDashboard>("/candidate-portal/me", { skipAuth: true, headers: authHeaders() });
}

export function updateContact(body: { phone?: string; location?: string }): Promise<PortalDashboard> {
  return api<PortalDashboard>("/candidate-portal/me", {
    method: "PATCH",
    skipAuth: true,
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function uploadResume(ref: string, file: File): Promise<PortalApplication> {
  const form = new FormData();
  form.append("file", file);
  return apiUpload<PortalApplication>(`/candidate-portal/applications/${encodeURIComponent(ref)}/resume`, form, {
    skipAuth: true,
    headers: authHeaders(),
  });
}

/** Accepted resume files, mirrored from the backend's checks. */
export const RESUME_ACCEPT = ".pdf,.doc,.docx";
export const RESUME_MAX_MB = 10;

export function resumeFileProblem(file: File): string | null {
  const name = file.name.toLowerCase();
  if (![".pdf", ".doc", ".docx"].some((ext) => name.endsWith(ext))) {
    return "Choose a PDF, DOC or DOCX file.";
  }
  if (file.size === 0) return "That file is empty.";
  if (file.size > RESUME_MAX_MB * 1024 * 1024) return `The file is larger than ${RESUME_MAX_MB} MB.`;
  return null;
}

/** A stored (UTC) time shown in the interview's own time zone, with its name. */
export function formatInterviewTime(iso: string, timeZone?: string | null): string {
  const date = new Date(iso);
  const options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  };
  try {
    return date.toLocaleString("en-IN", { ...options, timeZone: timeZone || undefined });
  } catch {
    return date.toLocaleString("en-IN", options);
  }
}

export function formatDay(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
