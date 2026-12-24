"use client";

import React, { useEffect, useState } from "react";
import { BarChart3, Building2, CalendarRange, Gauge, Inbox, KanbanSquare, LayoutGrid, Settings2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { type Switches, errorMessage, opsGet, setOpsOrg } from "@/lib/ops";
import Dashboard from "./Dashboard";
import IntakeTab from "./IntakeTab";
import OutputTab from "./OutputTab";
import SetupTab from "./SetupTab";
import WeekPlan from "./WeekPlan";
import Workboard from "./Workboard";

const ORG_KEY = "ops_platform_org";

export default function ControlCenter() {
  const { user } = useAuth();
  const platformAdmin = !!user && user.role === "super_admin" && user.organization_id == null;
  const [orgs, setOrgs] = useState<{ id: number; name: string }[]>([]);
  const [orgId, setOrgId] = useState<number | null>(null);
  const [switches, setSwitches] = useState<Switches | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState("dashboard");
  // A position to open on the workboard, asked for from another tab.
  const [openRequest, setOpenRequest] = useState<{ ref: string; n: number } | null>(null);

  // Which organization: your own, or (platform admins) the one picked here.
  useEffect(() => {
    if (!user) return;
    if (!platformAdmin) {
      setOpsOrg(null);
      setOrgId(user.organization_id);
      return;
    }
    api<{ id: number; name: string }[]>("/organizations/?is_active=true")
      .then((rows) => {
        setOrgs(rows);
        let saved: number | null = null;
        try {
          saved = Number(localStorage.getItem(ORG_KEY)) || null;
        } catch {
          /* storage unavailable */
        }
        const pick = rows.find((o) => o.id === saved)?.id ?? rows[0]?.id ?? null;
        setOpsOrg(pick);
        setOrgId(pick);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [user, platformAdmin]);

  useEffect(() => {
    if (orgId == null) return;
    setSwitches(null);
    opsGet<Switches>("/settings")
      .then((s) => {
        setSwitches(s);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [orgId]);

  const choose = (id: number) => {
    setOpsOrg(id);
    setOrgId(id);
    try {
      localStorage.setItem(ORG_KEY, String(id));
    } catch {
      /* storage unavailable */
    }
  };

  const isAdmin = !!switches?.me.is_admin;
  const canReviewMail = !!switches?.me.can_allocate;
  const boardOn = !!switches?.flags.ops_board;
  const openPosition = (ref: string) => {
    setOpenRequest((r) => ({ ref, n: (r?.n ?? 0) + 1 }));
    setTab("board");
  };
  const off = (
    <Alert>
      <AlertTitle>The Control Center is switched off</AlertTitle>
      <AlertDescription>{isAdmin ? "Switch the workboard on in Setup." : "Ask an admin to switch it on in Setup."}</AlertDescription>
    </Alert>
  );

  return (
    <div className="talent-ui space-y-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-brand-100 bg-brand-50 text-brand-600 shadow-xs dark:border-brand-500/25 dark:bg-brand-500/15 dark:text-brand-300">
            <LayoutGrid className="size-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">Control Center</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
              Every open position, who owns it, what is due, how the week is planned and what got done.
            </p>
          </div>
        </div>
        {platformAdmin && orgs.length > 0 && (
          <Select value={orgId != null ? String(orgId) : undefined} onValueChange={(v) => choose(Number(v))}>
            <SelectTrigger size="sm" aria-label="Organization" className="h-9 w-full sm:w-60">
              <Building2 className="size-4" />
              <SelectValue placeholder="Organization" />
            </SelectTrigger>
            <SelectContent align="end">
              {orgs.map((o) => (
                <SelectItem key={o.id} value={String(o.id)}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </header>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>The Control Center could not load</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {!switches && !error && (
        <div className="space-y-4" role="status" aria-label="Loading">
          <Skeleton className="h-10 w-72 rounded-lg" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      )}

      {switches && (
        <Tabs value={boardOn || !isAdmin ? tab : "setup"} onValueChange={setTab} className="gap-4">
          <div className="-mx-1 overflow-x-auto px-1 pb-1">
            <TabsList className="h-10 w-max">
              <TabsTrigger value="dashboard" className="flex-none gap-2 px-3" disabled={!boardOn}>
                <Gauge className="size-4" /> Dashboard
              </TabsTrigger>
              <TabsTrigger value="board" className="flex-none gap-2 px-3" disabled={!boardOn}>
                <KanbanSquare className="size-4" /> Workboard
              </TabsTrigger>
              <TabsTrigger value="plan" className="flex-none gap-2 px-3" disabled={!boardOn}>
                <CalendarRange className="size-4" /> Week plan
              </TabsTrigger>
              <TabsTrigger value="output" className="flex-none gap-2 px-3" disabled={!boardOn}>
                <BarChart3 className="size-4" /> Output
              </TabsTrigger>
              {canReviewMail && (
                <TabsTrigger value="intake" className="flex-none gap-2 px-3" disabled={!boardOn}>
                  <Inbox className="size-4" /> Email intake
                </TabsTrigger>
              )}
              {isAdmin && (
                <TabsTrigger value="setup" className="flex-none gap-2 px-3">
                  <Settings2 className="size-4" /> Setup
                </TabsTrigger>
              )}
            </TabsList>
          </div>
          <TabsContent value="dashboard">
            {boardOn ? <Dashboard key={orgId ?? "own"} onOpenPosition={openPosition} onShowOutput={() => setTab("output")} /> : off}
          </TabsContent>
          <TabsContent value="board">
            {boardOn ? <Workboard key={orgId ?? "own"} openRequest={openRequest} /> : off}
          </TabsContent>
          <TabsContent value="plan">{boardOn ? <WeekPlan key={orgId ?? "own"} onOpenPosition={openPosition} /> : off}</TabsContent>
          <TabsContent value="output">{boardOn ? <OutputTab key={orgId ?? "own"} onOpenPosition={openPosition} /> : off}</TabsContent>
          {canReviewMail && (
            <TabsContent value="intake">
              {boardOn ? <IntakeTab key={orgId ?? "own"} isAdmin={isAdmin} onOpenPosition={openPosition} /> : off}
            </TabsContent>
          )}
          {isAdmin && (
            <TabsContent value="setup">
              <SetupTab key={orgId ?? "own"} switches={switches} onSwitches={setSwitches} />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}
