/** Email intake types (/ops/intake on the backend). Calls go through lib/ops. */

export interface Mailbox {
  id: number;
  address: string;
  status: "active" | "reconnect" | "disconnected";
  last_error: string | null;
  connected_at: string | null;
  last_synced_at: string | null;
  syncing: boolean;
}

export interface IntakeOverview {
  on: boolean;
  mailboxes: Mailbox[];
  setup_problem: string | null;
  ai_problem: string | null;
  worker_problem: string | null;
}

export interface ExtractedPosition {
  title: string;
  department: string;
  location: string;
  job_type: string;
  openings: number | null;
  experience_min: number | null;
  experience_max: number | null;
  skills: string[];
  nice_to_have: string[];
  responsibilities: string[];
  budget: string;
  deadline: string;
  notes: string;
}

export type RequirementStatus = "review" | "approved" | "rejected";

export interface Requirement {
  id: number;
  status: RequirementStatus;
  client_id: number | null;
  client_name: string | null;
  client_source: "sender" | "forwarded" | null;
  extracted: ExtractedPosition;
  missing: string[];
  job_ref: string | null;
  decided_by: string | null;
  decided_at: string | null;
  reject_reason: string | null;
  from_address: string | null;
  from_name: string | null;
  original_from: string | null;
  subject: string | null;
  received_at: string | null;
  sender_verified: boolean | null;
}

export interface IntakeMail {
  id: number;
  from_address: string | null;
  from_name: string | null;
  original_from: string | null;
  sender_verified: boolean | null;
  subject: string | null;
  received_at: string | null;
  body_text: string | null;
  attachments: { name: string; note: string | null }[];
}

export interface RequirementDetail extends Requirement {
  message: IntakeMail;
  replies: IntakeMail[];
  duplicates: { ref: string; title: string }[];
}

export interface RequirementList {
  items: Requirement[];
  total: number;
  counts: Record<RequirementStatus, number>;
  page: number;
  page_size: number;
  attention: (IntakeMail & { kind: "reply" | "failed" })[];
}

export const MISSING_LABELS: Record<string, string> = {
  title: "job title",
  location: "location",
  job_type: "job type",
  openings: "number of openings",
  skills: "skills",
  responsibilities: "responsibilities",
  experience: "experience",
};

export function when(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
