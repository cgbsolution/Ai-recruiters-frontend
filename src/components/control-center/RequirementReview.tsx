"use client";

import React, { useEffect, useState } from "react";
import { Paperclip, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import ClientPicker, { type ClientOption } from "@/components/form/ClientPicker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { type IntakeMail, type RequirementDetail, MISSING_LABELS, when } from "@/lib/intake";
import { errorMessage, opsGet, opsPost } from "@/lib/ops";

const split = (text: string, by: RegExp) =>
  text
    .split(by)
    .map((s) => s.trim())
    .filter(Boolean);

function MailView({ mail }: { mail: IntakeMail }) {
  return (
    <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-sm">
      <p className="font-medium">{mail.subject || "(no subject)"}</p>
      <p className="break-words text-xs text-muted-foreground">
        From {mail.from_name ? `${mail.from_name} <${mail.from_address}>` : mail.from_address} · {when(mail.received_at)}
        {mail.original_from && <> · forwarded, first sent by {mail.original_from}</>}
      </p>
      <p className="whitespace-pre-wrap break-words">{mail.body_text || "(no text)"}</p>
      {mail.attachments.map((a) => (
        <p key={a.name} className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Paperclip className="mt-0.5 size-3 shrink-0" />
          <span className="break-all">
            {a.name}: {a.note ?? "read"}
          </span>
        </p>
      ))}
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** The email on one side, the job it would become on the other. */
export default function RequirementReview({ id, onClose, onDecided }: { id: number; onClose: () => void; onDecided: () => void }) {
  const [r, setR] = useState<RequirementDetail | null>(null);
  const [client, setClient] = useState<ClientOption | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [f, setF] = useState({
    title: "", department: "", location: "", jobType: "Full-time", openings: "1", min: "", max: "",
    skills: "", nice: "", duties: "", deadline: "",
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    let current = true;
    opsGet<RequirementDetail>(`/intake/requirements/${id}`)
      .then((d) => {
        if (!current) return;
        const p = d.extracted;
        setR(d);
        setClient(d.client_id ? { id: d.client_id, name: d.client_name ?? "" } : null);
        setF({
          title: p.title,
          department: p.department,
          location: p.location,
          jobType: p.job_type || "Full-time",
          openings: String(p.openings ?? 1),
          min: p.experience_min?.toString() ?? "",
          max: p.experience_max?.toString() ?? "",
          skills: p.skills.join(", "),
          nice: p.nice_to_have.join(", "),
          duties: p.responsibilities.join("\n"),
          deadline: p.deadline,
        });
      })
      .catch((e) => {
        toast.error(errorMessage(e));
        onClose();
      });
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const skills = split(f.skills, /[,\n]/);
  const problem = !f.title.trim()
    ? "Add a job title."
    : !f.location.trim()
      ? "Add a location."
      : skills.length === 0
        ? "Add at least one skill."
        : f.min === "" || f.max === ""
          ? "Fill in the experience range."
          : Number(f.max) < Number(f.min)
            ? "The experience range ends before it starts."
            : null;

  async function send(action: () => Promise<string>) {
    setBusy(true);
    try {
      toast.success(await action());
      onDecided();
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  }

  const approve = () =>
    send(async () => {
      const out = await opsPost<{ title: string }>(`/intake/requirements/${id}/approve`, {
        title: f.title,
        department: f.department,
        location: f.location,
        client_id: client?.id ?? null,
        job_type: f.jobType,
        openings: Number(f.openings),
        experience_min: Number(f.min),
        experience_max: Number(f.max),
        skills,
        nice_to_have: split(f.nice, /[,\n]/),
        responsibilities: split(f.duties, /\n/),
        deadline: f.deadline || null,
      });
      return `${out.title} is open`;
    });

  const field = (key: keyof typeof f, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`req-${key}`}>{label}</Label>
      <Input id={`req-${key}`} value={f[key]} onChange={set(key)} {...props} />
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{r?.status === "review" ? "Review requirement" : (r?.extracted.title ?? "Requirement")}</DialogTitle>
          <DialogDescription>
            {r?.status === "review" ? "Check it against the email. Approving opens the job; no candidate is contacted." : "The original email."}
          </DialogDescription>
        </DialogHeader>
        {!r ? (
          <Skeleton className="h-72 w-full" />
        ) : (
          <div className={r.status === "review" ? "grid gap-5 lg:grid-cols-2" : ""}>
            <div className="space-y-3">
              {r.sender_verified === false && (
                <Note>Google could not confirm this email really came from {r.from_address}. Check with the client first.</Note>
              )}
              {r.client_source === "forwarded" && <Note>The client was taken from the forwarded text, not from the sender.</Note>}
              {r.duplicates.length > 0 && <Note>A job called “{r.duplicates[0].title}” is already open. Is this the same one?</Note>}
              <MailView mail={r.message} />
              {r.replies.map((m) => (
                <div key={m.id}>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">Later reply</p>
                  <MailView mail={m} />
                </div>
              ))}
            </div>
            {r.status === "review" && (
              <div className="space-y-3">
                {r.missing.length > 0 && <Note>Not in the email: {r.missing.map((m) => MISSING_LABELS[m] ?? m).join(", ")}.</Note>}
                {(r.extracted.budget || r.extracted.notes) && (
                  <div className="rounded-lg border p-3 text-sm">
                    {r.extracted.budget && <p>Budget: {r.extracted.budget}</p>}
                    {r.extracted.notes && <p className="whitespace-pre-wrap">Notes: {r.extracted.notes}</p>}
                  </div>
                )}
                {field("title", "Job title")}
                <div>
                  <Label htmlFor="req-client">Client</Label>
                  <ClientPicker id="req-client" value={client} onChange={setClient} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {field("location", "Location")}
                  {field("department", "Department")}
                  <div className="space-y-1">
                    <Label htmlFor="req-type">Job type</Label>
                    <Select value={f.jobType} onValueChange={(v) => setF((x) => ({ ...x, jobType: v }))}>
                      <SelectTrigger id="req-type" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {["Full-time", "Part-time", "Contract"].map((t) => (
                          <SelectItem key={t} value={t}>
                            {t}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {field("openings", "Openings", { type: "number", min: 1, max: 500 })}
                  {field("min", "Experience from (years)", { type: "number", min: 0, max: 50 })}
                  {field("max", "Experience to (years)", { type: "number", min: 0, max: 50 })}
                </div>
                {field("skills", "Required skills (separate with commas)")}
                {field("nice", "Nice to have (separate with commas)")}
                <div className="space-y-1">
                  <Label htmlFor="req-duties">Responsibilities (one per line)</Label>
                  <Textarea id="req-duties" rows={5} value={f.duties} onChange={set("duties")} />
                </div>
                {field("deadline", "Close by", { type: "date" })}
              </div>
            )}
          </div>
        )}
        {r?.status === "review" &&
          (rejecting ? (
            <DialogFooter className="items-center">
              <Input aria-label="Reason" placeholder="Reason (optional)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
              <Button variant="outline" size="default" disabled={busy} onClick={() => setRejecting(false)}>
                Back
              </Button>
              <Button
                variant="destructive"
                size="default"
                disabled={busy}
                onClick={() =>
                  void send(async () => {
                    await opsPost(`/intake/requirements/${id}/reject`, { reason });
                    return "Requirement rejected";
                  })
                }
              >
                Reject
              </Button>
            </DialogFooter>
          ) : (
            <DialogFooter className="items-center">
              {problem && <p className="mr-auto text-sm text-muted-foreground">{problem}</p>}
              <Button variant="outline" size="default" disabled={busy} onClick={() => setRejecting(true)}>
                Reject…
              </Button>
              <Button size="default" disabled={busy || !!problem} onClick={() => void approve()}>
                {busy ? "Opening…" : "Approve and open job"}
              </Button>
            </DialogFooter>
          ))}
      </DialogContent>
    </Dialog>
  );
}
