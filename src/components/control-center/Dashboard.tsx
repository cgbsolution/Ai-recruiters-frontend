"use client";

/**
 * Control Center dashboard: today's numbers at a glance, each recruiter's
 * progress this week against target (open a row for their positions), and the
 * positions that need attention. Recruiters see their own progress only.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, Bot, ChevronDown, ChevronRight, Clock, RefreshCw, TrendingDown, UserX, type LucideIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  type AttentionItem,
  type Board,
  type Card as Position,
  type Output,
  type OutputRow,
  STAGE_LABELS,
  dayLabel,
  dueLabel,
  errorMessage,
  hours,
  opsGet,
} from "@/lib/ops";

const REFRESH_MS = 20_000;

type Tone = "ok" | "warn" | "bad";
const TONE_FILL: Record<Tone, string> = { ok: "", warn: "[&>div]:bg-amber-500", bad: "[&>div]:bg-red-500" };
const TONE_TEXT: Record<Tone, string> = {
  ok: "text-emerald-700 dark:text-emerald-400",
  warn: "text-amber-700 dark:text-amber-400",
  bad: "text-red-700 dark:text-red-400",
};
const targetTone = (share: number): Tone => (share >= 1 ? "ok" : share >= 0.5 ? "warn" : "bad");
const TARGET_WORD: Record<Tone, string> = { ok: "On track", warn: "Behind", bad: "Well behind" };

export default function Dashboard({
  onOpenPosition,
  onShowOutput,
}: {
  onOpenPosition: (ref: string) => void;
  onShowOutput: () => void;
}) {
  const [board, setBoard] = useState<Board | null>(null);
  const [out, setOut] = useState<Output | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const generation = useRef(0);

  const load = useCallback(async (quiet = false) => {
    const gen = ++generation.current;
    if (!quiet) setRefreshing(true);
    try {
      const [b, o] = await Promise.all([opsGet<Board>("/board"), opsGet<Output>("/output?group=user")]);
      if (gen !== generation.current) return;
      setBoard(b);
      setOut(o);
      setError(null);
    } catch (e) {
      if (gen === generation.current) setError(errorMessage(e));
    } finally {
      if (gen === generation.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const tick = () => document.visibilityState === "visible" && void load(true);
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  const view = useMemo(() => {
    if (!board || !out) return null;
    const live = board.cards.filter((c) => c.stage !== "closed");
    const unallocated = live.filter((c) => !c.owner).length;
    const overdue = live.filter((c) => c.due_state === "overdue").length;
    const dueSoon = live.filter((c) => c.due_state === "overdue" || c.due_state === "soon").length;
    const planned = out.measures.find((m) => m.key === "planned_vs_capacity");
    const positionsOf = (uid: number) =>
      live
        .filter((c) => c.owner?.user_id === uid || c.support.some((s) => s.user_id === uid))
        .map((c) => ({ card: c, role: c.owner?.user_id === uid ? "Owner" : "Support" }));
    const people = out.rows.filter((r) => r.line === "person");
    const aside = out.rows.filter((r) => r.line === "agent" || r.line === "none");
    return {
      live: live.length,
      unallocated,
      overdue,
      dueSoon,
      submitted: out.people_totals.submitted,
      target: out.totals.target,
      plannedH: planned?.value ?? 0,
      capacityH: planned?.target ?? 0,
      people,
      aside,
      positionsOf,
    };
  }, [board, out]);

  const toggle = (key: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  if (error && !view)
    return (
      <Alert variant="destructive">
        <AlertTitle>The dashboard could not load</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );

  if (!view || !out)
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    );

  const subShare = view.target ? view.submitted / view.target : 0;
  const hoursShare = view.capacityH ? view.plannedH / view.capacityH : 0;
  const weekText = `${dayLabel(out.range.from, { day: "numeric", month: "short" })} – ${dayLabel(out.range.to, { day: "numeric", month: "short" })}`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          This week, {weekText} · {out.scope === "me" ? "your own work" : "the whole desk"}
        </p>
        <Button variant="outline" size="icon" className="size-8" aria-label="Refresh" onClick={() => void load()} disabled={refreshing}>
          <RefreshCw className={cn(refreshing && "animate-spin")} />
        </Button>
      </div>

      {/* Today at a glance */}
      <section aria-label="Today" className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card sm:grid-cols-3 lg:grid-cols-5">
        <Kpi label="Open positions" value={String(view.live)} />
        <Kpi label="Unallocated" value={String(view.unallocated)} tone={view.unallocated > 0 ? "bad" : undefined} sub={view.unallocated ? "need an owner" : "every position has an owner"} />
        <Kpi label="Due within 48 hours" value={String(view.dueSoon)} tone={view.overdue > 0 ? "bad" : view.dueSoon > 0 ? "warn" : undefined} sub={view.overdue ? `${view.overdue} overdue` : "first profiles"} />
        <Kpi
          label="Submissions against target"
          value={view.target ? `${view.submitted} / ${round1(view.target)}` : String(view.submitted)}
          sub={view.target ? `${Math.round(subShare * 100)}% this week` : "no targets set"}
          meter={view.target ? { value: Math.min(100, subShare * 100), tone: targetTone(subShare) } : undefined}
        />
        <Kpi
          label="Team hours planned"
          value={view.capacityH ? `${Math.round(hoursShare * 100)}%` : "—"}
          sub={`${round1(view.plannedH)} of ${round1(view.capacityH)} h`}
          meter={view.capacityH ? { value: Math.min(100, hoursShare * 100), tone: hoursShare > 1 ? "bad" : hoursShare > 0.9 ? "warn" : "ok" } : undefined}
        />
      </section>

      {/* Progress by recruiter */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Progress by recruiter</CardTitle>
          <CardDescription>
            Work credited to each person this week against their submission target. Open a row to see their positions.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <caption className="sr-only">Progress by recruiter this week</caption>
              <thead>
                <tr className="border-y bg-muted/40 text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-4 py-2 font-medium">Recruiter</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Positions</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Sourced</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Submitted</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Target</th>
                  <th scope="col" className="w-44 px-3 py-2 font-medium">Against target</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Interviews</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Offers</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Joined</th>
                  <th scope="col" className="w-36 px-4 py-2 font-medium">Hours planned</th>
                </tr>
              </thead>
              <tbody>
                {view.people.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-muted-foreground">
                      No one is taking positions yet. An admin can change that in Setup → Team.
                    </td>
                  </tr>
                )}
                {view.people.map((r) => (
                  <RecruiterRow
                    key={r.key}
                    row={r}
                    positions={r.user_id != null ? view.positionsOf(r.user_id) : []}
                    open={open.has(r.key)}
                    onToggle={() => toggle(r.key)}
                    onOpenPosition={onOpenPosition}
                  />
                ))}
                {view.aside.map((r) => (
                  <tr key={r.key} className="border-b bg-muted/30 last:border-b-0">
                    <th scope="row" className="whitespace-nowrap px-4 py-2 text-left font-normal">
                      <span className="flex items-center gap-2 text-muted-foreground">
                        {r.line === "agent" && <Bot className="size-4" aria-hidden />}
                        {r.label}
                      </span>
                    </th>
                    <td className="px-2 py-2 text-right text-muted-foreground">—</td>
                    <Num v={r.counts.sourced} />
                    <Num v={r.counts.submitted} />
                    <td className="px-2 py-2 text-right text-muted-foreground">—</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">Not counted against anyone</td>
                    <Num v={r.counts.client_interview} />
                    <Num v={r.counts.offered} />
                    <Num v={r.counts.joined} />
                    <td className="px-4 py-2 text-muted-foreground">—</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Needs attention */}
      <Card className="gap-3">
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="space-y-1.5">
            <CardTitle className="text-base">Needs attention</CardTitle>
            <CardDescription>
              {out.attention_total === 0
                ? "Nothing right now."
                : `${out.attention_total} position${out.attention_total === 1 ? "" : "s"}: no owner, first profiles due or overdue, or below this week's target.`}
            </CardDescription>
          </div>
          {out.attention_total > 6 && (
            <Button variant="outline" className="h-8 shrink-0 gap-1" onClick={onShowOutput}>
              See all <ArrowRight className="size-3.5" />
            </Button>
          )}
        </CardHeader>
        {out.attention.length > 0 && (
          <CardContent>
            <ul className="divide-y">
              {out.attention.slice(0, 6).map((a) => (
                <AttentionRow key={a.ref} a={a} onOpen={onOpenPosition} />
              ))}
            </ul>
          </CardContent>
        )}
      </Card>
    </div>
  );
}

