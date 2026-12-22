/**
 * Operations Control Center API client and types (/ops on the backend).
 *
 * A platform admin with no organization must name one, so every call goes
 * through opsFetch(), which appends the organization chosen in the Control
 * Center header (same pattern as lib/talent.ts).
 *
 * Board writes carry the card's `version`. A stale version answers 409 with
 * {code: "stale", card}: use conflictCard() to read the fresh card.
 */
import { api, ApiError } from "@/lib/api";

let currentOrgId: number | null = null;

export function setOpsOrg(id: number | null) {
  currentOrgId = id;
}

function withOrg(path: string): string {
  if (currentOrgId == null) return path;
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}organization_id=${currentOrgId}`;
}

function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  return api<T>(withOrg(`/ops${path}`), {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export const opsGet = <T,>(path: string) => send<T>("GET", path);
export const opsPost = <T,>(path: string, body: unknown) => send<T>("POST", path, body);
export const opsPut = <T,>(path: string, body: unknown) => send<T>("PUT", path, body);
export const opsPatch = <T,>(path: string, body: unknown) => send<T>("PATCH", path, body);

// ── Errors ──────────────────────────────────────────────────────────────────

export interface OpsErrorDetail {
  code?: string;
  message?: string;
  card?: Card;
  person?: { user_id: number; name: string; planned_minutes: number; available_minutes: number };
}

export function errorDetail(e: unknown): OpsErrorDetail {
  if (e instanceof ApiError) {
    const d = (e.body as { detail?: unknown } | undefined)?.detail;
    if (d && typeof d === "object" && !Array.isArray(d)) return d as OpsErrorDetail;
    return { message: e.detail };
  }
  return { message: (e as Error)?.message || "Something went wrong" };
}

export function errorCode(e: unknown): string | undefined {
  return errorDetail(e).code;
}

/** The fresh card a 409 "stale" answer carries, if any. */
export function conflictCard(e: unknown): Card | undefined {
  return e instanceof ApiError && e.status === 409 ? errorDetail(e).card : undefined;
}

export function errorMessage(e: unknown): string {
  const d = errorDetail(e);
  return d.message || "Something went wrong";
}

// ── Types ───────────────────────────────────────────────────────────────────

export const STAGES = ["new", "sourcing", "submitted", "interview", "offer", "on_hold", "closed"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  new: "New",
  sourcing: "Sourcing",
  submitted: "Submitted",
  interview: "Interview",
  offer: "Offer",
  on_hold: "On hold",
  closed: "Closed",
};

export const PRIORITY_LABELS: Record<number, string> = { 1: "High", 2: "Normal", 3: "Low" };

export interface Person {
  assignment_id: number;
  user_id: number;
  name: string;
  target: number | null;
}

export interface Card {
  ref: string;
  id: number;
  title: string;
  location: string;
  openings: number;
  job_status: string;
  client: { id: number; name: string } | null;
  priority: number;
  stage: Stage;
  rank: string;
  version: number;
  received_at: string | null;
  first_profiles_due_at: string | null;
  target_close_date: string | null;
  due_state: "overdue" | "soon" | "later" | null;
  owner: Person | null;
  support: Person[];
  submitted_this_week: number;
  target: number | null;
  can_edit: boolean;
  updated_at: string | null;
  /** Admins only: absent for everyone else. */
  expected_fee?: number | null;
}

export interface Lane {
  user_id: number;
  name: string;
  role: string;
  weekly_minutes: number;
  available_minutes: number;
  planned_minutes: number;
  free_minutes: number;
  positions: number;
  over_capacity: boolean;
  on_leave_today: boolean;
  leave_days: string[];
}

export interface Me {
  user_id: number;
  can_allocate: boolean;
  is_admin: boolean;
}

export interface Board {
  cards: Card[];
  total: number;
  unallocated: number;
  lanes: Lane[];
  clients: { id: number; name: string; priority: number }[];
  stages: Stage[];
  me: Me;
  week: { start: string; end: string };
  generated_at: string;
}

export interface Suggestion {
  user_id: number;
  name: string;
  score: number;
  parts: { skills: number; time: number; client: number; rate: number };
  reasons: string[];
  free_minutes: number;
  available_minutes: number;
  planned_minutes: number;
  positions: number;
  over_capacity: boolean;
  on_position: "owner" | "support" | null;
}

export interface Suggestions {
  job_id: number;
  must_haves: string[];
  weights: Record<string, number>;
  suggestions: Suggestion[];
}

export interface PositionDetail {
  card: Card;
  job: {
    department: string;
    job_type: string;
    emp_type: string | null;
    experience_min: number | null;
    experience_max: number | null;
    skills: string[];
    responsibilities: string[];
    created_at: string | null;
  };
  assignments: {
    assignment_id: number;
    user_id: number;
    name: string;
    role: "owner" | "support";
    status: "active" | "released";
    target: number | null;
    assigned_at: string | null;
    assigned_by: string | null;
    released_at: string | null;
    reason: string | null;
  }[];
  history: { at: string; action: string; by: string; detail: Record<string, unknown> }[];
  matches: { counts: Record<string, number>; total: number };
}

export interface OpsClient {
  id: number;
  name: string;
  email_domains: string[];
  priority: number;
  first_profiles_sla_hours: number;
  is_active: boolean;
  open_positions: number;
}

export interface Member {
  user_id: number;
  name: string;
  role: string;
  can_allocate: boolean;
  weekly_minutes: number;
  skills: string[];
  leave: { start: string; end: string }[];
  is_allocatable: boolean;
  has_profile: boolean;
  available_minutes: number;
  planned_minutes: number;
  positions: number;
}

export interface Switches {
  flags: { ops_board: boolean; intake: boolean; intake_autocreate: boolean };
  me: Me;
}

// ── Formatting ──────────────────────────────────────────────────────────────

export function hours(minutes: number): string {
  const h = Math.round((minutes / 60) * 10) / 10;
  return `${h % 1 === 0 ? h.toFixed(0) : h.toFixed(1)} h`;
}

/** "in 5 h", "2 d overdue" … for an ISO time from the API (UTC, "Z"). */
export function dueLabel(iso: string | null, now: number = Date.now()): string | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const h = Math.round(abs / 3_600_000);
  const text = h < 1 ? "under 1 h" : h < 48 ? `${h} h` : `${Math.round(h / 24)} d`;
  return diff < 0 ? `${text} overdue` : `due in ${text}`;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

// ── Ranks (mirror of app/ops/ranking.py, for optimistic placement only) ─────

const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";

/** A rank strictly between `low` and `high` (null = no bound). The server
 *  computes the real one; this only orders the card until the reply lands. */
export function rankBetween(low: string | null, high: string | null): string {
  const lo = low ?? "";
  let hi = high;
  if (hi !== null && !(lo < hi)) hi = null;
  const out: string[] = [];
  for (let i = 0; ; i++) {
    const a = i < lo.length ? DIGITS.indexOf(lo[i]) : 0;
    const b = hi !== null && i < hi.length ? DIGITS.indexOf(hi[i]) : DIGITS.length;
    if (a === b) {
      out.push(DIGITS[a]);
      continue;
    }
    const mid = Math.floor((a + b) / 2);
    if (mid > a) {
      out.push(DIGITS[mid]);
      return out.join("");
    }
    out.push(DIGITS[a]);
    hi = null; // everything after this digit is already below `high`
  }
}
