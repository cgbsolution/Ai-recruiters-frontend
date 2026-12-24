"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, History, Pencil, Plus, Power, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  type BackfillResult,
  type Member,
  type OpsClient,
  type Switches,
  PRIORITY_LABELS,
  errorMessage,
  hours,
  opsGet,
  opsPatch,
  opsPost,
  opsPut,
} from "@/lib/ops";
import MailboxPanel from "./MailboxPanel";

export default function SetupTab({ switches, onSwitches }: { switches: Switches; onSwitches: (s: Switches) => void }) {
  const [busy, setBusy] = useState(false);

  async function toggleBoard(on: boolean) {
    setBusy(true);
    try {
      onSwitches(await opsPut<Switches>("/settings", { flags: { ops_board: on } }));
      toast.success(on ? "The Control Center is on" : "The Control Center is off");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Power className="size-4 text-muted-foreground" /> Switches
          </CardTitle>
          <CardDescription>Each Control Center feature can be switched off for your organization on its own.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-start justify-between gap-4 rounded-lg border p-4">
            <div>
              <Label htmlFor="ops-board" className="text-sm font-medium">
                Workboard
              </Label>
              <p className="mt-1 text-sm text-muted-foreground">
                Positions, owners, plan and output. Off hides the board from everyone; Setup stays available to admins.
              </p>
            </div>
            <Switch id="ops-board" checked={switches.flags.ops_board} disabled={busy} onCheckedChange={toggleBoard} />
          </div>
        </CardContent>
      </Card>
      <ClientsPanel />
      <MailboxPanel switches={switches} onSwitches={onSwitches} />
      <TeamPanel />
      <BackfillPanel />
    </div>
  );
}

// ── Past work ───────────────────────────────────────────────────────────────

function BackfillPanel() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BackfillResult | null>(null);

  async function run() {
    setBusy(true);
    try {
      const r = await opsPost<BackfillResult>("/backfill", {});
      setResult(r);
      const added = r.job_ops + r.sourced + r.submitted;
      toast.success(added ? "Past work imported" : "Nothing new to import");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="size-4 text-muted-foreground" /> Past work
        </CardTitle>
        <CardDescription>
          Puts every job on the workboard and counts work done before the Control Center: candidates added (credited to whoever added
          them) and the Talent Agent&apos;s approved submissions (credited to the agent). Jobs stay unassigned. Running it again only adds
          what is missing.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <Button variant="outline" onClick={() => void run()} disabled={busy}>
          <History /> {busy ? "Importing…" : "Import past work"}
        </Button>
        {result && (
          <p className="text-sm text-muted-foreground" role="status">
            Added {result.job_ops} job{result.job_ops === 1 ? "" : "s"} to the board, {result.sourced} sourced and {result.submitted}{" "}
            submitted.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// ── Clients ─────────────────────────────────────────────────────────────────

const blankClient = { name: "", domains: "", priority: "2", sla: "48", active: true };

function ClientsPanel() {
  const [clients, setClients] = useState<OpsClient[] | null>(null);
  const [editing, setEditing] = useState<OpsClient | "new" | null>(null);
  const [form, setForm] = useState(blankClient);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    opsGet<OpsClient[]>("/clients")
      .then(setClients)
      .catch((e) => toast.error(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  function open(c: OpsClient | "new") {
    setEditing(c);
    setForm(
      c === "new"
        ? blankClient
        : {
            name: c.name,
            domains: c.email_domains.join(", "),
            priority: String(c.priority),
            sla: String(c.first_profiles_sla_hours),
            active: c.is_active,
          },
    );
  }

  async function save() {
    setSaving(true);
    const body = {
      name: form.name,
      email_domains: form.domains
        .split(/[\s,;]+/)
        .map((d) => d.trim())
        .filter(Boolean),
      priority: Number(form.priority),
      first_profiles_sla_hours: Number(form.sla),
      is_active: form.active,
    };
    try {
      if (editing === "new") await opsPost("/clients", body);
      else if (editing) await opsPatch(`/clients/${editing.id}`, body);
      toast.success("Client saved");
      setEditing(null);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="size-4 text-muted-foreground" /> Clients
          </CardTitle>
          <CardDescription className="mt-1.5">
            Email domains let Miraa recognise a client&apos;s mail. Free-mail domains like gmail.com can&apos;t identify a client.
          </CardDescription>
        </div>
        <Button size="default" onClick={() => open("new")}>
          <Plus /> Add client
        </Button>
      </CardHeader>
      <CardContent>
        {!clients ? (
          <Skeleton className="h-24 w-full" />
        ) : clients.length === 0 ? (
          <p className="text-sm text-muted-foreground">No clients yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email domains</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>First profiles in</TableHead>
                  <TableHead className="text-right">Open positions</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {clients.map((c) => (
                  <TableRow key={c.id} className={c.is_active ? "" : "opacity-60"}>
                    <TableCell className="font-medium">
                      {c.name} {!c.is_active && <Badge variant="outline">Inactive</Badge>}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{c.email_domains.join(", ") || "—"}</TableCell>
                    <TableCell>{PRIORITY_LABELS[c.priority]}</TableCell>
                    <TableCell>{c.first_profiles_sla_hours} h</TableCell>
                    <TableCell className="text-right tabular-nums">{c.open_positions}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" className="size-8" aria-label={`Edit ${c.name}`} onClick={() => open(c)}>
                        <Pencil />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add client" : "Edit client"}</DialogTitle>
            <DialogDescription>Mail from these domains is matched to this client.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="client-name">Name</Label>
              <Input id="client-name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="client-domains">Email domains</Label>
              <Input
                id="client-domains"
                placeholder="acme.com, acme.co.in"
                value={form.domains}
                onChange={(e) => setForm((f) => ({ ...f, domains: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Priority</Label>
                <Select value={form.priority} onValueChange={(v) => setForm((f) => ({ ...f, priority: v }))}>
                  <SelectTrigger className="w-full">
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
                <Label htmlFor="client-sla">First profiles within (hours)</Label>
                <Input
                  id="client-sla"
                  type="number"
                  min={1}
                  max={720}
                  value={form.sla}
                  onChange={(e) => setForm((f) => ({ ...f, sla: e.target.value }))}
                />
              </div>
            </div>
            {editing !== "new" && (
              <div className="flex items-center gap-2">
                <Switch id="client-active" checked={form.active} onCheckedChange={(v) => setForm((f) => ({ ...f, active: v }))} />
                <Label htmlFor="client-active">Active</Label>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" size="default" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button size="default" onClick={save} disabled={saving || !form.name.trim()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// ── Team ────────────────────────────────────────────────────────────────────

function TeamPanel() {
  const [team, setTeam] = useState<Member[] | null>(null);
  const [editing, setEditing] = useState<Member | null>(null);
  const [form, setForm] = useState({ hours: "40", skills: "", leave: [] as { start: string; end: string }[], allocatable: true, canAllocate: false });
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    opsGet<Member[]>("/team")
      .then(setTeam)
      .catch((e) => toast.error(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  function open(m: Member) {
    setEditing(m);
    setForm({
      hours: String(Math.round((m.weekly_minutes / 60) * 10) / 10),
      skills: m.skills.join(", "),
      leave: m.leave.map((l) => ({ ...l })),
      allocatable: m.is_allocatable,
      canAllocate: m.can_allocate,
    });
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    const isAdmin = editing.role === "admin" || editing.role === "super_admin";
    try {
      await opsPut(`/team/${editing.user_id}`, {
        weekly_minutes: Math.round(Number(form.hours) * 60),
        skills: form.skills
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        leave: form.leave.filter((l) => l.start),
        is_allocatable: form.allocatable,
        ...(isAdmin ? {} : { can_allocate: form.canAllocate }),
      });
      toast.success("Saved");
      setEditing(null);
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <UsersRound className="size-4 text-muted-foreground" /> Team
        </CardTitle>
        <CardDescription>
          Capacity, skills and leave drive the suggested owner. Only work data is used: never age, gender or anything personal.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!team ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Weekly hours</TableHead>
                  <TableHead>Skills</TableHead>
                  <TableHead>Takes positions</TableHead>
                  <TableHead>Can allocate</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {team.map((m) => (
                  <TableRow key={m.user_id}>
                    <TableCell>
                      <div className="font-medium">{m.name}</div>
                      <div className="text-xs capitalize text-muted-foreground">{m.role.replace("_", " ")}</div>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {hours(m.weekly_minutes)}
                      {m.available_minutes < m.weekly_minutes && (
                        <div className="text-xs text-muted-foreground">{hours(m.available_minutes)} this week</div>
                      )}
                    </TableCell>
                    <TableCell className="max-w-64">
                      <div className="flex flex-wrap gap-1">
                        {m.skills.slice(0, 6).map((s) => (
                          <Badge key={s} variant="outline">
                            {s}
                          </Badge>
                        ))}
                        {m.skills.length > 6 && <Badge variant="outline">+{m.skills.length - 6}</Badge>}
                        {m.skills.length === 0 && <span className="text-sm text-muted-foreground">—</span>}
                      </div>
                    </TableCell>
                    <TableCell>{m.is_allocatable ? "Yes" : "No"}</TableCell>
                    <TableCell>{m.can_allocate ? "Yes" : "No"}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" className="size-8" aria-label={`Edit ${m.name}`} onClick={() => open(m)}>
                        <Pencil />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing?.name}</DialogTitle>
            <DialogDescription>Capacity is spread over Monday to Friday; a day of leave removes a fifth of the week.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1">
              <Label htmlFor="weekly-hours">Weekly hours</Label>
              <Input
                id="weekly-hours"
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={form.hours}
                onChange={(e) => setForm((f) => ({ ...f, hours: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="skills">Skills</Label>
              <Input
                id="skills"
                placeholder="Salesforce, Java, SAP FICO"
                value={form.skills}
                onChange={(e) => setForm((f) => ({ ...f, skills: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">Separate with commas.</p>
            </div>
            <div className="space-y-2">
              <Label>Leave</Label>
              {form.leave.map((l, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    type="date"
                    aria-label="Leave starts"
                    value={l.start}
                    onChange={(e) => setForm((f) => ({ ...f, leave: f.leave.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) }))}
                  />
                  <span className="text-sm text-muted-foreground">to</span>
                  <Input
                    type="date"
                    aria-label="Leave ends"
                    value={l.end}
                    onChange={(e) => setForm((f) => ({ ...f, leave: f.leave.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) }))}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0"
                    aria-label="Remove leave"
                    onClick={() => setForm((f) => ({ ...f, leave: f.leave.filter((_, j) => j !== i) }))}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
              <Button
                variant="outline"
                size="default"
                className="h-8"
                onClick={() => setForm((f) => ({ ...f, leave: [...f.leave, { start: "", end: "" }] }))}
              >
                <Plus /> Add leave
              </Button>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <Label htmlFor="allocatable">Takes positions (has a lane on the board)</Label>
              <Switch id="allocatable" checked={form.allocatable} onCheckedChange={(v) => setForm((f) => ({ ...f, allocatable: v }))} />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <Label htmlFor="can-allocate">Can allocate positions</Label>
                {editing && (editing.role === "admin" || editing.role === "super_admin") && (
                  <p className="text-xs text-muted-foreground">Admins can always allocate.</p>
                )}
              </div>
              <Switch
                id="can-allocate"
                checked={form.canAllocate}
                disabled={!!editing && (editing.role === "admin" || editing.role === "super_admin")}
                onCheckedChange={(v) => setForm((f) => ({ ...f, canAllocate: v }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="default" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button size="default" onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