// ── Pieces ──────────────────────────────────────────────────────────────────

const round1 = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

function Kpi({ label, value, sub, tone, meter }: { label: string; value: string; sub?: string; tone?: Tone; meter?: { value: number; tone: Tone } }) {
  return (
    <div className="border-b border-r p-4 [&:nth-child(2n)]:border-r-0 sm:[&:nth-child(2n)]:border-r sm:[&:nth-child(3n)]:border-r-0 lg:border-b-0 lg:[&:nth-child(3n)]:border-r lg:last:border-r-0">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums tracking-tight", tone && TONE_TEXT[tone])}>{value}</p>
      {meter && <Progress value={meter.value} aria-label={`${label}: ${value}`} className={cn("mt-2 h-1.5", TONE_FILL[meter.tone])} />}
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

function Num({ v }: { v: number }) {
  return <td className={cn("px-2 py-2 text-right tabular-nums", v === 0 && "text-muted-foreground")}>{v}</td>;
}

function RecruiterRow({
  row,
  positions,
  open,
  onToggle,
  onOpenPosition,
}: {
  row: OutputRow;
  positions: { card: Position; role: string }[];
  open: boolean;
  onToggle: () => void;
  onOpenPosition: (ref: string) => void;
}) {
  const target = row.target ?? 0;
  const share = target ? row.counts.submitted / target : 0;
  const tone = targetTone(share);
  const cap = row.capacity_minutes ?? 0;
  const hShare = cap ? row.planned_minutes / cap : 0;
  const panel = `positions-${row.key.replace(/\W/g, "-")}`;
  return (
    <>
      <tr className={cn("border-b", open && "bg-muted/20")}>
        <th scope="row" className="whitespace-nowrap px-4 py-2 text-left font-normal">
          <button
            type="button"
            className="flex items-center gap-1.5 font-medium hover:underline"
            aria-expanded={open}
            aria-controls={panel}
            onClick={onToggle}
          >
            {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
            {row.label}
          </button>
        </th>
        <td className="px-2 py-2 text-right tabular-nums">{positions.length}</td>
        <Num v={row.counts.sourced} />
        <Num v={row.counts.submitted} />
        <td className="px-2 py-2 text-right tabular-nums">{target ? round1(target) : "—"}</td>
        <td className="px-3 py-2">
          {target ? (
            <div>
              <Progress value={Math.min(100, share * 100)} aria-label={`${row.label}: ${row.counts.submitted} of ${round1(target)} submitted`} className={cn("h-1.5", TONE_FILL[tone])} />
              <span className={cn("mt-1 block text-xs font-medium", TONE_TEXT[tone])}>
                {Math.round(share * 100)}% · {TARGET_WORD[tone]}
              </span>
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">No target set</span>
          )}
        </td>
        <Num v={row.counts.client_interview} />
        <Num v={row.counts.offered} />
        <Num v={row.counts.joined} />
        <td className="px-4 py-2">
          {cap ? (
            <div>
              <Progress
                value={Math.min(100, hShare * 100)}
                aria-label={`${row.label}: ${hours(row.planned_minutes)} planned of ${hours(cap)}`}
                className={cn("h-1.5", hShare > 1 && TONE_FILL.bad)}
              />
              <span className={cn("mt-1 block text-xs text-muted-foreground", hShare > 1 && TONE_TEXT.bad)}>
                {hours(row.planned_minutes)} of {hours(cap)}
                {hShare > 1 && " · over"}
              </span>
            </div>
          ) : (
            <span className="text-xs text-muted-foreground">{hours(row.planned_minutes)}</span>
          )}
        </td>
      </tr>
      {open && (
        <tr id={panel} className="border-b bg-muted/20">
          <td colSpan={10} className="px-4 pb-3 pt-1">
            {positions.length === 0 ? (
              <p className="py-2 pl-6 text-sm text-muted-foreground">No positions right now.</p>
            ) : (
              <ul className="ml-6 divide-y rounded-lg border bg-background">
                {positions.map(({ card, role }) => {
                  const t = card.target ?? 0;
                  const s = t ? card.submitted_this_week / t : 0;
                  return (
                    <li key={card.ref} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <button type="button" className="truncate text-left text-sm font-medium hover:underline" onClick={() => onOpenPosition(card.ref)}>
                          {card.title}
                        </button>
                        <p className="text-xs text-muted-foreground">
                          {card.client?.name ?? "No client"} · {role}
                          {card.due_state && card.first_profiles_due_at ? ` · first profiles ${dueLabel(card.first_profiles_due_at)}` : ""}
                        </p>
                      </div>
                      <Badge variant="outline" className="w-fit shrink-0">{STAGE_LABELS[card.stage]}</Badge>
                      <span className={cn("w-36 shrink-0 text-xs tabular-nums", t ? TONE_TEXT[targetTone(s)] : "text-muted-foreground")}>
                        {t ? `${card.submitted_this_week} of ${t} submitted` : `${card.submitted_this_week} submitted`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

const REASONS: Record<AttentionItem["reasons"][number], { label: string; icon: LucideIcon; className: string }> = {
  overdue: { label: "Overdue", icon: AlertTriangle, className: "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" },
  no_owner: { label: "No owner", icon: UserX, className: "" },
  due_soon: { label: "Due within 48 h", icon: Clock, className: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300" },
  below_target: { label: "Below target", icon: TrendingDown, className: "" },
};

function AttentionRow({ a, onOpen }: { a: AttentionItem; onOpen: (ref: string) => void }) {
  return (
    <li className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:gap-3">
      <div className="min-w-0 flex-1">
        <button type="button" className="truncate text-left text-sm font-medium hover:underline" onClick={() => onOpen(a.ref)}>
          {a.title}
        </button>
        <div className="text-xs text-muted-foreground">
          {a.client?.name ?? "No client"} · {a.owner?.name ?? "Unallocated"} · {STAGE_LABELS[a.stage]}
          {a.target ? ` · ${a.submitted_this_week} of ${a.target} submitted this week` : ""}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {a.reasons.map((r) => {
          const { label, icon: Icon, className } = REASONS[r];
          return (
            <Badge key={r} variant="outline" className={cn("gap-1", className)}>
              <Icon aria-hidden /> {label}
            </Badge>
          );
        })}
      </div>
    </li>
  );
}
