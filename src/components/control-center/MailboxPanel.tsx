"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Mail, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { type IntakeOverview, type Mailbox, when } from "@/lib/intake";
import { type Switches, errorMessage, opsDelete, opsGet, opsPost, opsPut } from "@/lib/ops";

/** Setup: the mailbox client requirements are read from. */
export default function MailboxPanel({ switches, onSwitches }: { switches: Switches; onSwitches: (s: Switches) => void }) {
  const [data, setData] = useState<IntakeOverview | null>(null);
  const [days, setDays] = useState("0");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<Mailbox | null>(null);
  const popup = useRef<Window | null>(null);

  const load = useCallback(() => {
    opsGet<IntakeOverview>("/intake")
      .then(setData)
      .catch((e) => toast.error(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  const syncing = !!data?.mailboxes.some((m) => m.syncing);
  useEffect(() => {
    if (!syncing) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [syncing, load]);

  // Google's window hands the consent back here; this signed-in page completes it
  // (the server checks that this same person asked for it).
  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      if (e.data?.type !== "mailbox-consent" || e.source !== popup.current) return;
      popup.current = null;
      if (!e.data.code) {
        toast.error("Google sign-in was cancelled. Nothing was connected.");
        return;
      }
      setBusy(true);
      try {
        const box = await opsPost<Mailbox>("/intake/connect/finish", { code: e.data.code, state: e.data.state });
        toast.success(`${box.address} is connected`);
        onSwitches(await opsGet<Switches>("/settings"));
      } catch (err) {
        toast.error(errorMessage(err));
      } finally {
        setBusy(false);
        load();
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [load, onSwitches]);

  async function connect() {
    // Opened before the request: browsers block windows opened after a wait.
    const w = window.open("", "mailbox-consent", "width=520,height=680");
    if (!w) {
      toast.error("Your browser blocked the Google window. Allow pop-ups for this site and try again.");
      return;
    }
    popup.current = w;
    try {
      const { url } = await opsPost<{ url: string }>("/intake/connect", { days_back: Number(days) });
      w.location.href = url;
    } catch (e) {
      w.close();
      toast.error(errorMessage(e));
    }
  }

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
      load();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="size-4 text-muted-foreground" /> Requirements mailbox
        </CardTitle>
        <CardDescription>
          Miraa reads new email here, picks out client requirements and puts them in Email intake for a person to approve. Access is
          read-only: it cannot send, change or delete email. Email that is not a requirement is not kept.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!data ? (
          <Skeleton className="h-20 w-full" />
        ) : (
          <>
            {[data.setup_problem, data.ai_problem, data.worker_problem].filter(Boolean).map((p) => (
              <Alert key={p} variant="destructive">
                <AlertDescription>{p}</AlertDescription>
              </Alert>
            ))}

            {data.mailboxes.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <span className="truncate">{m.address}</span>
                    <Badge variant={m.status === "active" ? "secondary" : "destructive"}>
                      {m.status === "active" ? "Connected" : "Connect again"}
                    </Badge>
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground" role="status">
                    {m.syncing ? "Reading email…" : m.last_synced_at ? `Last checked ${when(m.last_synced_at)}` : "Not checked yet"}
                  </p>
                  {m.last_error && <p className="mt-1 text-sm text-destructive">{m.last_error}</p>}
                </div>
                <div className="flex gap-2">
                  {m.status === "active" && (
                    <Button
                      variant="outline"
                      size="default"
                      disabled={busy || m.syncing || !data.on}
                      onClick={() => void run(() => opsPost("/intake/check", {}), "Checking the mailbox")}
                    >
                      <RefreshCw className={m.syncing ? "animate-spin" : ""} /> Check now
                    </Button>
                  )}
                  <Button variant="outline" size="default" disabled={busy} onClick={() => setLeaving(m)}>
                    <Unplug /> Disconnect
                  </Button>
                </div>
              </div>
            ))}

            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="intake-days">Start with</Label>
                <Select value={days} onValueChange={setDays}>
                  <SelectTrigger id="intake-days" className="w-56">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">New email from now on</SelectItem>
                    <SelectItem value="7">The last 7 days too</SelectItem>
                    <SelectItem value="30">The last 30 days too</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <Button size="default" onClick={() => void connect()} disabled={busy || !!data.setup_problem}>
                <Mail /> {data.mailboxes.length ? "Connect another or reconnect" : "Connect Google mailbox"}
              </Button>
            </div>

            {data.mailboxes.length > 0 && (
              <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
                <div>
                  <Label htmlFor="ops-intake" className="text-sm font-medium">
                    Read new email
                  </Label>
                  <p className="mt-1 text-sm text-muted-foreground">Off pauses reading. Email that arrives meanwhile is read when it is back on.</p>
                </div>
                <Switch
                  id="ops-intake"
                  checked={switches.flags.intake}
                  disabled={busy}
                  onCheckedChange={(on) =>
                    void run(
                      async () => onSwitches(await opsPut<Switches>("/settings", { flags: { intake: on } })),
                      on ? "Email intake is on" : "Email intake is paused",
                    )
                  }
                />
              </div>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={!!leaving} onOpenChange={(o) => !o && setLeaving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disconnect {leaving?.address}?</DialogTitle>
            <DialogDescription>New email will not be read. Requirements already found stay here.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="default" onClick={() => setLeaving(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="default"
              onClick={() => {
                const id = leaving?.id;
                setLeaving(null);
                void run(() => opsDelete(`/intake/mailboxes/${id}`), "Mailbox disconnected");
              }}
            >
              Disconnect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
