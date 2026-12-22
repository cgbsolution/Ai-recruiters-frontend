"use client";

/**
 * Week plan: people by day, with the hours each plans on each position.
 *
 * Drag a block to another day or person (or use its menu, or the keyboard:
 * focus it, space, arrows, space). Allocators plan anyone's time; the owner of
 * a position plans the time on it. Leave days are shaded and have no capacity.
 * Changes show at once and roll back if the server refuses; going over
 * capacity, or moving time to someone not on the position, asks first.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { CalendarDays, ChevronLeft, ChevronRight, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  ACTIVITIES,
  ACTIVITY_LABELS,
  type Activity,
  type PlanBlock,
  type PlanPerson,
  type WeekPlan as Plan,
  addDays,
  dayLabel,
  errorCode,
  errorDetail,
  errorMessage,
  hours,
  isoDay,
  mondayOf,
  opsGet,
  opsPost,
  opsPut,
} from "@/lib/ops";
import { boxKeyboardCoordinates, pointerFirst } from "./dnd";

const REFRESH_MS = 20_000;

type Editing = {
  blockId: number | null; // null: a new block
  userId: number;
  assignmentId: number | null;
  date: string;
  activity: Activity;
  hours: string;
  note: string;
};

type Pending =
  | { kind: "capacity"; message: string; retry: () => void }
  | { kind: "support"; message: string; retry: () => void };

const cellId = (userId: number, date: string) => `cell:${userId}:${date}`;

export default function WeekPlan({ onOpenPosition }: { onOpenPosition?: (ref: string) => void }) {
  const [week, setWeek] = useState(() => mondayOf(isoDay(new Date())));
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showWeekend, setShowWeekend] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState<Pending | null>(null);

  const planRef = useRef<Plan | null>(null);
  planRef.current = plan;
  const generation = useRef(0);
  const dragging = useRef(false);
  const pending = useRef(0);

  const load = useCallback(
    async (quiet = false) => {
      const gen = ++generation.current;
      if (!quiet) setRefreshing(true);
      try {
        const fresh = await opsGet<Plan>(`/plan?week=${week}`);
        if (gen !== generation.current || dragging.current || pending.current > 0) return;
        setPlan(fresh);
        setError(null);
      } catch (e) {
        if (gen === generation.current) setError(errorMessage(e));
      } finally {
        if (gen === generation.current) setRefreshing(false);
      }
    },
    [week],
  );

  useEffect(() => {
    setPlan(null);
    void load();
  }, [load]);

  // Refresh every 20 s while the tab is visible and nothing is being dragged.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible" && !dragging.current && pending.current === 0) void load(true);
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const days = useMemo(() => {
    if (!plan) return [];
    const hasWeekend = plan.blocks.some((b) => plan.days.indexOf(b.work_date) >= 5);
    return showWeekend || hasWeekend ? plan.days : plan.days.slice(0, 5);
  }, [plan, showWeekend]);

  const blocksIn = useMemo(() => {
    const map = new Map<string, PlanBlock[]>();
    for (const b of plan?.blocks ?? []) {
      const k = cellId(b.user_id, b.work_date);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(b);
    }
    return map;
  }, [plan]);

  const canAllocate = !!plan?.me.can_allocate;

  /** Run a write that answers with the whole week plan. Shows `optimistic`
   *  now; on failure goes back, then asks about capacity / support. */
  const write = useCallback(
    async (optimistic: ((p: Plan) => Plan) | null, call: () => Promise<Plan>, retry?: (extra: Record<string, boolean>) => void) => {
      const before = planRef.current;
      generation.current++;
      pending.current++;
      if (optimistic && before) setPlan(optimistic(before));
      try {
        const fresh = await call();
        if (fresh.week.start === week) setPlan(fresh);
        return true;
      } catch (e) {
        if (before) setPlan(before);
        const code = errorCode(e);
        if (code === "over_capacity" && retry) {
          setAsk({ kind: "capacity", message: errorMessage(e), retry: () => retry({ confirm_over_capacity: true }) });
        } else if (code === "not_on_position" && retry && canAllocate) {
          const who = errorDetail(e).person?.name ?? "This person";
          setAsk({
            kind: "support",
            message: `${who} isn't on this position. Add them as support and move the time to them?`,
            retry: () => retry({ add_support: true }),
          });
        } else {
          toast.error(errorMessage(e));
        }
        return false;
      } finally {
        pending.current--;
      }
    },
    [week, canAllocate],
  );

  // ── Moving a block ────────────────────────────────────────────────────────

  const moveBlock = useCallback(
    (block: PlanBlock, userId: number, date: string, extra: Record<string, boolean> = {}) => {
      if (block.user_id === userId && block.work_date === date) return;
      const person = planRef.current?.people.find((p) => p.user_id === userId);
      void write(
        (p) => ({
          ...p,
          blocks: p.blocks.map((b) => (b.id === block.id ? { ...b, user_id: userId, work_date: date } : b)),
        }),
        () => opsPost<Plan>(`/plan-blocks/${block.id}/move`, { work_date: date, user_id: userId, ...extra }),
        (more) => moveBlock(block, userId, date, { ...extra, ...more }),
      ).then((ok) => {
        if (ok) toast.success(`${hours(block.minutes)} of ${ACTIVITY_LABELS[block.activity].toLowerCase()} moved to ${person?.name ?? "them"}, ${dayLabel(date)}`);
      });
    },
    [write],
  );

  // ── Saving one assignment's week ──────────────────────────────────────────

  const saveAssignment = useCallback(
    async (
      assignmentId: number,
      blocks: { work_date: string; minutes: number; activity: Activity; note: string | null }[],
      extra: Record<string, boolean> = {},
      onSaved?: () => void,
    ): Promise<boolean> => {
      const p = planRef.current;
      if (!p) return false;
      const ok = await write(
        null,
        () => opsPut<Plan>(`/assignments/${assignmentId}/plan`, { week_start: p.week.start, blocks, ...extra }),
        // Confirmed after a capacity question: same save, and the same follow-up.
        (more) => void saveAssignment(assignmentId, blocks, { ...extra, ...more }, onSaved),
      );
      if (ok) onSaved?.();
      return ok;
    },
    [write],
  );

  const blocksOf = (assignmentId: number, without?: number) =>
    (planRef.current?.blocks ?? [])
      .filter((b) => b.assignment_id === assignmentId && b.id !== without)
      .map((b) => ({ work_date: b.work_date, minutes: b.minutes, activity: b.activity, note: b.note }));

  const remove = (block: PlanBlock) => {
    const previous = blocksOf(block.assignment_id);
    void saveAssignment(block.assignment_id, blocksOf(block.assignment_id, block.id)).then((ok) => {
      if (ok)
        toast.success("Planned time removed", {
          action: { label: "Undo", onClick: () => void saveAssignment(block.assignment_id, previous, { confirm_over_capacity: true }) },
        });
    });
  };

  const submitEditing = async () => {
    if (!editing || editing.assignmentId == null) return;
    const minutes = Math.round(Number(editing.hours) * 60);
    if (!Number.isFinite(minutes) || minutes < 15 || minutes > 720) {
      toast.error("Plan between 0.25 and 12 hours.");
      return;
    }
    const others = blocksOf(editing.assignmentId, editing.blockId ?? undefined);
    const twin = others.find((b) => b.work_date === editing.date && b.activity === editing.activity);
    const next = twin
      ? others.map((b) => (b === twin ? { ...b, minutes: Math.min(720, b.minutes + minutes) } : b))
      : [...others, { work_date: editing.date, minutes, activity: editing.activity, note: editing.note.trim() || null }];
    setSaving(true);
    // Closes the dialog on success, also when it succeeds after a capacity question.
    await saveAssignment(editing.assignmentId, next, {}, () => setEditing(null));
    setSaving(false);
  };

  // ── Drag and drop ─────────────────────────────────────────────────────────

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: boxKeyboardCoordinates }),
  );

  const blockById = (id: string | number) => planRef.current?.blocks.find((b) => `block:${b.id}` === String(id));
  const cellName = (id: string | number | undefined) => {
    if (id == null) return "nowhere";
    const [, uid, date] = String(id).split(":");
    const person = planRef.current?.people.find((p) => String(p.user_id) === uid);
    return `${person?.name ?? "someone"}, ${dayLabel(date, { weekday: "long", day: "numeric", month: "short" })}`;
  };
  const blockName = (id: string | number) => {
    const b = blockById(id);
    return b ? `${hours(b.minutes)} of ${ACTIVITY_LABELS[b.activity].toLowerCase()} on ${b.title}` : "planned time";
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${blockName(active.id)}.`,
    onDragOver: ({ active, over }) => `${blockName(active.id)} is over ${cellName(over?.id)}.`,
    onDragEnd: ({ active, over }) => `${blockName(active.id)} dropped on ${cellName(over?.id)}.`,
    onDragCancel: ({ active }) => `Moving ${blockName(active.id)} was cancelled.`,
  };

  const onDragStart = (e: DragStartEvent) => {
    dragging.current = true;
    generation.current++;
    setActiveId(blockById(e.active.id)?.id ?? null);
  };
  const endDrag = () => {
    dragging.current = false;
    setActiveId(null);
  };
  const onDragEnd = (e: DragEndEvent) => {
    endDrag();
    const block = blockById(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    if (!block || !over?.startsWith("cell:")) return;
    const [, uid, date] = over.split(":");
    moveBlock(block, Number(uid), date);
  };

  // ── Rendering ─────────────────────────────────────────────────────────────

  const today = plan?.today;
  const activeBlock = activeId != null ? plan?.blocks.find((b) => b.id === activeId) : undefined;
  const editablePeople = (block: PlanBlock) =>
    (plan?.people ?? []).filter((p) => p.user_id !== block.user_id && (canAllocate || p.assignments.some((a) => a.job_ref === block.job_ref)));

  const openNew = (person: PlanPerson, date: string) => {
    const first = person.assignments.find((a) => a.can_edit);
    if (!first) return;
    setEditing({ blockId: null, userId: person.user_id, assignmentId: first.assignment_id, date, activity: "sourcing", hours: "2", note: "" });
  };
  const openEdit = (b: PlanBlock) =>
    setEditing({
      blockId: b.id,
      userId: b.user_id,
      assignmentId: b.assignment_id,
      date: b.work_date,
      activity: b.activity,
      hours: String(Math.round((b.minutes / 60) * 100) / 100),
      note: b.note ?? "",
    });

  const weekText = plan
    ? `${dayLabel(plan.week.start, { day: "numeric", month: "short" })} – ${dayLabel(plan.week.end, { day: "numeric", month: "short", year: "numeric" })}`
    : "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-md border p-0.5" role="group" aria-label="Week">
          <Button variant="ghost" size="icon" className="size-8" aria-label="Previous week" onClick={() => setWeek((w) => addDays(w, -7))}>
            <ChevronLeft />
          </Button>
          <Button variant="ghost" className="h-8 px-2.5" onClick={() => setWeek(mondayOf(isoDay(new Date())))}>
            This week
          </Button>
          <Button variant="ghost" size="icon" className="size-8" aria-label="Next week" onClick={() => setWeek((w) => addDays(w, 7))}>
            <ChevronRight />
          </Button>
        </div>
        <span className="inline-flex items-center gap-1.5 text-sm font-medium" aria-live="polite">
          <CalendarDays className="size-4 text-muted-foreground" />
          {weekText}
        </span>
        <div className="ml-auto flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Switch id="plan-weekend" checked={showWeekend} onCheckedChange={setShowWeekend} />
            <Label htmlFor="plan-weekend" className="text-sm font-normal">
              Weekend
            </Label>
          </div>
          <Button variant="outline" size="icon" className="size-8" aria-label="Refresh" onClick={() => void load()} disabled={refreshing}>
            <RefreshCw className={cn(refreshing && "animate-spin")} />
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>The week plan could not load</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {!plan && !error && <Skeleton className="h-80 w-full rounded-xl" />}

      {plan && plan.people.length === 0 && (
        <Alert>
          <UsersRound className="size-4" />
          <AlertTitle>No one is taking positions</AlertTitle>
          <AlertDescription>People who take positions appear here. An admin can change who does in Setup → Team.</AlertDescription>
        </Alert>
      )}

      {plan && plan.people.length > 0 && (
        <DndContext
          sensors={sensors}
          collisionDetection={pointerFirst}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={endDrag}
          accessibility={{
            announcements,
            screenReaderInstructions: {
              draggable:
                "To move planned time, focus it and press space or enter. Use the arrow keys to pick a day or person, space or enter to drop it, or escape to cancel. The block's menu can move it too.",
            },
          }}
        >
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[720px] border-collapse text-sm" aria-label={`Week plan, ${weekText}`}>
              <thead>
                <tr className="border-b bg-muted/40">
                  <th scope="col" className="sticky left-0 z-10 w-44 bg-muted px-3 py-2 text-left font-medium">
                    Person
                  </th>
                  {days.map((d) => (
                    <th
                      key={d}
                      scope="col"
                      className={cn("px-2 py-2 text-left font-medium", d === today && "text-brand-600 dark:text-brand-300")}
                      aria-current={d === today ? "date" : undefined}
                    >
                      {dayLabel(d)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {plan.people.map((person) => {
                  const fill = person.available_minutes > 0 ? Math.min(100, Math.round((person.planned_minutes / person.available_minutes) * 100)) : 100;
                  const canAdd = person.assignments.some((a) => a.can_edit);
                  return (
                    <tr key={person.user_id} className="border-b last:border-b-0 align-top">
                      <th scope="row" className="sticky left-0 z-10 w-44 bg-background px-3 py-2 text-left font-normal">
                        <div className="truncate font-medium">{person.name}</div>
                        <Progress
                          value={fill}
                          aria-label={`${person.name}: ${hours(person.planned_minutes)} planned of ${hours(person.available_minutes)} this week`}
                          className={cn("mt-1.5 h-1.5", person.over_capacity && "[&>div]:bg-red-500")}
                        />
                        <div className={cn("mt-1 text-[11px] text-muted-foreground", person.over_capacity && "text-red-600 dark:text-red-400")}>
                          {hours(person.planned_minutes)} of {hours(person.available_minutes)}
                          {person.over_capacity && " · over"}
                        </div>
                      </th>
                      {days.map((d) => {
                        const day = person.days.find((x) => x.date === d);
                        return (
                          <PlanCell
                            key={d}
                            id={cellId(person.user_id, d)}
                            label={`${person.name}, ${dayLabel(d, { weekday: "long", day: "numeric", month: "short" })}`}
                            onLeave={!!day?.on_leave}
                            planned={day?.planned_minutes ?? 0}
                            available={day?.available_minutes ?? 0}
                            onAdd={canAdd ? () => openNew(person, d) : undefined}
                          >
                            {(blocksIn.get(cellId(person.user_id, d)) ?? []).map((b) => (
                              <DraggableBlock key={b.id} block={b} disabled={!b.can_edit}>
                                <BlockChip
                                  block={b}
                                  dragging={b.id === activeId}
                                  days={days}
                                  people={editablePeople(b)}
                                  onMove={(uid, date) => moveBlock(b, uid, date)}
                                  onEdit={() => openEdit(b)}
                                  onRemove={() => remove(b)}
                                  onOpenPosition={onOpenPosition}
                                />
                              </DraggableBlock>
                            ))}
                          </PlanCell>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DragOverlay dropAnimation={null}>{activeBlock ? <BlockChip block={activeBlock} overlay /> : null}</DragOverlay>
        </DndContext>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing?.blockId ? "Change planned time" : "Plan time"}</DialogTitle>
            <DialogDescription>
              {plan?.people.find((p) => p.user_id === editing?.userId)?.name ?? ""}: time on one position, one day and one activity.
            </DialogDescription>
          </DialogHeader>
          {editing && plan && (
            <div className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="plan-position">Position</Label>
                <Select
                  value={editing.assignmentId != null ? String(editing.assignmentId) : undefined}
                  onValueChange={(v) => setEditing({ ...editing, assignmentId: Number(v) })}
                  disabled={editing.blockId != null}
                >
                  <SelectTrigger id="plan-position" className="w-full">
                    <SelectValue placeholder="Choose a position" />
                  </SelectTrigger>
                  <SelectContent>
                    {(plan.people.find((p) => p.user_id === editing.userId)?.assignments ?? [])
                      .filter((a) => a.can_edit)
                      .map((a) => (
                        <SelectItem key={a.assignment_id} value={String(a.assignment_id)}>
                          {a.title}
                          {a.client ? ` · ${a.client}` : ""}
                          {a.role === "support" ? " (support)" : ""}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="plan-day">Day</Label>
                  <Select value={editing.date} onValueChange={(v) => setEditing({ ...editing, date: v })}>
                    <SelectTrigger id="plan-day" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {plan.days.map((d) => (
                        <SelectItem key={d} value={d}>
                          {dayLabel(d, { weekday: "long", day: "numeric", month: "short" })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="plan-activity">Activity</Label>
                  <Select value={editing.activity} onValueChange={(v) => setEditing({ ...editing, activity: v as Activity })}>
                    <SelectTrigger id="plan-activity" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ACTIVITIES.map((a) => (
                        <SelectItem key={a} value={a}>
                          {ACTIVITY_LABELS[a]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="plan-hours">Hours</Label>
                <Input
                  id="plan-hours"
                  type="number"
                  inputMode="decimal"
                  min={0.25}
                  max={12}
                  step={0.25}
                  value={editing.hours}
                  onChange={(e) => setEditing({ ...editing, hours: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="plan-note">Note (optional)</Label>
                <Textarea id="plan-note" maxLength={300} rows={2} value={editing.note} onChange={(e) => setEditing({ ...editing, note: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={() => void submitEditing()} disabled={saving || editing?.assignmentId == null}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!ask}
        onOpenChange={(o) => !o && setAsk(null)}
        title={ask?.kind === "support" ? "Add them to the position?" : "Over capacity that week"}
        description={ask?.message ?? ""}
        confirmLabel={ask?.kind === "support" ? "Add and move" : "Plan anyway"}
        variant="warning"
        onConfirm={() => {
          const go = ask?.retry;
          setAsk(null);
          go?.();
        }}
      />
    </div>
  );
}

// ── Pieces ──────────────────────────────────────────────────────────────────

function PlanCell({
  id,
  label,
  onLeave,
  planned,
  available,
  onAdd,
  children,
}: {
  id: string;
  label: string;
  onLeave: boolean;
  planned: number;
  available: number;
  onAdd?: () => void;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const over = available > 0 ? planned > available : planned > 0;
  return (
    <td
      ref={setNodeRef}
      aria-label={label}
      className={cn(
        "min-w-36 px-1.5 py-1.5 transition-colors",
        onLeave && "bg-muted/60",
        isOver && "bg-brand-50/70 outline-2 -outline-offset-2 outline-brand-400 dark:bg-brand-500/10",
      )}
    >
      <div className="mb-1 flex items-center justify-between gap-1 px-0.5 text-[11px] text-muted-foreground">
        {onLeave ? (
          <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
            On leave
          </Badge>
        ) : (
          <span className={cn("tabular-nums", over && "font-medium text-red-600 dark:text-red-400")}>
            {planned > 0 || available > 0 ? `${hours(planned)} / ${hours(available)}` : ""}
          </span>
        )}
        {onAdd && (
          <Button variant="ghost" size="icon" className="size-6 text-muted-foreground" aria-label={`Plan time: ${label}`} onClick={onAdd}>
            <Plus className="size-3.5" />
          </Button>
        )}
      </div>
      <div className="flex min-h-10 flex-col gap-1">{children}</div>
    </td>
  );
}

function DraggableBlock({ block, disabled, children }: { block: PlanBlock; disabled: boolean; children: React.ReactNode }) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: `block:${block.id}`, disabled });
  // A block you can't move gets no drag role: aria-disabled would make its menu read as disabled too.
  return (
    <div
      ref={setNodeRef}
      {...(disabled ? {} : attributes)}
      {...(disabled ? {} : listeners)}
      className="touch-manipulation rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
    >
      {children}
    </div>
  );
}

function BlockChip({
  block,
  overlay,
  dragging,
  days = [],
  people = [],
  onMove,
  onEdit,
  onRemove,
  onOpenPosition,
}: {
  block: PlanBlock;
  overlay?: boolean;
  dragging?: boolean;
  days?: string[];
  people?: PlanPerson[];
  onMove?: (userId: number, date: string) => void;
  onEdit?: () => void;
  onRemove?: () => void;
  onOpenPosition?: (ref: string) => void;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-1 rounded-md border bg-background px-2 py-1.5 shadow-xs",
        block.role === "support" && "border-dashed",
        dragging && "opacity-40",
        overlay && "w-44 shadow-lg ring-2 ring-brand-500/40",
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-medium" title={block.title}>
          {block.title}
        </div>
        <div className="text-[11px] text-muted-foreground">
          {ACTIVITY_LABELS[block.activity]} · <span className="tabular-nums">{hours(block.minutes)}</span>
        </div>
        {block.note && <div className="truncate text-[11px] italic text-muted-foreground" title={block.note}>{block.note}</div>}
      </div>
      {!overlay && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="-mr-1 -mt-0.5 size-6 shrink-0 text-muted-foreground"
              aria-label={`Actions for ${ACTIVITY_LABELS[block.activity]} on ${block.title}, ${dayLabel(block.work_date)}`}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
            >
              <MoreHorizontal className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {onOpenPosition && <DropdownMenuItem onSelect={() => onOpenPosition(block.job_ref)}>Open position</DropdownMenuItem>}
            {block.can_edit && (
              <>
                <DropdownMenuItem onSelect={() => onEdit?.()}>
                  <Pencil /> Change
                </DropdownMenuItem>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <CalendarDays className="size-4" /> Move to day
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="w-52">
                    {days
                      .filter((d) => d !== block.work_date)
                      .map((d) => (
                        <DropdownMenuItem key={d} onSelect={() => onMove?.(block.user_id, d)}>
                          {dayLabel(d, { weekday: "long", day: "numeric", month: "short" })}
                        </DropdownMenuItem>
                      ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <UsersRound className="size-4" /> Move to person
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-72 w-52 overflow-y-auto">
                    {people.length === 0 && <DropdownMenuLabel>No one else is on this position</DropdownMenuLabel>}
                    {people.map((p) => (
                      <DropdownMenuItem key={p.user_id} onSelect={() => onMove?.(p.user_id, block.work_date)}>
                        {p.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => onRemove?.()}>
                  <Trash2 /> Remove
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
