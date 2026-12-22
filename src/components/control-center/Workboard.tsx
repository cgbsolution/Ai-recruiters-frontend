"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  closestCorners,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Columns3, Inbox, RefreshCw, Search, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  type Board,
  type Card,
  type Lane,
  type Stage,
  type Suggestions,
  STAGE_LABELS,
  STAGES,
  conflictCard,
  errorCode,
  errorMessage,
  hours,
  opsGet,
  opsPost,
  rankBetween,
} from "@/lib/ops";
import { type CardActions, PositionCardView } from "./PositionCard";
import PositionDrawer from "./PositionDrawer";

type View = "people" | "stages";
const VIEW_KEY = "ops_board_view";
const REFRESH_MS = 20_000;
const TRAY = "lane:none";

const byPriorityThenDue = (a: Card, b: Card) =>
  a.priority - b.priority ||
  (a.first_profiles_due_at ?? "9999").localeCompare(b.first_profiles_due_at ?? "9999") ||
  a.rank.localeCompare(b.rank);
const byRank = (a: Card, b: Card) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : a.id - b.id);

function fitClass(score: number) {
  if (score >= 70) return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300";
  if (score >= 40) return "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300";
  return "text-muted-foreground";
}

export default function Workboard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("people");
  const [showClosed, setShowClosed] = useState(false);
  const [q, setQ] = useState("");
  const [clientFilter, setClientFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [dueFilter, setDueFilter] = useState("all");
  const [activeRef, setActiveRef] = useState<string | null>(null);
  const [fit, setFit] = useState<Record<number, number> | null>(null);
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ card: Card; userId: number; message: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const cardsRef = useRef<Card[]>([]);
  cardsRef.current = cards;
  const pending = useRef(0);
  const dragging = useRef(false);
  const generation = useRef(0);
  const fitCache = useRef<Map<string, { at: number; scores: Record<number, number> }>>(new Map());

  const me = board?.me;
  const canAllocate = !!me?.can_allocate;
  const lanes = useMemo(() => board?.lanes ?? [], [board]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === "people" || saved === "stages") setView(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const chooseView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* storage unavailable */
    }
  };

  // ── Loading and refresh ───────────────────────────────────────────────────

  const load = useCallback(
    async (quiet = false) => {
      const gen = generation.current;
      if (!quiet) setRefreshing(true);
      try {
        const b = await opsGet<Board>(`/board${showClosed ? "?include_closed=true" : ""}`);
        // A drag or a save started while this was in flight: its optimistic state wins.
        if (gen !== generation.current || dragging.current || pending.current > 0) return;
        setBoard(b);
        setCards(b.cards);
        setError(null);
      } catch (e) {
        if (!quiet) setError(errorMessage(e));
      } finally {
        if (!quiet) setRefreshing(false);
      }
    },
    [showClosed],
  );

  useEffect(() => {
    load();
    const idle = () => document.visibilityState === "visible" && !dragging.current && pending.current === 0;
    const timer = window.setInterval(() => idle() && load(true), REFRESH_MS);
    const onVisible = () => idle() && load(true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const replaceCard = useCallback((fresh: Card) => {
    setCards((cs) => cs.map((c) => (c.ref === fresh.ref ? fresh : c)));
  }, []);

  const current = useCallback((ref: string) => cardsRef.current.find((c) => c.ref === ref), []);

  /** Optimistic write: apply `optimistic` now, send, then show the server's
   *  card. A 409 "stale" shows the fresh card the server sent back; anything
   *  else rolls the card back and rethrows. */
  const write = useCallback(
    async (ref: string, optimistic: (c: Card) => Card, call: (version: number) => Promise<Card>): Promise<Card> => {
      const before = current(ref);
      if (!before) throw new Error("This position is no longer on the board.");
      generation.current++;
      pending.current++;
      setCards((cs) => cs.map((c) => (c.ref === ref ? optimistic(c) : c)));
      try {
        const fresh = await call(before.version);
        replaceCard(fresh);
        return fresh;
      } catch (e) {
        const fresh = conflictCard(e);
        replaceCard(fresh ?? before);
        if (fresh) toast.warning(errorMessage(e));
        throw e;
      } finally {
        pending.current--;
        // Lane loads and counts changed: redraw them once things are quiet.
        if (pending.current === 0) window.setTimeout(() => !dragging.current && pending.current === 0 && load(true), 300);
      }
    },
    [current, replaceCard, load],
  );

  // ── Actions ───────────────────────────────────────────────────────────────

  const releaseRef = useRef<(card: Card, reason: string, undoable: boolean) => Promise<void>>(async () => {});

  const assign = useCallback(
    async (card: Card, userId: number, opts: { confirmed?: boolean; undoable?: boolean } = {}) => {
      const { confirmed = false, undoable = true } = opts;
      const lane = lanes.find((l) => l.user_id === userId);
      const previous = current(card.ref)?.owner ?? null;
      try {
        const fresh = await write(
          card.ref,
          (c) => ({ ...c, owner: { assignment_id: -1, user_id: userId, name: lane?.name ?? "…", target: c.target } }),
          (version) =>
            opsPost<Card>(`/jobs/${card.ref}/assign`, {
              user_id: userId,
              role: "owner",
              version,
              confirm_over_capacity: confirmed,
            }),
        );
        toast.success(`${fresh.title} → ${fresh.owner?.name ?? lane?.name}`, {
          action: undoable
            ? {
                label: "Undo",
                onClick: () => {
                  const latest = current(card.ref) ?? fresh;
                  if (previous) void assignRef.current(latest, previous.user_id, { confirmed: true, undoable: false });
                  else void releaseRef.current(latest, "Undo", false);
                },
              }
            : undefined,
        });
      } catch (e) {
        if (errorCode(e) === "over_capacity") setConfirm({ card, userId, message: errorMessage(e) });
        else if (!conflictCard(e)) toast.error(errorMessage(e));
      }
    },
    [lanes, current, write],
  );
  const assignRef = useRef(assign);
  assignRef.current = assign;

  const release = useCallback(
    async (card: Card, reason: string, undoable: boolean) => {
      const previous = current(card.ref)?.owner ?? null;
      try {
        const fresh = await write(
          card.ref,
          (c) => ({ ...c, owner: null, target: null }),
          (version) => opsPost<Card>(`/jobs/${card.ref}/release`, { reason, version }),
        );
        toast.success(`${fresh.title} is unallocated`, {
          action:
            undoable && previous
              ? {
                  label: "Undo",
                  onClick: () =>
                    void assignRef.current(current(card.ref) ?? fresh, previous.user_id, { confirmed: true, undoable: false }),
                }
              : undefined,
        });
      } catch (e) {
        if (!conflictCard(e)) toast.error(errorMessage(e));
      }
    },
    [current, write],
  );
  releaseRef.current = release;

  /** Column order for a stage, as the stage view shows it. */
  const column = useCallback(
    (stage: Stage, without?: string) =>
      cardsRef.current.filter((c) => c.stage === stage && c.ref !== without).sort(byRank),
    [],
  );

  const moveTo = useCallback(
    async (card: Card, stage: Stage, index: number) => {
      const col = column(stage, card.ref);
      const i = Math.max(0, Math.min(index, col.length));
      const after = col[i - 1] ?? null;
      const before = col[i] ?? null;
      try {
        await write(
          card.ref,
          (c) => ({ ...c, stage, rank: rankBetween(after?.rank ?? null, before?.rank ?? null) }),
          (version) =>
            opsPost<Card>(`/jobs/${card.ref}/move`, {
              stage,
              version,
              after: after?.ref ?? null,
              before: before?.ref ?? null,
            }),
        );
      } catch (e) {
        if (!conflictCard(e)) toast.error(errorMessage(e));
      }
    },
    [column, write],
  );

  const actions: CardActions = useMemo(
    () => ({
      open: (c) => setOpenRef(c.ref),
      assign: (c, userId) => void assignRef.current(c, userId),
      release: (c) => void releaseRef.current(c, "Moved back to unallocated", true),
      move: (c, stage) => void moveTo(c, stage, 0),
      nudge: (c, dir) => {
        const col = column(c.stage);
        const i = col.findIndex((x) => x.ref === c.ref);
        const target = i + dir;
        if (i < 0 || target < 0 || target >= col.length) return;
        void moveTo(c, c.stage, target);
      },
    }),
    [moveTo, column],
  );

  // ── Filtering and grouping ────────────────────────────────────────────────

  const shown = useMemo(() => {
    const text = q.trim().toLowerCase();
    return cards.filter((c) => {
      if (!showClosed && c.stage === "closed") return false;
      if (clientFilter === "none" ? c.client : clientFilter !== "all" && String(c.client?.id) !== clientFilter) return false;
      if (priorityFilter !== "all" && String(c.priority) !== priorityFilter) return false;
      if (dueFilter === "overdue" && c.due_state !== "overdue") return false;
      if (dueFilter === "48h" && c.due_state !== "overdue" && c.due_state !== "soon") return false;
      if (text && !`${c.title} ${c.location} ${c.client?.name ?? ""}`.toLowerCase().includes(text)) return false;
      return true;
    });
  }, [cards, q, clientFilter, priorityFilter, dueFilter, showClosed]);

  const byOwner = useMemo(() => {
    const groups = new Map<number | "none", Card[]>();
    for (const c of shown) {
      if (c.stage === "closed") continue;
      const key = c.owner?.user_id ?? "none";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(c);
    }
    groups.forEach((list) => list.sort(byPriorityThenDue));
    return groups;
  }, [shown]);

  const byStage = useMemo(() => {
    const groups = new Map<Stage, Card[]>();
    for (const s of STAGES) groups.set(s, []);
    for (const c of shown) groups.get(c.stage)?.push(c);
    groups.forEach((list) => list.sort(byRank));
    return groups;
  }, [shown]);

  // ── Drag and drop ─────────────────────────────────────────────────────────

  const mouse = useSensor(MouseSensor, { activationConstraint: { distance: 6 } });
  const touch = useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } });
  const laneKeys = useSensor(KeyboardSensor, { coordinateGetter: laneKeyboardCoordinates });
  const columnKeys = useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates });
  const peopleSensors = useSensors(mouse, touch, laneKeys);
  const stageSensors = useSensors(mouse, touch, columnKeys);

  const loadFit = useCallback(
    async (ref: string) => {
      if (!canAllocate) return;
      const hit = fitCache.current.get(ref);
      if (hit && Date.now() - hit.at < 60_000) {
        setFit(hit.scores);
        return;
      }
      try {
        const s = await opsGet<Suggestions>(`/jobs/${ref}/suggestions`);
        const scores: Record<number, number> = {};
        s.suggestions.forEach((r) => (scores[r.user_id] = r.score));
        fitCache.current.set(ref, { at: Date.now(), scores });
        if (dragging.current) setFit(scores);
      } catch {
        /* scores are a hint; dragging works without them */
      }
    },
    [canAllocate],
  );

  const onDragStart = (e: DragStartEvent) => {
    dragging.current = true;
    generation.current++;
    const ref = String(e.active.id);
    setActiveRef(ref);
    if (view === "people") void loadFit(ref);
  };

  const endDrag = () => {
    dragging.current = false;
    setActiveRef(null);
    setFit(null);
  };

  const onPeopleDragEnd = (e: DragEndEvent) => {
    endDrag();
    const card = current(String(e.active.id));
    const over = e.over ? String(e.over.id) : null;
    if (!card || !over || !over.startsWith("lane:")) return;
    if (over === TRAY) {
      if (card.owner) void release(card, "Moved back to unallocated", true);
      return;
    }
    const userId = Number(over.slice(5));
    if (card.owner?.user_id !== userId) void assign(card, userId);
  };

  const onStagesDragEnd = (e: DragEndEvent) => {
    endDrag();
    const card = current(String(e.active.id));
    const over = e.over ? String(e.over.id) : null;
    if (!card || !over || over === card.ref) return;
    if (over.startsWith("col:")) {
      const stage = over.slice(4) as Stage;
      void moveTo(card, stage, column(stage, card.ref).length);
      return;
    }
    const target = current(over);
    if (!target) return;
    if (target.stage === card.stage) {
      // Same column: the card takes the target's place (arrayMove semantics),
      // which is index `to` among the other cards.
      const col = column(card.stage);
      const to = col.findIndex((c) => c.ref === target.ref);
      void moveTo(card, card.stage, to);
    } else {
      void moveTo(card, target.stage, column(target.stage, card.ref).findIndex((c) => c.ref === target.ref));
    }
  };

  const titleOf = (id: string | number) => current(String(id))?.title ?? "position";
  const placeOf = (id: string | number | undefined) => {
    if (id == null) return "nowhere";
    const s = String(id);
    if (s === TRAY) return "unallocated";
    if (s.startsWith("lane:")) return `${lanes.find((l) => String(l.user_id) === s.slice(5))?.name ?? "a person"}'s lane`;
    if (s.startsWith("col:")) return `${STAGE_LABELS[s.slice(4) as Stage] ?? s} column`;
    return `next to ${titleOf(s)}`;
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${titleOf(active.id)}.`,
    onDragOver: ({ active, over }) => `${titleOf(active.id)} is over ${placeOf(over?.id)}.`,
    onDragEnd: ({ active, over }) => `${titleOf(active.id)} dropped on ${placeOf(over?.id)}.`,
    onDragCancel: ({ active }) => `Moving ${titleOf(active.id)} was cancelled.`,
  };
  const instructions =
    "To pick up a position, focus it and press space or enter. Use the arrow keys to move it, space or enter to drop it, " +
    "or escape to cancel. Every move is also in the position's actions menu.";

  const activeCard = activeRef ? current(activeRef) : undefined;

  // ── Render ────────────────────────────────────────────────────────────────

  if (error && !board) {
    return (
      <Alert variant="destructive">
        <AlertTitle>The workboard could not load</AlertTitle>
        <AlertDescription>
          <p>{error}</p>
          <Button variant="outline" size="default" className="mt-3" onClick={() => load()}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!board) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading the workboard">
        <Skeleton className="h-10 w-full rounded-lg" />
        <div className="grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-64 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const tray = byOwner.get("none") ?? [];

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search role, client, location"
              aria-label="Search positions"
              className="h-9 pl-8"
            />
          </div>
          <Select value={clientFilter} onValueChange={setClientFilter}>
            <SelectTrigger size="sm" className="h-9 w-[calc(50%-0.25rem)] sm:w-44" aria-label="Client">
              <SelectValue placeholder="Client" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All clients</SelectItem>
              <SelectItem value="none">No client</SelectItem>
              {board.clients.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={priorityFilter} onValueChange={setPriorityFilter}>
            <SelectTrigger size="sm" className="h-9 w-[calc(50%-0.25rem)] sm:w-36" aria-label="Priority">
              <SelectValue placeholder="Priority" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any priority</SelectItem>
              <SelectItem value="1">High</SelectItem>
              <SelectItem value="2">Normal</SelectItem>
              <SelectItem value="3">Low</SelectItem>
            </SelectContent>
          </Select>
          <Select value={dueFilter} onValueChange={setDueFilter}>
            <SelectTrigger size="sm" className="h-9 w-[calc(50%-0.25rem)] sm:w-40" aria-label="Due">
              <SelectValue placeholder="Due" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any due time</SelectItem>
              <SelectItem value="48h">Due within 48 h</SelectItem>
              <SelectItem value="overdue">Overdue</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">
            {shown.filter((c) => c.stage !== "closed").length} open · {board.unallocated} unallocated
          </span>
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Board view">
            <Button
              variant={view === "people" ? "secondary" : "ghost"}
              size="default"
              className="h-8 gap-1.5 px-2.5"
              aria-pressed={view === "people"}
              onClick={() => chooseView("people")}
            >
              <UsersRound /> People
            </Button>
            <Button
              variant={view === "stages" ? "secondary" : "ghost"}
              size="default"
              className="h-8 gap-1.5 px-2.5"
              aria-pressed={view === "stages"}
              onClick={() => chooseView("stages")}
            >
              <Columns3 /> Stages
            </Button>
          </div>
          {view === "stages" && (
            <div className="flex items-center gap-2">
              <Switch id="show-closed" checked={showClosed} onCheckedChange={setShowClosed} />
              <Label htmlFor="show-closed" className="text-sm">
                Closed
              </Label>
            </div>
          )}
          <Button variant="outline" size="icon" className="size-9" onClick={() => load()} aria-label="Refresh">
            <RefreshCw className={cn(refreshing && "animate-spin")} />
          </Button>
        </div>
      </div>

      {board.total === 0 && (
        <Alert>
          <Inbox className="size-4" />
          <AlertTitle>No positions yet</AlertTitle>
          <AlertDescription>Jobs you open appear here automatically, unallocated, ready to give an owner.</AlertDescription>
        </Alert>
      )}

      {view === "people" ? (
        <DndContext
          sensors={peopleSensors}
          collisionDetection={pointerFirst}
          onDragStart={onDragStart}
          onDragEnd={onPeopleDragEnd}
          onDragCancel={endDrag}
          accessibility={{ announcements, screenReaderInstructions: { draggable: instructions } }}
        >
          <div className="grid items-start gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
            <LaneBox id={TRAY} title="Unallocated" subtitle={`${tray.length} position${tray.length === 1 ? "" : "s"}`} tone="tray">
              {tray.map((c) => (
                <DraggableCard key={c.ref} card={c} disabled={!canAllocate}>
                  <PositionCardView card={c} lanes={lanes} canAllocate={canAllocate} actions={actions} dragging={c.ref === activeRef} />
                </DraggableCard>
              ))}
              {tray.length === 0 && <EmptyHint text="Every open position has an owner." />}
            </LaneBox>
            <div className="grid content-start items-start gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {lanes.map((l) => {
                const list = byOwner.get(l.user_id) ?? [];
                return (
                  <LaneBox key={l.user_id} id={`lane:${l.user_id}`} title={l.name} lane={l} fit={fit?.[l.user_id]} count={list.length}>
                    {list.map((c) => (
                      <DraggableCard key={c.ref} card={c} disabled={!canAllocate}>
                        <PositionCardView card={c} lanes={lanes} canAllocate={canAllocate} actions={actions} dragging={c.ref === activeRef} />
                      </DraggableCard>
                    ))}
                    {list.length === 0 && <EmptyHint text={canAllocate ? "Drop a position here to assign it." : "No positions."} />}
                  </LaneBox>
                );
              })}
              {lanes.length === 0 && (
                <Alert className="sm:col-span-2">
                  <UsersRound className="size-4" />
                  <AlertTitle>No one is taking positions</AlertTitle>
                  <AlertDescription>
                    Recruiters take positions by default. An admin can change who does, and their weekly hours, in Setup → Team.
                  </AlertDescription>
                </Alert>
              )}
            </div>
          </div>
          <DragOverlay dropAnimation={null}>
            {activeCard ? <PositionCardView card={activeCard} lanes={lanes} canAllocate={canAllocate} actions={actions} overlay /> : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <DndContext
          sensors={stageSensors}
          collisionDetection={pointerFirst}
          onDragStart={onDragStart}
          onDragEnd={onStagesDragEnd}
          onDragCancel={endDrag}
          accessibility={{ announcements, screenReaderInstructions: { draggable: instructions } }}
        >
          <div className="-mx-1 flex items-start gap-3 overflow-x-auto px-1 pb-2">
            {STAGES.filter((s) => showClosed || s !== "closed").map((s) => {
              const list = byStage.get(s) ?? [];
              return (
                <StageColumn key={s} stage={s} count={list.length}>
                  <SortableContext id={`list:${s}`} items={list.map((c) => c.ref)} strategy={verticalListSortingStrategy}>
                    {list.map((c) => (
                      <SortableCard key={c.ref} card={c}>
                        <PositionCardView card={c} lanes={lanes} canAllocate={canAllocate} actions={actions} showOwner dragging={c.ref === activeRef} />
                      </SortableCard>
                    ))}
                  </SortableContext>
                  {list.length === 0 && <EmptyHint text="Nothing here." />}
                </StageColumn>
              );
            })}
          </div>
          <DragOverlay dropAnimation={null}>
            {activeCard ? <PositionCardView card={activeCard} lanes={lanes} canAllocate={canAllocate} actions={actions} showOwner overlay /> : null}
          </DragOverlay>
        </DndContext>
      )}

      <PositionDrawer
        jobRef={openRef}
        board={board}
        onClose={() => setOpenRef(null)}
        onCard={replaceCard}
        onAssign={(c, userId) => void assign(c, userId)}
        onRelease={(c) => void release(c, "Released from the position drawer", true)}
      />

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="Over capacity this week"
        description={confirm?.message ?? ""}
        confirmLabel="Assign anyway"
        variant="warning"
        onConfirm={() => {
          if (confirm) void assign(current(confirm.card.ref) ?? confirm.card, confirm.userId, { confirmed: true });
          setConfirm(null);
        }}
      />
    </div>
  );
}

// ── Collision ───────────────────────────────────────────────────────────────

/** What a dragged card is over. The box under the pointer wins: lanes and
 *  columns can be very tall (a column of 200 cards), and measuring corners
 *  alone then picks a card in the long column over the empty one the pointer
 *  is in. A keyboard drag has no pointer, so the card's centre stands in.
 *
 *  In a stage column but between cards, the nearest card in that column wins,
 *  unless the point is below the last card, which means "put it at the end". */
const pointerFirst: CollisionDetection = (args) => {
  const r = args.collisionRect;
  const point = args.pointerCoordinates ?? { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  const hits = pointerWithin({ ...args, pointerCoordinates: point });
  if (hits.length === 0) return closestCorners(args);
  const onCard = hits.find((h) => !isBox(h.id));
  if (onCard) return [onCard];
  const box = hits.find((h) => isBox(h.id))!;
  const id = String(box.id);
  if (!id.startsWith("col:")) return [box];
  const list = `list:${id.slice(4)}`;
  const inColumn = args.droppableContainers.filter((c) => c.data.current?.sortable?.containerId === list);
  const below = inColumn.every((c) => {
    const rect = args.droppableRects.get(c.id);
    return !rect || point.y > rect.top + rect.height;
  });
  if (inColumn.length === 0 || below) return [box];
  return closestCenter({ ...args, droppableContainers: inColumn });
};

function isBox(id: string | number) {
  const s = String(id);
  return s.startsWith("col:") || s.startsWith("lane:");
}

/** Arrow keys in the people view: jump to the nearest lane in that direction
 *  (the tray counts as a lane). Cards there are not sortable, so the sortable
 *  keyboard helper has nothing to work with. */
const laneKeyboardCoordinates: KeyboardCoordinateGetter = (event, { context }) => {
  const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.code];
  const { collisionRect, droppableRects, droppableContainers } = context;
  if (!dir || !collisionRect) return undefined;
  event.preventDefault();
  const cx = collisionRect.left + collisionRect.width / 2;
  const cy = collisionRect.top + collisionRect.height / 2;
  let best: { left: number; top: number; width: number; height: number } | null = null;
  let bestDistance = Infinity;
  for (const c of droppableContainers.getEnabled()) {
    const r = droppableRects.get(c.id);
    if (!r || !isBox(c.id)) continue;
    // Nearest point of the box; the box we are in is skipped.
    const dx = Math.min(Math.max(cx, r.left), r.left + r.width) - cx;
    const dy = Math.min(Math.max(cy, r.top), r.top + r.height) - cy;
    if (dx === 0 && dy === 0) continue;
    if ((dir[0] && Math.sign(dx) !== dir[0]) || (dir[1] && Math.sign(dy) !== dir[1])) continue;
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = r;
    }
  }
  if (!best) return undefined;
  // Put the card's centre near the top of that lane.
  return {
    x: best.left + best.width / 2 - collisionRect.width / 2,
    y: best.top + Math.min(best.height / 2, 80) - collisionRect.height / 2,
  };
};

// ── Pieces ──────────────────────────────────────────────────────────────────

function EmptyHint({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">{text}</p>;
}

function LaneBox({
  id,
  title,
  subtitle,
  lane,
  fit,
  count,
  tone,
  children,
}: {
  id: string;
  title: string;
  subtitle?: string;
  lane?: Lane;
  fit?: number;
  count?: number;
  tone?: "tray";
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const load = lane && lane.available_minutes > 0 ? Math.min(100, Math.round((lane.planned_minutes / lane.available_minutes) * 100)) : lane ? 100 : 0;
  return (
    <section
      ref={setNodeRef}
      aria-label={title}
      className={cn(
        "flex min-h-40 flex-col gap-2 rounded-xl border bg-muted/40 p-3 transition-colors",
        tone === "tray" && "bg-background",
        isOver && "border-brand-400 bg-brand-50/60 dark:bg-brand-500/10",
      )}
    >
      <header className="space-y-1.5">
        <div className="flex items-center gap-2">
          <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h3>
          {fit != null && (
            <Badge variant="outline" className={cn("tabular-nums", fitClass(fit))} title="Suggested-owner score for the position you are dragging">
              Fit {fit}
            </Badge>
          )}
          {lane?.on_leave_today && <Badge variant="secondary">On leave</Badge>}
          {count != null && <span className="text-xs text-muted-foreground tabular-nums">{count}</span>}
          {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
        </div>
        {lane && (
          <div className="space-y-1">
            <Progress
              value={load}
              aria-label={`${title}: ${hours(lane.planned_minutes)} planned of ${hours(lane.available_minutes)} this week`}
              className={cn("h-1.5", lane.over_capacity && "[&>div]:bg-red-500")}
            />
            <p className="text-[11px] text-muted-foreground">
              {hours(lane.planned_minutes)} planned of {hours(lane.available_minutes)} · {lane.positions} position
              {lane.positions === 1 ? "" : "s"}
            </p>
          </div>
        )}
      </header>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

// A card you can't drag gets no drag role or aria-disabled: that would make the
// buttons inside it read as disabled too.
function DraggableCard({ card, disabled, children }: { card: Card; disabled: boolean; children: React.ReactNode }) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: card.ref, disabled });
  return (
    <div
      ref={setNodeRef}
      {...(disabled ? {} : attributes)}
      {...(disabled ? {} : listeners)}
      className="touch-manipulation rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
    >
      {children}
    </div>
  );
}

function StageColumn({ stage, count, children }: { stage: Stage; count: number; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${stage}` });
  return (
    <section
      ref={setNodeRef}
      aria-label={STAGE_LABELS[stage]}
      className={cn(
        "flex w-[85vw] max-w-72 shrink-0 flex-col gap-2 rounded-xl border bg-muted/40 p-3 sm:w-72",
        isOver && "border-brand-400 bg-brand-50/60 dark:bg-brand-500/10",
      )}
    >
      <header className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{STAGE_LABELS[stage]}</h3>
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      </header>
      <div className="flex min-h-24 flex-col gap-2">{children}</div>
    </section>
  );
}

function SortableCard({ card, children }: { card: Card; children: React.ReactNode }) {
  const { setNodeRef, attributes, listeners, transform, transition } = useSortable({
    id: card.ref,
    // Cards you can't move still take drops beside them.
    disabled: { draggable: !card.can_edit, droppable: false },
  });
  const style: React.CSSProperties = {
    transform: transform ? `translate3d(${Math.round(transform.x)}px, ${Math.round(transform.y)}px, 0)` : undefined,
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(card.can_edit ? attributes : {})}
      {...(card.can_edit ? listeners : {})}
      className="touch-manipulation rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
    >
      {children}
    </div>
  );
}
