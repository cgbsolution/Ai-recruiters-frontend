"use client";

/**
 * Two sections of the position drawer: the position's candidates, with the
 * "submitted to the client" step, and this week's planned hours by day.
 */
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarRange, CheckCircle2, Send, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  type PositionCandidate,
  type PositionCandidates,
  type SubmittedResult,
  type WeekPlan,
  dayLabel,
  errorMessage,
  formatDateTime,
  hours,
  opsGet,
  opsPost,
} from "@/lib/ops";

const SHOW = 8;

export function CandidatesSection({ jobRef, onSubmitted }: { jobRef: string; onSubmitted: () => void }) {
  const [data, setData] = useState<PositionCandidates | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<PositionCandidate | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await opsGet<PositionCandidates>(`/jobs/${jobRef}/candidates`));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [jobRef]);

  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  async function mark(c: PositionCandidate) {
    setBusy(true);
    try {
      const r = await opsPost<SubmittedResult>(`/candidates/${c.ref}/submitted`, {});
      toast.success(r.recorded ? `${c.name} marked as submitted` : `${c.name} was already submitted`);
      setAsking(null);
      await load();
      onSubmitted();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const list = data?.candidates ?? [];
  const shown = all ? list : list.slice(0, SHOW);
  const submitted = list.filter((c) => c.submitted).length;

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Send className="size-4 text-muted-foreground" /> Candidates
      </h3>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!data && !error && <Skeleton className="h-24 w-full" />}
      {data && (
        <>
          <p className="text-xs text-muted-foreground">
            {list.length === 0
              ? "No candidates on this position yet."
              : `${list.length} candidate${list.length === 1 ? "" : "s"}, ${submitted} submitted to the client.`}
            {data.can_mark_submitted && list.length > 0 && " Marking one submitted counts toward your submissions."}
          </p>
          <ul className="divide-y rounded-lg border">
            {shown.map((c) => (
              <li key={c.ref} className="flex items-center gap-3 px-3 py-2">
                <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {c.name}
                    {c.code && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{c.code}</span>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {[c.stage, c.status].filter(Boolean).join(" · ") || "No stage"}
                    {c.submitted && ` · submitted ${formatDateTime(c.submitted.at)}${c.submitted.by ? ` by ${c.submitted.by}` : ""}`}
                  </p>
                </div>
                {c.submitted ? (
                  <Badge variant="secondary" className="shrink-0 gap-1">
                    <CheckCircle2 aria-hidden /> Submitted
                  </Badge>
                ) : (
                  data.can_mark_submitted && (
                    <Button variant="outline" className="h-8 shrink-0 px-2.5" onClick={() => setAsking(c)} aria-label={`Mark ${c.name} submitted`}>
                      Mark submitted
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
          {list.length > SHOW && (
            <Button variant="link" className="h-auto p-0 text-sm" onClick={() => setAll((v) => !v)}>
              {all ? "Show fewer" : `Show all ${list.length}`}
            </Button>
          )}
        </>
      )}
      <ConfirmDialog
        open={!!asking}
        onOpenChange={(o) => !o && setAsking(null)}
        title="Submitted to the client?"
        description={
          asking
            ? `Record that ${asking.name} was sent to the client for this position. It counts once, toward your submissions, and is kept in the audit log.`
            : ""
        }
        confirmLabel="Mark submitted"
        loading={busy}
        onConfirm={() => asking && void mark(asking)}
      />
    </section>
  );
}

export function DailyHoursSection({ jobRef }: { jobRef: string }) {
  const [plan, setPlan] = useState<WeekPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPlan(null);
    opsGet<WeekPlan>("/plan")
      .then((p) => {
        setPlan(p);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [jobRef]);

  const view = useMemo(() => {
    if (!plan) return null;
    const blocks = plan.blocks.filter((b) => b.job_ref === jobRef);
    const names = new Map(plan.people.map((p) => [p.user_id, p.name]));
    const days = plan.days.filter((d, i) => i < 5 || blocks.some((b) => b.work_date === d));
    const people = [...new Set(blocks.map((b) => b.user_id))].sort((a, b) => (names.get(a) ?? "").localeCompare(names.get(b) ?? ""));
    const at = (uid: number | null, d: string) =>
      blocks.filter((b) => (uid == null || b.user_id === uid) && b.work_date === d).reduce((s, b) => s + b.minutes, 0);
    return { blocks, names, days, people, at, total: blocks.reduce((s, b) => s + b.minutes, 0) };
  }, [plan, jobRef]);

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <CalendarRange className="size-4 text-muted-foreground" /> Daily hours this week
      </h3>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {!view && !error && <Skeleton className="h-20 w-full" />}
      {view && view.blocks.length === 0 && (
        <p className="text-sm text-muted-foreground">No time planned on this position this week. Plan it in the Week plan tab.</p>
      )}
      {view && view.blocks.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <caption className="sr-only">Hours planned on this position each day this week</caption>
            <thead>
              <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                <th scope="col" className="px-3 py-1.5 text-left font-medium">
                  Person
                </th>
                {view.days.map((d) => (
                  <th key={d} scope="col" className="px-2 py-1.5 text-right font-medium">
                    {dayLabel(d)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.people.map((uid) => (
                <tr key={uid} className="border-b last:border-b-0">
                  <th scope="row" className="max-w-32 truncate px-3 py-1.5 text-left font-normal">
                    {view.names.get(uid) ?? "Someone"}
                  </th>
                  {view.days.map((d) => {
                    const m = view.at(uid, d);
                    return (
                      <td key={d} className={`px-2 py-1.5 text-right tabular-nums ${m === 0 ? "text-muted-foreground" : ""}`}>
                        {m ? hours(m) : "–"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            {view.people.length > 1 && (
              <tfoot>
                <tr className="border-t bg-muted/40 font-medium">
                  <th scope="row" className="px-3 py-1.5 text-left">
                    Total
                  </th>
                  {view.days.map((d) => (
                    <td key={d} className="px-2 py-1.5 text-right tabular-nums">
                      {hours(view.at(null, d))}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {view && view.blocks.length > 0 && <p className="text-xs text-muted-foreground">{hours(view.total)} planned this week.</p>}
    </section>
  );
}
