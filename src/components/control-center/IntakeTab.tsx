"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Inbox, MailQuestion, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { type IntakeOverview, type RequirementList, type RequirementStatus, MISSING_LABELS, when } from "@/lib/intake";
import { errorMessage, opsGet, opsPost } from "@/lib/ops";
import RequirementReview from "./RequirementReview";

const TABS: { key: RequirementStatus; label: string }[] = [
  { key: "review", label: "To review" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
];

export default function IntakeTab({ isAdmin, onOpenPosition }: { isAdmin: boolean; onOpenPosition: (ref: string) => void }) {
  const [box, setBox] = useState<IntakeOverview | null>(null);
  const [status, setStatus] = useState<RequirementStatus>("review");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<RequirementList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [b, l] = await Promise.all([
        opsGet<IntakeOverview>("/intake"),
        opsGet<RequirementList>(`/intake/requirements?status=${status}&page=${page}`),
      ]);
      if (mine !== seq.current) return;
      setBox(b);
      setList(l);
      setError(null);
    } catch (e) {
      if (mine === seq.current) setError(errorMessage(e));
    }
  }, [status, page]);

  const syncing = !!box?.mailboxes.some((m) => m.syncing);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), syncing ? 4000 : 60000);
    return () => clearInterval(t);
  }, [load, syncing]);

  async function act(path: string, body: unknown, done: string) {
    try {
      await opsPost(path, body);
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
    }
    void load();
  }

  if (error && !list)
    return (
      <Alert variant="destructive">
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  if (!list || !box) return <Skeleton className="h-64 w-full rounded-xl" />;

  const pages = Math.max(1, Math.ceil(list.total / list.page_size));
  const problems = [box.ai_problem, box.worker_problem, ...box.mailboxes.map((m) => m.last_error && `${m.address}: ${m.last_error}`)].filter(
    (p): p is string => !!p,
  );

  return (
    <div className="space-y-4">
      {box.mailboxes.length === 0 && (
        <Alert>
          <AlertDescription>
            No mailbox is connected yet. {isAdmin ? "Connect one in Setup." : "Ask an admin to connect one in Setup."}
          </AlertDescription>
        </Alert>
      )}
      {problems.map((p) => (
        <Alert key={p} variant="destructive">
          <AlertDescription>{p}</AlertDescription>
        </Alert>
      ))}

      {list.attention.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MailQuestion className="size-4 text-muted-foreground" /> Needs a look
            </CardTitle>
            <CardDescription>
              Replies about a requirement already found, and email that could not be read. Neither changes a job by itself.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {list.attention.map((m) => (
              <div key={m.id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium">
                      {m.subject || "(no subject)"}{" "}
                      <Badge variant={m.kind === "failed" ? "destructive" : "outline"}>{m.kind === "failed" ? "Could not be read" : "Reply"}</Badge>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {m.from_name || m.from_address || "Unknown sender"} · {when(m.received_at)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!box.on}
                      onClick={() => void act(`/intake/messages/${m.id}`, { read_again: true }, "Reading the email")}
                    >
                      {m.kind === "failed" ? "Try again" : "Read as a new requirement"}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => void act(`/intake/messages/${m.id}`, { read_again: false }, "Done")}>
                      Dismiss
                    </Button>
                  </div>
                </div>
                {m.body_text && <p className="mt-2 line-clamp-4 whitespace-pre-wrap break-words text-sm">{m.body_text}</p>}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2" role="group" aria-label="Requirement status">
          {TABS.map((t) => (
            <Button
              key={t.key}
              size="sm"
              variant={status === t.key ? "default" : "outline"}
              aria-pressed={status === t.key}
              onClick={() => {
                setStatus(t.key);
                setPage(1);
              }}
            >
              {t.label} ({list.counts[t.key]})
            </Button>
          ))}
        </div>
        {box.mailboxes.some((m) => m.status === "active") && (
          <Button size="sm" variant="outline" disabled={syncing || !box.on} onClick={() => void act("/intake/check", {}, "Checking the mailbox")}>
            <RefreshCw className={syncing ? "animate-spin" : ""} /> {syncing ? "Reading email…" : box.on ? "Check now" : "Paused"}
          </Button>
        )}
      </div>

      {list.items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border py-14 text-center text-sm text-muted-foreground">
          <Inbox className="size-6" />
          {status === "review" ? "No requirements are waiting." : "Nothing here yet."}
        </div>
      ) : (
        <ul className="space-y-3">
          {list.items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border bg-card p-4">
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="font-medium">
                  {r.extracted.title || "Role not stated"}{" "}
                  <Badge variant={r.client_name ? "secondary" : "outline"}>{r.client_name ?? "Client not recognised"}</Badge>
                  {r.sender_verified === false && <Badge variant="destructive">Sender not verified</Badge>}
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {r.original_from ?? r.from_address} · {r.subject || "(no subject)"} · {when(r.received_at)}
                </p>
                {r.extracted.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {r.extracted.skills.slice(0, 8).map((s) => (
                      <Badge key={s} variant="outline">
                        {s}
                      </Badge>
                    ))}
                  </div>
                )}
                {r.status === "review" && r.missing.length > 0 && (
                  <p className="text-sm text-amber-700 dark:text-amber-400">
                    Not in the email: {r.missing.map((m) => MISSING_LABELS[m] ?? m).join(", ")}
                  </p>
                )}
                {r.status !== "review" && (
                  <p className="text-sm text-muted-foreground">
                    {r.status === "approved" ? "Approved" : "Rejected"} {r.decided_by ? `by ${r.decided_by} ` : ""}
                    {when(r.decided_at)}
                    {r.reject_reason ? `: ${r.reject_reason}` : ""}
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                {r.job_ref && (
                  <Button size="sm" variant="outline" onClick={() => onOpenPosition(r.job_ref!)}>
                    Open position
                  </Button>
                )}
                <Button size="sm" variant={r.status === "review" ? "default" : "outline"} onClick={() => setOpenId(r.id)}>
                  {r.status === "review" ? "Review" : "View email"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          Page {page} of {pages}
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}

      {openId != null && (
        <RequirementReview
          key={openId}
          id={openId}
          onClose={() => setOpenId(null)}
          onDecided={() => {
            setOpenId(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
