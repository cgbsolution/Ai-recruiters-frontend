"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  Briefcase,
  Building2,
  CalendarClock,
  FileText,
  Loader2,
  LogOut,
  MapPin,
  Pencil,
  Phone,
  PlayCircle,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "@/lib/api";
import {
  clearPortalSession,
  formatDay,
  formatInterviewTime,
  getPortalSession,
  loadDashboard,
  RESUME_ACCEPT,
  resumeFileProblem,
  updateContact,
  uploadResume,
  type PortalApplication,
  type PortalDashboard,
} from "@/lib/candidatePortal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function signOut() {
  clearPortalSession();
  window.location.href = "/candidate/signin";
}

/** A 401 from the portal means the sign-in expired: back to sign-in. */
function handleError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status === 401) {
    signOut();
    return "Your sign-in has expired.";
  }
  return err instanceof ApiError ? err.detail : fallback;
}

const STATUS_STYLE: Record<string, string> = {
  Hired: "bg-green-50 text-green-700 border-green-200",
  Selected: "bg-green-50 text-green-700 border-green-200",
  "Offer stage": "bg-amber-50 text-amber-700 border-amber-200",
  Interviewing: "bg-blue-50 text-blue-700 border-blue-200",
  Closed: "bg-gray-100 text-gray-600 border-gray-200",
};

