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
export const opsDelete = (path: string) => send<void>("DELETE", path);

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

export interface BackfillResult {
  organizations: number;
  job_ops: number;
  sourced: number;
  submitted: number;
}

// ── Candidates and the submitted step ───────────────────────────────────────

export interface PositionCandidate {
  ref: string;
  code: string | null;
  name: string;
  stage: string | null;
  status: string | null;
  added_at: string | null;
  submitted: { at: string; by: string | null } | null;
}

export interface PositionCandidates {
  can_mark_submitted: boolean;
  candidates: PositionCandidate[];
}

export interface SubmittedResult {
  ref: string;
  recorded: boolean;
  submitted: { at: string; by: string | null } | null;
  submitted_this_week: number;
}

// ── Week plan ───────────────────────────────────────────────────────────────

export const ACTIVITIES = ["sourcing", "screening", "submission", "follow_up"] as const;
export type Activity = (typeof ACTIVITIES)[number];
export const ACTIVITY_LABELS: Record<Activity, string> = {
  sourcing: "Sourcing",
  screening: "Screening",
  submission: "Submission",
  follow_up: "Follow-up",
};

export interface PlanBlock {
  id: number;
  assignment_id: number;
  user_id: number;
  job_ref: string;
  title: string;
  client: string | null;
  role: "owner" | "support";
  work_date: string;
  minutes: number;
  activity: Activity;
  note: string | null;
  can_edit: boolean;
}

export interface PlanAssignment {
  assignment_id: number;
  job_ref: string;
  title: string;
  client: string | null;
  role: "owner" | "support";
  can_edit: boolean;
}

export interface PlanDay {
  date: string;
  available_minutes: number;
  planned_minutes: number;
  on_leave: boolean;
}

export interface PlanPerson {
  user_id: number;
  name: string;
  weekly_minutes: number;
  available_minutes: number;
  planned_minutes: number;
  over_capacity: boolean;
  is_allocatable: boolean;
  leave_days: string[];
  days: PlanDay[];
  assignments: PlanAssignment[];
}

export interface WeekPlan {
  week: { start: string; end: string };
  today: string;
  days: string[];
  activities: Activity[];
  people: PlanPerson[];
  blocks: PlanBlock[];
  me: Me;
}

// ── Output ──────────────────────────────────────────────────────────────────

export const WORK_KINDS = ["sourced", "screened", "submitted", "client_interview", "offered", "joined", "rejected"] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
export const KIND_LABELS: Record<WorkKind, string> = {
  sourced: "Sourced",
  screened: "Screened",
  submitted: "Submitted",
  client_interview: "Client interviews",
  offered: "Offers",
  joined: "Joined",
  rejected: "Rejected",
};

export interface OutputRow {
  key: string;
  label: string;
  line: "person" | "agent" | "none" | "client" | "job";
  user_id?: number;
  client_id?: number | null;
  job_ref?: string;
  stage?: Stage | null;
  counts: Record<WorkKind, number>;
  target: number | null;
  submission_to_interview: number | null;
  interview_to_offer: number | null;
  positions: number;
  planned_minutes: number;
  capacity_minutes: number | null;
}

export interface Measure {
  key: string;
  label: string;
  definition: string;
  value: number | null;
  unit: "count" | "ratio" | "hours";
  count?: number;
  target?: number;
  numerator?: number;
  denominator?: number;
  overdue?: number;
}

export interface AttentionItem {
  ref: string;
  title: string;
  client: { id: number; name: string } | null;
  owner: Person | null;
  stage: Stage;
  due_at: string | null;
  submitted_this_week: number;
  target: number | null;
  reasons: ("no_owner" | "overdue" | "due_soon" | "below_target")[];
}

export interface Output {
  range: { from: string; to: string; time_zone: string; from_utc: string; to_utc: string };
  group: "user" | "client" | "job";
  scope: "all" | "me";
  kinds: WorkKind[];
  rows: OutputRow[];
  totals: Record<WorkKind, number> & { target: number; planned_minutes: number; capacity_minutes: number | null };
  people_totals: Record<WorkKind, number>;
  measures: Measure[];
  attention: AttentionItem[];
  attention_total: number;
  generated_at: string;
}

// ── Dates (local calendar days as YYYY-MM-DD) ───────────────────────────────

export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return isoDay(d);
}

export function mondayOf(day: string): string {
  const d = parseDay(day);
  return addDays(day, -((d.getDay() + 6) % 7));
}

export function dayLabel(day: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric" }): string {
  return parseDay(day).toLocaleDateString(undefined, opts);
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
