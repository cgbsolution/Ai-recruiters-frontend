"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, History, Save, Sparkles, UserMinus, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  type Board,
  type Card,
  type PositionDetail,
  type Suggestions,
  PRIORITY_LABELS,
  STAGE_LABELS,
  conflictCard,
  dueLabel,
  errorMessage,
  formatDateTime,
  hours,
  opsGet,
  opsPatch,
  opsPost,
} from "@/lib/ops";
import { CandidatesSection, DailyHoursSection } from "./PositionWork";

/** ISO (UTC) → value for <input type="datetime-local"> in the viewer's zone. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function describe(h: PositionDetail["history"][number], names: Map<number, string>): string {
  const d = h.detail as Record<string, unknown>;
  const who = (id: unknown) => (typeof id === "number" ? names.get(id) ?? "someone" : "someone");
  switch (h.action) {
    case "job.opened":
      return `Opened (${String(d.source ?? "manual")})`;
    case "ops.job.moved":
      return `Moved from ${STAGE_LABELS[d.from as keyof typeof STAGE_LABELS] ?? d.from} to ${STAGE_LABELS[d.to as keyof typeof STAGE_LABELS] ?? d.to}`;
    case "ops.job.assigned":
      return `${who(d.user_id)} added as ${String(d.role ?? "owner")}${d.over_capacity ? " (over capacity)" : ""}`;
    case "ops.job.released":
      return `${who(d.user_id)} released: ${String(d.reason ?? "")}`;
    case "ops.job.updated":
      return `Changed ${(Array.isArray(d.changed) ? d.changed : []).join(", ").replaceAll("_", " ")}`;
    case "ops.plan.updated":
      return `Plan for ${who(d.user_id)}, week of ${String(d.week ?? "")}: ${hours(Number(d.minutes_before) || 0)} → ${hours(Number(d.minutes_after) || 0)}`;
    case "ops.plan.moved": {
      const to = (d.to ?? {}) as Record<string, unknown>;
      return `${hours(Number(d.minutes) || 0)} of planned time moved to ${who(to.user_id)}, ${String(to.work_date ?? "")}`;
    }
    default:
      return h.action;
  }
}

export default function PositionDrawer({
  jobRef,
  board,
  onClose,
  onCard,
  onAssign,
  onRelease,
}: {
  jobRef: string | null;
  board: Board;
  onClose: () => void;
  /** Push a fresh card to the board. */
  onCard: (card: Card) => void;
  /** Owner changes go through the board, which offers Undo and the capacity check. */
  onAssign: (card: Card, userId: number) => void;
  onRelease: (card: Card) => void;
}) {
  const [detail, setDetail] = useState<PositionDetail | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ client: "none", priority: "2", due: "", close: "", fee: "", target: "" });
  const [supportPick, setSupportPick] = useState("");
  const canAllocate = board.me.can_allocate;
  const isAdmin = board.me.is_admin;

  const reload = useCallback(async (): Promise<PositionDetail | undefined> => {
    if (!jobRef) return;
    try {
      const d = await opsGet<PositionDetail>(`/jobs/${jobRef}`);
      setDetail(d);
      setError(null);
      const c = d.card;
      setForm({
        client: c.client ? String(c.client.id) : "none",
        priority: String(c.priority),
        due: toLocalInput(c.first_profiles_due_at),
        close: c.target_close_date ?? "",
        fee: c.expected_fee != null ? String(c.expected_fee) : "",
        target: c.target != null ? String(c.target) : "",
      });
      return d;
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [jobRef]);

  useEffect(() => {
    setDetail(null);
    setSuggestions(null);
    if (!jobRef) return;
    void reload();
    if (canAllocate) {
      opsGet<Suggestions>(`/jobs/${jobRef}/suggestions`)
        .then(setSuggestions)
        .catch(() => setSuggestions(null));
    }
  }, [jobRef, canAllocate, reload]);

  // The board changes this card (drag, Undo): follow it.
  const boardCard = jobRef ? board.cards.find((c) => c.ref === jobRef) : undefined;
  useEffect(() => {
    // Only ever forward: a board copy that is behind must not trigger reloads.
    if (boardCard && detail && boardCard.version > detail.card.version) void reload();
  }, [boardCard, detail, reload]);

  const card = detail?.card;
  const names = new Map<number, string>();
  board.lanes.forEach((l) => names.set(l.user_id, l.name));
  detail?.assignments.forEach((a) => names.set(a.user_id, a.name));

  async function save() {
    if (!card) return;
    setSaving(true);
    const body: Record<string, unknown> = {
      version: card.version,
      client_id: form.client === "none" ? null : Number(form.client),
      priority: Number(form.priority),
      first_profiles_due_at: form.due ? new Date(form.due).toISOString() : null,
      target_close_date: form.close || null,
    };
    if (isAdmin) body.expected_fee = form.fee === "" ? null : Number(form.fee);
    try {
      const fresh = await opsPatch<Card>(`/jobs/${card.ref}`, body);
      onCard(fresh);
      toast.success("Saved");
      await reload();
    } catch (e) {
      const fresh = conflictCard(e);
      if (fresh) onCard(fresh);
      toast.error(errorMessage(e));
      await reload();
    } finally {
      setSaving(false);
    }
  }

  async function assignDirect(userId: number, role: "owner" | "support", target?: number | null) {
    if (!card) return;
    try {
      const fresh = await opsPost<Card>(`/jobs/${card.ref}/assign`, {
        user_id: userId,
        role,
        version: card.version,
        ...(target !== undefined ? { target } : {}),
      });
      onCard(fresh);
      await reload();
    } catch (e) {
      const fresh = conflictCard(e);
      if (fresh) onCard(fresh);
      toast.error(errorMessage(e));
      await reload();
    }
  }

  async function releaseSupport(userId: number) {
    if (!card) return;
    try {
      const fresh = await opsPost<Card>(`/jobs/${card.ref}/release`, {
        reason: "Removed from support",
        version: card.version,
        user_id: userId,
      });
      onCard(fresh);
      await reload();
    } catch (e) {
      const fresh = conflictCard(e);
      if (fresh) onCard(fresh);
      toast.error(errorMessage(e));
      await reload();
    }
  }

  const matchesTotal = detail?.matches.total ?? 0;

  return (
    <Sheet open={!!jobRef} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <SheetHeader className="border-b p-5 pr-12">
          <SheetTitle className="text-lg leading-snug">{card?.title ?? "Position"}</SheetTitle>
          <SheetDescription>
            {card ? [card.client?.name ?? "No client", card.location].filter(Boolean).join(" · ") : "Loading…"}
          </SheetDescription>
          {card && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Badge variant="secondary">{STAGE_LABELS[card.stage]}</Badge>
              <Badge variant="outline">{PRIORITY_LABELS[card.priority]} priority</Badge>
              <Badge variant="outline">Job {card.job_status}</Badge>
              {card.due_state && <Badge variant="outline">{dueLabel(card.first_profiles_due_at)}</Badge>}
            </div>
          )}
        </SheetHeader>

        {error && <p className="p-5 text-sm text-destructive">{error}</p>}
        {!detail && !error && (
          <div className="space-y-3 p-5">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        )}

        {detail && card && (
          <div className="space-y-6 p-5">
            {/* People */}
            <section className="space-y-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Users className="size-4 text-muted-foreground" /> People
              </h3>
              <div className="rounded-lg border p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Owner</p>
                    <p className="font-medium">{card.owner?.name ?? "Unallocated"}</p>
                  </div>
                  {canAllocate && card.owner && (
                    <Button variant="outline" size="default" className="h-8" onClick={() => onRelease(card)}>
                      <UserMinus /> Release
                    </Button>
                  )}
                </div>
                {canAllocate && card.owner && (
                  <div className="mt-3 flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                      <Label htmlFor="weekly-target" className="text-xs">
                        Weekly submission target
                      </Label>
                      <Input
                        id="weekly-target"
                        type="number"
                        min={0}
                        max={200}
                        value={form.target}
                        onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))}
                        className="h-8"
                      />
                    </div>
                    <Button
                      variant="outline"
                      size="default"
                      className="h-8"
                      onClick={() =>
                        card.owner && assignDirect(card.owner.user_id, "owner", form.target === "" ? null : Number(form.target))
                      }
                    >
                      Set target
                    </Button>
                  </div>
                )}
                <Separator className="my-3" />
                <p className="text-xs text-muted-foreground">Support</p>
                {card.support.length === 0 && <p className="text-muted-foreground">No one</p>}
                <ul className="space-y-1">
                  {card.support.map((s) => (
                    <li key={s.user_id} className="flex items-center justify-between">
                      <span>{s.name}</span>
                      {canAllocate && (
                        <Button variant="ghost" size="default" className="h-7 px-2 text-xs" onClick={() => releaseSupport(s.user_id)}>
                          Remove
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
                {canAllocate && (
                  <div className="mt-2 flex gap-2">
                    <Select value={supportPick} onValueChange={setSupportPick}>
                      <SelectTrigger size="sm" className="h-8 flex-1" aria-label="Add support">
                        <SelectValue placeholder="Add someone to support" />
                      </SelectTrigger>
                      <SelectContent>
                        {board.lanes
                          .filter((l) => l.user_id !== card.owner?.user_id && !card.support.some((s) => s.user_id === l.user_id))
                          .map((l) => (
                            <SelectItem key={l.user_id} value={String(l.user_id)}>
                              {l.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="outline"
                      size="default"
                      className="h-8"
                      disabled={!supportPick}
                      onClick={() => {
                        void assignDirect(Number(supportPick), "support");
                        setSupportPick("");
                      }}
                    >
                      <UserPlus /> Add
                    </Button>
                  </div>
                )}
              </div>
            </section>

            <DailyHoursSection jobRef={card.ref} />

            {/* Suggested owners */}
            {canAllocate && (
              <section className="space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Sparkles className="size-4 text-muted-foreground" /> Suggested owners
                </h3>
                <p className="text-xs text-muted-foreground">
                  Scored from work data only: skills 45, free time 30, this client 15, interview rate 10. It suggests; you decide.
                </p>
                {!suggestions && <Skeleton className="h-24 w-full" />}
                {suggestions?.suggestions.slice(0, 5).map((s) => (
                  <div key={s.user_id} className="rounded-lg border p-3">
                    <div className="flex items-center gap-3">
                      <span className="w-9 text-lg font-semibold tabular-nums">{s.score}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{s.name}</p>
                        <Progress value={s.score} className="mt-1 h-1.5" aria-label={`Score ${s.score} of 100`} />
                      </div>
                      {s.on_position === "owner" ? (
                        <Badge variant="secondary">Owner</Badge>
                      ) : (
                        <Button variant="outline" size="default" className="h-8" onClick={() => onAssign(card, s.user_id)}>
                          Assign
                        </Button>
                      )}
                    </div>
                    <ul className="mt-2 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                      {s.reasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {hours(s.free_minutes)} free this week · {s.positions} position{s.positions === 1 ? "" : "s"}
                    </p>
                  </div>
                ))}
              </section>
            )}

            {/* Desk details */}
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">Desk details</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Client</Label>
                  <Select value={form.client} onValueChange={(v) => setForm((f) => ({ ...f, client: v }))} disabled={!canAllocate}>
                    <SelectTrigger size="sm" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No client</SelectItem>
                      {board.clients.map((c) => (
                        <SelectItem key={c.id} value={String(c.id)}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Priority</Label>
                  <Select value={form.priority} onValueChange={(v) => setForm((f) => ({ ...f, priority: v }))} disabled={!canAllocate}>
                    <SelectTrigger size="sm" className="h-9 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">High</SelectItem>
                      <SelectItem value="2">Normal</SelectItem>
                      <SelectItem value="3">Low</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="due" className="text-xs">
                    First profiles due
                  </Label>
                  <Input
                    id="due"
                    type="datetime-local"
                    value={form.due}
                    disabled={!canAllocate}
                    onChange={(e) => setForm((f) => ({ ...f, due: e.target.value }))}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="close" className="text-xs">
                    Target close date
                  </Label>
                  <Input
                    id="close"
                    type="date"
                    value={form.close}
                    disabled={!canAllocate}
                    onChange={(e) => setForm((f) => ({ ...f, close: e.target.value }))}
                    className="h-9"
                  />
                </div>
                {isAdmin && (
                  <div className="space-y-1">
                    <Label htmlFor="fee" className="text-xs">
                      Expected fee (admins only)
                    </Label>
                    <Input
                      id="fee"
                      type="number"
                      min={0}
                      value={form.fee}
                      onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))}
                      className="h-9"
                    />
                  </div>
                )}
              </div>
              {!canAllocate && <p className="text-xs text-muted-foreground">Only admins and allocators change these.</p>}
              {canAllocate && (
                <p className="text-xs text-muted-foreground">
                  Picking a client with no due time set uses its first-profiles SLA. Received {formatDateTime(card.received_at)}.
                </p>
              )}
              {canAllocate && (
                <Button onClick={save} disabled={saving} size="default">
                  <Save /> {saving ? "Saving…" : "Save"}
                </Button>
              )}
            </section>

            {/* Job description */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Job description</h3>
              <p className="text-xs text-muted-foreground">
                {[detail.job.department, detail.job.job_type, detail.job.emp_type].filter(Boolean).join(" · ")}
                {detail.job.experience_min != null && ` · ${detail.job.experience_min}–${detail.job.experience_max ?? "?"} years`}
                {` · ${card.openings} opening${card.openings === 1 ? "" : "s"}`}
              </p>
              {detail.job.skills.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {detail.job.skills.map((s) => (
                    <Badge key={s} variant="outline">
                      {s}
                    </Badge>
                  ))}
                </div>
              )}
              {detail.job.responsibilities.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {detail.job.responsibilities.slice(0, 12).map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No responsibilities written yet.</p>
              )}
              <Button asChild variant="link" className="h-auto p-0">
                <Link href={`/job-openings/${card.ref}/candidates`}>
                  Open the job and its candidates <ExternalLink />
                </Link>
              </Button>
            </section>

            <CandidatesSection
              jobRef={card.ref}
              onSubmitted={() => {
                // The card's "submitted this week" count changed: show it on the board too.
                void reload().then((d) => d && onCard(d.card));
              }}
            />

            {/* Matches */}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Top matches</h3>
              <p className="text-sm text-muted-foreground">
                {matchesTotal > 0
                  ? `${matchesTotal} ranked match${matchesTotal === 1 ? "" : "es"} from the talent pool.`
                  : "No matches yet. The Talent Agent ranks the pool when the job is open and matching is on."}
              </p>
              <Button asChild variant="link" className="h-auto p-0">
                <Link href={`/talent/jobs/${card.ref}`}>
                  See matches and evidence <ExternalLink />
                </Link>
              </Button>
            </section>

            {/* History */}
            <section className="space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <History className="size-4 text-muted-foreground" /> History
              </h3>
              {detail.history.length === 0 && <p className="text-sm text-muted-foreground">Nothing yet.</p>}
              <ol className="space-y-2">
                {detail.history.map((h, i) => (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className="w-28 shrink-0 text-xs text-muted-foreground">{formatDateTime(h.at)}</span>
                    <span className="min-w-0">
                      {describe(h, names)} <span className="text-muted-foreground">· {h.by}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
