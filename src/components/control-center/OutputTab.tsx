"use client";

/**
 * Output: work credited to people (and, on their own lines, the Talent Agent
 * and work nobody is credited with), by person, client or position, against
 * targets and planned hours. Recruiters see their own work only.
 *
 * Every measure carries its definition from the server, opened from the (i)
 * button so it works by tap and keyboard as well as by mouse.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Bot, Clock, Download, Info, RefreshCw, TrendingDown, UserX, type LucideIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  type AttentionItem,
  type Measure,
  type Output,
  type OutputRow,
  type WorkKind,
  KIND_LABELS,
  STAGE_LABELS,
  addDays,
  dayLabel,
  dueLabel,
  errorMessage,
  hours,
  isoDay,
  mondayOf,
  opsGet,
} from "@/lib/ops";

const REFRESH_MS = 20_000;
type Preset = "this_week" | "last_week" | "this_month" | "last_month" | "custom";
type Group = "user" | "client" | "job";
const GROUP_LABELS: Record<Group, string> = { user: "People", client: "Clients", job: "Positions" };
const GROUP_ONE: Record<Group, string> = { user: "Person", client: "Client", job: "Position" };
// Columns shown on screen; the CSV has every kind.
const SHOWN: WorkKind[] = ["sourced", "submitted", "client_interview", "offered", "joined", "rejected"];

function rangeFor(preset: Preset, custom: { from: string; to: string }): { from: string; to: string } | null {
  const today = isoDay(new Date());
  const monday = mondayOf(today);
  const first = `${today.slice(0, 8)}01`;
  switch (preset) {
    case "this_week":
      return null; // the server's week, in the organization's time zone
    case "last_week":
      return { from: addDays(monday, -7), to: addDays(monday, -1) };
    case "this_month":
      return { from: first, to: today };
    case "last_month": {
      const end = addDays(first, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
    default:
      return custom.from && custom.to ? custom : null;
  }
}

const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export default function OutputTab({ onOpenPosition }: { onOpenPosition?: (ref: string) => void }) {
  const [preset, setPreset] = useState<Preset>("this_week");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [group, setGroup] = useState<Group>("user");
  const [data, setData] = useState<Output | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const generation = useRef(0);

  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);
  const query = useMemo(() => {
    const p = new URLSearchParams({ group });
    if (range) {
      p.set("from", range.from);
      p.set("to", range.to);
    }
    return p.toString();
  }, [group, range]);

  const load = useCallback(
    async (quiet = false) => {
      if (preset === "custom" && !range) return;
      const gen = ++generation.current;
      if (!quiet) setRefreshing(true);
      try {
        const fresh = await opsGet<Output>(`/output?${query}`);
        if (gen !== generation.current) return;
        setData(fresh);
        setError(null);
      } catch (e) {
        if (gen === generation.current) setError(errorMessage(e));
      } finally {
        if (gen === generation.current) setRefreshing(false);
      }
    },
    [query, preset, range],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && void load(true);
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  const exportCsv = () => {
    if (!data) return;
    const cell = (v: unknown) => {
      let s = v == null ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never a formula in a spreadsheet
      return `"${s.replace(/"/g, '""')}"`;
    };
    const head = [GROUP_ONE[data.group], "Line", ...data.kinds.map((k) => KIND_LABELS[k]), "Target",
      "Submission to interview", "Interview to offer", "Positions", "Planned hours", "Capacity hours"];
    const line = (r: OutputRow) => [
      r.label, r.line, ...data.kinds.map((k) => r.counts[k]), r.target ?? "", r.submission_to_interview ?? "",
      r.interview_to_offer ?? "", r.positions, Math.round((r.planned_minutes / 60) * 10) / 10,
      r.capacity_minutes == null ? "" : Math.round((r.capacity_minutes / 60) * 10) / 10,
    ];
    const total = ["Total", "", ...data.kinds.map((k) => data.totals[k]), data.totals.target, "", "", "",
      Math.round((data.totals.planned_minutes / 60) * 10) / 10,
      data.totals.capacity_minutes == null ? "" : Math.round((data.totals.capacity_minutes / 60) * 10) / 10];
    const csv = [head, ...data.rows.map(line), total].map((r) => r.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `output-${data.group}-${data.range.from}-to-${data.range.to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const rangeText = data
    ? data.range.from === data.range.to
      ? dayLabel(data.range.from, { day: "numeric", month: "short", year: "numeric" })
      : `${dayLabel(data.range.from, { day: "numeric", month: "short" })} – ${dayLabel(data.range.to, { day: "numeric", month: "short", year: "numeric" })}`
    : "";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid gap-1">
          <Label htmlFor="output-range" className="text-xs text-muted-foreground">
            Period
          </Label>
          <Select value={preset} onValueChange={(v) => setPreset(v as Preset)}>
            <SelectTrigger id="output-range" size="sm" className="h-9 w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="this_week">This week</SelectItem>
              <SelectItem value="last_week">Last week</SelectItem>
              <SelectItem value="this_month">This month</SelectItem>
              <SelectItem value="last_month">Last month</SelectItem>
              <SelectItem value="custom">Choose dates</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {preset === "custom" && (
          <>
            <div className="grid gap-1">
              <Label htmlFor="output-from" className="text-xs text-muted-foreground">
                From
              </Label>
              <Input id="output-from" type="date" className="h-9 w-40" value={custom.from} max={custom.to || undefined}
                onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="output-to" className="text-xs text-muted-foreground">
                To
              </Label>
              <Input id="output-to" type="date" className="h-9 w-40" value={custom.to} min={custom.from || undefined}
                onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
            </div>
          </>
        )}
        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Group by">
          {(Object.keys(GROUP_LABELS) as Group[]).map((g) => (
            <Button key={g} variant={group === g ? "secondary" : "ghost"} className="h-8 px-2.5" aria-pressed={group === g}
              onClick={() => setGroup(g)}>
              {GROUP_LABELS[g]}
            </Button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" className="h-9 gap-1.5" onClick={exportCsv} disabled={!data}>
            <Download className="size-4" /> CSV
          </Button>
          <Button variant="outline" size="icon" className="size-9" aria-label="Refresh" onClick={() => void load()} disabled={refreshing}>
            <RefreshCw className={cn(refreshing && "animate-spin")} />
          </Button>
        </div>
      </div>

      {data && (
        <p className="text-sm text-muted-foreground">
          {rangeText} · days in {data.range.time_zone}
          {data.scope === "me" && " · your own work"}
        </p>
      )}

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Output could not load</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {!data && !error && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-xl" />
        </div>
      )}

      {data && (
        <>
          <section aria-label="Measures" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {data.measures.map((m) => (
              <StatTile key={m.key} m={m} />
            ))}
          </section>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">By {GROUP_ONE[data.group].toLowerCase()}</CardTitle>
              <CardDescription>
                Counts of work recorded in the period. The agent&apos;s work and work nobody is credited with have their own lines and are
                left out of targets and ratios.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <OutputTable data={data} onOpenPosition={onOpenPosition} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Needs attention</CardTitle>
              <CardDescription>
                {data.attention_total === 0
                  ? "Nothing right now."
                  : `${data.attention_total} position${data.attention_total === 1 ? "" : "s"}: no owner, first profiles due or overdue, or below this week's target.`}
              </CardDescription>
            </CardHeader>
            {data.attention.length > 0 && (
              <CardContent>
                <ul className="divide-y">
                  {data.attention.map((a) => (
                    <AttentionRow key={a.ref} a={a} onOpen={onOpenPosition} />
                  ))}
                </ul>
              </CardContent>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

// ── Pieces ──────────────────────────────────────────────────────────────────

function StatTile({ m }: { m: Measure }) {
  let value = "—";
  let sub: React.ReactNode = null;
  let meter: { value: number; tone: "ok" | "warn" | "bad" } | null = null;
  if (m.unit === "ratio") {
    value = pct(m.value);
    sub = m.denominator ? `${m.numerator} of ${m.denominator}` : "Nothing to compare yet";
  } else if (m.unit === "hours" && m.key.startsWith("email")) {
    value = m.value == null ? "—" : `${num(m.value)} h`;
    sub = m.value == null ? "Shows once email intake is on" : `median of ${m.count}`;
  } else if (m.key === "planned_vs_capacity") {
    value = `${num(m.value ?? 0)} h`;
    sub = `of ${num(m.target ?? 0)} h available`;
    const share = m.target ? (m.value ?? 0) / m.target : 0;
    meter = { value: Math.min(100, share * 100), tone: share > 1 ? "bad" : share > 0.9 ? "warn" : "ok" };
  } else if (m.key === "submissions_vs_target") {
    value = String(m.value ?? 0);
    sub = m.target ? `of ${num(m.target)} target` : "No targets set";
    if (m.target) {
      const share = (m.value ?? 0) / m.target;
      meter = { value: Math.min(100, share * 100), tone: share >= 1 ? "ok" : share >= 0.5 ? "warn" : "bad" };
    }
  } else {
    value = String(m.value ?? 0);
    if (m.key === "due_48h" && m.overdue) sub = `${m.overdue} overdue`;
  }
  return (
    <div className="flex min-w-0 flex-col rounded-xl border bg-card p-3.5">
      <div className="flex items-start justify-between gap-1">
        <span className="text-xs font-medium text-muted-foreground">{m.label}</span>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className="-mr-1.5 -mt-1.5 size-6 shrink-0 text-muted-foreground" aria-label={`What is “${m.label}”?`}>
              <Info className="size-3.5" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 text-sm" align="end">
            <p className="font-medium">{m.label}</p>
            <p className="mt-1 text-muted-foreground">{m.definition}</p>
          </PopoverContent>
        </Popover>
      </div>
      <span className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</span>
      {meter && (
        <Progress
          value={meter.value}
          aria-label={`${m.label}: ${value} ${typeof sub === "string" ? sub : ""}`}
          className={cn(
            "mt-2 h-1.5",
            meter.tone === "warn" && "[&>div]:bg-amber-500",
            meter.tone === "bad" && "[&>div]:bg-red-500",
          )}
        />
      )}
      {sub && <span className="mt-1 text-xs text-muted-foreground">{sub}</span>}
    </div>
  );
}

function OutputTable({ data, onOpenPosition }: { data: Output; onOpenPosition?: (ref: string) => void }) {
  const people = data.group === "user";
  const name = GROUP_ONE[data.group];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <caption className="sr-only">
          Work by {name.toLowerCase()}, {data.range.from} to {data.range.to}
        </caption>
        <thead>
          <tr className="border-y bg-muted/40 text-left text-xs text-muted-foreground">
            <th scope="col" className="px-4 py-2 font-medium">
              {name}
            </th>
            {SHOWN.map((k) => (
              <th key={k} scope="col" className="px-2 py-2 text-right font-medium">
                {KIND_LABELS[k]}
              </th>
            ))}
            <th scope="col" className="px-2 py-2 text-right font-medium">
              Target
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium" title="Client interviews divided by submissions">
              Sub → int.
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium" title="Offers divided by client interviews">
              Int. → offer
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              Planned
            </th>
            {people && (
              <th scope="col" className="px-4 py-2 text-right font-medium">
                Capacity
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {data.rows.length === 0 && (
            <tr>
              <td colSpan={people ? 12 : 11} className="px-4 py-8 text-center text-muted-foreground">
                No work recorded in this period.
              </td>
            </tr>
          )}
          {data.rows.map((r) => {
            const aside = r.line === "agent" || r.line === "none";
            return (
              <tr key={r.key} className={cn("border-b last:border-b-0", aside && "bg-muted/30")}>
                <th scope="row" className="max-w-64 px-4 py-2 text-left font-normal">
                  <div className="flex min-w-0 items-center gap-2">
                    {r.line === "agent" && <Bot className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
                    {r.job_ref && onOpenPosition ? (
                      <button type="button" className="truncate text-left font-medium hover:underline" onClick={() => onOpenPosition(r.job_ref!)}>
                        {r.label}
                      </button>
                    ) : (
                      <span className={cn("truncate", !aside && "font-medium")}>{r.label}</span>
                    )}
                    {r.stage && (
                      <Badge variant="outline" className="shrink-0 text-[11px]">
                        {STAGE_LABELS[r.stage]}
                      </Badge>
                    )}
                  </div>
                </th>
                {SHOWN.map((k) => (
                  <td key={k} className={cn("px-2 py-2 text-right tabular-nums", r.counts[k] === 0 && "text-muted-foreground")}>
                    {r.counts[k]}
                  </td>
                ))}
                <td className="px-2 py-2 text-right tabular-nums">{r.target == null ? "—" : num(r.target)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{aside ? "—" : pct(r.submission_to_interview)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{aside ? "—" : pct(r.interview_to_offer)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{aside ? "—" : hours(r.planned_minutes)}</td>
                {people && (
                  <td className="px-4 py-2 text-right tabular-nums">{r.capacity_minutes == null ? "—" : hours(r.capacity_minutes)}</td>
                )}
              </tr>
            );
          })}
        </tbody>
        {data.rows.length > 0 && (
          <tfoot>
            <tr className="border-t bg-muted/40 font-medium">
              <th scope="row" className="px-4 py-2 text-left">
                Total
              </th>
              {SHOWN.map((k) => (
                <td key={k} className="px-2 py-2 text-right tabular-nums">
                  {data.totals[k]}
                </td>
              ))}
              <td className="px-2 py-2 text-right tabular-nums">{num(data.totals.target)}</td>
              <td className="px-2 py-2 text-right tabular-nums">
                {pct(data.people_totals.submitted ? data.people_totals.client_interview / data.people_totals.submitted : null)}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">
                {pct(data.people_totals.client_interview ? data.people_totals.offered / data.people_totals.client_interview : null)}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{hours(data.totals.planned_minutes)}</td>
              {people && (
                <td className="px-4 py-2 text-right tabular-nums">
                  {data.totals.capacity_minutes == null ? "—" : hours(data.totals.capacity_minutes)}
                </td>
              )}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

const REASONS: Record<AttentionItem["reasons"][number], { label: string; icon: LucideIcon; className: string }> = {
  overdue: { label: "Overdue", icon: AlertTriangle, className: "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" },
  no_owner: { label: "No owner", icon: UserX, className: "" },
  due_soon: { label: "Due within 48 h", icon: Clock, className: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300" },
  below_target: { label: "Below target", icon: TrendingDown, className: "" },
};

function AttentionRow({ a, onOpen }: { a: AttentionItem; onOpen?: (ref: string) => void }) {
  return (
    <li className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:gap-3">
      <div className="min-w-0 flex-1">
        {onOpen ? (
          <button type="button" className="truncate text-left text-sm font-medium hover:underline" onClick={() => onOpen(a.ref)}>
            {a.title}
          </button>
        ) : (
          <span className="truncate text-sm font-medium">{a.title}</span>
        )}
        <div className="text-xs text-muted-foreground">
          {a.client?.name ?? "No client"} · {a.owner?.name ?? "Unallocated"} · {STAGE_LABELS[a.stage]}
          {a.target ? ` · ${a.submitted_this_week} of ${a.target} submitted this week` : ""}
          {a.due_at ? ` · first profiles ${dueLabel(a.due_at)}` : ""}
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