function ContactCard({ data, onSaved }: { data: PortalDashboard; onSaved: (d: PortalDashboard) => void }) {
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState(data.phone ?? "");
  const [location, setLocation] = useState(data.location ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = () => {
    setPhone(data.phone ?? "");
    setLocation(data.location ?? "");
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const body: { phone?: string; location?: string } = {};
    if (phone.trim() !== (data.phone ?? "").trim()) body.phone = phone.trim();
    if (location.trim() !== (data.location ?? "").trim()) body.location = location.trim();
    if (!body.phone && body.phone !== undefined) return setError("Enter your phone number.");
    if (!body.location && body.location !== undefined) return setError("Enter your city or location.");
    if (Object.keys(body).length === 0) return setEditing(false);
    setSaving(true);
    setError(null);
    try {
      onSaved(await updateContact(body));
      setEditing(false);
      toast.success("Your details were updated on every application.");
    } catch (err) {
      setError(handleError(err, "We couldn't save that. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>
          <h2 className="text-base font-semibold text-gray-900">Your details</h2>
        </CardTitle>
        {!editing && (
          <Button type="button" variant="outline" size="sm" onClick={start}>
            <Pencil /> Edit
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {editing ? (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!saving) void save();
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="portal-phone">Phone</Label>
              <Input
                id="portal-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                maxLength={24}
                // Digits, spaces, + ( ) and - only, as typed or pasted.
                onChange={(e) => setPhone(e.target.value.replace(/[^0-9+()\-\s]/g, ""))}
                placeholder="+91 98765 43210"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="portal-location">City / location</Label>
              <Input
                id="portal-location"
                autoComplete="address-level2"
                value={location}
                maxLength={120}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Pune, Maharashtra"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-600 sm:col-span-2">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" disabled={saving} className="bg-brand-500 hover:bg-brand-600 text-white">
                {saving && <Loader2 className="animate-spin" />} Save
              </Button>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
            <p className="text-xs text-gray-500 sm:col-span-2">
              Saved on every application below, so each company sees your new details.
            </p>
          </form>
        ) : (
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-gray-500">Name</dt>
            <dd className="text-gray-900">{data.name || "—"}</dd>
            <dt className="text-gray-500">Email</dt>
            <dd className="break-all text-gray-900">{data.email}</dd>
            <dt className="flex items-center gap-1.5 text-gray-500">
              <Phone className="h-3.5 w-3.5" /> Phone
            </dt>
            <dd className="text-gray-900">{data.phone || "Not given yet"}</dd>
            <dt className="flex items-center gap-1.5 text-gray-500">
              <MapPin className="h-3.5 w-3.5" /> Location
            </dt>
            <dd className="text-gray-900">{data.location || "Not given yet"}</dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function ApplicationCard({ app, onChanged }: { app: PortalApplication; onChanged: (a: PortalApplication) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    const problem = resumeFileProblem(file);
    if (problem) return setError(problem);
    setUploading(true);
    setError(null);
    try {
      onChanged(await uploadResume(app.ref, file));
      toast.success(`Your new resume was sent to ${app.company ?? "the company"}.`);
    } catch (err) {
      setError(handleError(err, "We couldn't upload that file. Please try again."));
    } finally {
      setUploading(false);
    }
  };

  const { interview } = app;
  return (
    <Card className="gap-3">
      <CardHeader className="gap-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="min-w-0">
            <h3 className="text-base font-semibold text-gray-900 break-words">{app.job_title}</h3>
          </CardTitle>
          <Badge variant="outline" className={STATUS_STYLE[app.status] ?? "bg-gray-50 text-gray-700 border-gray-200"}>
            {app.status}
          </Badge>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
          {app.company && (
            <span className="flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5" /> {app.company}
            </span>
          )}
          {app.job_location && (
            <span className="flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" /> {app.job_location}
            </span>
          )}
          {app.applied_at && <span>Applied {formatDay(app.applied_at)}</span>}
        </div>
        {app.candidate_id && (
          <p className="text-xs text-gray-500">
            Candidate ID <span className="font-mono font-medium text-gray-700">{app.candidate_id}</span>
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-col gap-3 rounded-lg bg-gray-50 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 text-sm">
            <p className="flex items-center gap-1.5 font-medium text-gray-900">
              <CalendarClock className="h-4 w-4 text-gray-500" /> Interview: {interview.label}
            </p>
            {interview.at && (
              <p className="mt-0.5 text-gray-600">{formatInterviewTime(interview.at, interview.timezone)}</p>
            )}
          </div>
          {interview.join_url && (
            <Button asChild className="shrink-0 bg-brand-500 hover:bg-brand-600 text-white">
              <a href={interview.join_url}>
                <PlayCircle /> Start interview
              </a>
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-sm text-gray-600">
            <FileText className="h-4 w-4 text-gray-500" />
            {app.resume_on_file ? "Resume on file" : "No resume on file yet"}
          </p>
          {app.can_update_resume && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept={RESUME_ACCEPT}
                className="hidden"
                aria-label={`Upload a newer resume for ${app.job_title}`}
                onChange={(e) => void pick(e.target.files?.[0])}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
                {uploading ? "Uploading…" : app.resume_on_file ? "Upload a newer resume" : "Upload resume"}
              </Button>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export default function CandidateDashboard() {
  const [data, setData] = useState<PortalDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    loadDashboard()
      .then(setData)
      .catch((err) => setError(handleError(err, "We couldn't load your applications. Please try again.")));
  }, []);

  useEffect(() => {
    if (!getPortalSession()) {
      window.location.replace("/candidate/signin");
      return;
    }
    load();
  }, [load]);

  const replaceApplication = (next: PortalApplication) =>
    setData((current) =>
      current && { ...current, applications: current.applications.map((a) => (a.ref === next.ref ? next : a)) },
    );

  return (
    <main className="mx-auto max-w-3xl px-4 py-6 sm:py-10">
      <header className="mb-6 flex items-center justify-between gap-3">
        <Image src="/images/logo/ai.svg" alt="AnytimeHire" width={154} height={32} className="h-8 w-auto" />
        <Button type="button" variant="outline" size="sm" onClick={signOut}>
          <LogOut /> Sign out
        </Button>
      </header>

      {!data && !error && (
        <div className="flex justify-center py-20 text-gray-400">
          <Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" />
        </div>
      )}
      {error && !data && (
        <Card>
          <CardContent className="space-y-3 py-6 text-sm">
            <p role="alert" className="text-red-600">
              {error}
            </p>
            <Button type="button" variant="outline" onClick={load}>
              Try again
            </Button>
          </CardContent>
        </Card>
      )}

      {data && (
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
              {data.name ? `Hi ${data.name.split(" ")[0]}` : "Your applications"}
            </h1>
            <p className="mt-1 text-sm text-gray-600">Where each of your applications stands, and your interviews.</p>
          </div>

          <ContactCard data={data} onSaved={setData} />

          <section className="space-y-3" aria-labelledby="applications-heading">
            <h2 id="applications-heading" className="flex items-center gap-2 text-base font-semibold text-gray-900">
              <Briefcase className="h-4 w-4" /> Applications ({data.applications.length})
            </h2>
            {data.applications.length === 0 ? (
              <Card>
                <CardContent className="py-6 text-sm text-gray-600">
                  There are no applications under {data.email} any more.
                </CardContent>
              </Card>
            ) : (
              data.applications.map((app) => (
                <ApplicationCard key={app.ref} app={app} onChanged={replaceApplication} />
              ))
            )}
          </section>
        </div>
      )}
    </main>
  );
}
