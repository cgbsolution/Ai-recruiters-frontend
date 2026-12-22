"use client";

import React from "react";
import {
  ArrowDown,
  ArrowUp,
  Building2,
  CalendarClock,
  Columns3,
  MapPin,
  MoreHorizontal,
  PanelRightOpen,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";
import { type Card, type Lane, type Stage, STAGE_LABELS, STAGES, dueLabel } from "@/lib/ops";

export interface CardActions {
  open: (card: Card) => void;
  assign?: (card: Card, userId: number) => void;
  release?: (card: Card) => void;
  move?: (card: Card, stage: Stage) => void;
  nudge?: (card: Card, direction: -1 | 1) => void;
}

const PRIORITY_DOT: Record<number, string> = {
  1: "bg-red-500",
  2: "bg-amber-400",
  3: "bg-gray-300 dark:bg-gray-600",
};

function initials(name: string): string {
  return name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** The card face. Pure: drag wiring lives in the Workboard. */
export const PositionCardView = React.memo(function PositionCardView({
  card,
  lanes,
  canAllocate,
  actions,
  showOwner,
  dragging,
  overlay,
}: {
  card: Card;
  lanes: Lane[];
  canAllocate: boolean;
  actions: CardActions;
  /** Show the owner chip (stage view); lanes already say who owns it. */
  showOwner?: boolean;
  dragging?: boolean;
  overlay?: boolean;
}) {
  const due = card.due_state ? dueLabel(card.first_profiles_due_at) : null;
  const target = card.target ?? null;
  return (
    <div
      className={cn(
        "group relative rounded-lg border bg-card p-3 text-left shadow-xs transition-shadow",
        card.can_edit ? "cursor-grab active:cursor-grabbing" : "cursor-default",
        dragging && "opacity-40",
        overlay && "shadow-lg ring-2 ring-brand-500/40",
      )}
    >
      <div className="flex items-start gap-2">
        <span
          className={cn("mt-1.5 size-2 shrink-0 rounded-full", PRIORITY_DOT[card.priority] ?? PRIORITY_DOT[2])}
          aria-label={`Priority ${card.priority === 1 ? "high" : card.priority === 3 ? "low" : "normal"}`}
          role="img"
        />
        <button
          type="button"
          onClick={() => actions.open(card)}
          className="min-w-0 flex-1 text-left outline-none focus-visible:underline"
          aria-label={`Open ${card.title}`}
          // Enter/Space here opens the drawer; they must not reach the card's keyboard-drag handler.
          onKeyDown={(e) => e.stopPropagation()}
        >
          <span className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{card.title}</span>
        </button>
        {!overlay && <CardMenu card={card} lanes={lanes} canAllocate={canAllocate} actions={actions} />}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-4 text-xs text-muted-foreground">
        {card.client ? (
          <span className="inline-flex min-w-0 items-center gap-1">
            <Building2 className="size-3 shrink-0" />
            <span className="truncate">{card.client.name}</span>
          </span>
        ) : (
          <span className="italic">No client</span>
        )}
        {card.location && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPin className="size-3 shrink-0" />
            <span className="truncate">{card.location}</span>
          </span>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-4">
        {due && (
          <Badge
            variant="outline"
            className={cn(
              "gap-1",
              card.due_state === "overdue" && "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300",
              card.due_state === "soon" && "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
            )}
          >
            <CalendarClock />
            {due}
          </Badge>
        )}
        <Badge variant="secondary">
          {card.openings} opening{card.openings === 1 ? "" : "s"}
        </Badge>
        <Badge variant="outline" title="Submitted this week against the weekly target">
          {card.submitted_this_week}
          {target != null ? ` / ${target}` : ""} submitted
        </Badge>
        {card.support.length > 0 && (
          <Badge variant="outline" className="gap-1" title={card.support.map((s) => s.name).join(", ")}>
            <Users />+{card.support.length}
          </Badge>
        )}
        {showOwner && (
          <span
            className={cn(
              "ml-auto inline-flex h-6 items-center rounded-full px-2 text-[11px] font-medium",
              card.owner
                ? "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"
                : "bg-muted text-muted-foreground",
            )}
            title={card.owner ? `Owner: ${card.owner.name}` : "No owner"}
          >
            {card.owner ? initials(card.owner.name) : "Unallocated"}
          </span>
        )}
      </div>
    </div>
  );
});

function CardMenu({
  card,
  lanes,
  canAllocate,
  actions,
}: {
  card: Card;
  lanes: Lane[];
  canAllocate: boolean;
  actions: CardActions;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="-mr-1 -mt-1 size-7 shrink-0 text-muted-foreground"
          aria-label={`Actions for ${card.title}`}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => actions.open(card)}>
          <PanelRightOpen /> Open details
        </DropdownMenuItem>
        {canAllocate && actions.assign && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <UserPlus className="size-4" /> {card.owner ? "Change owner" : "Assign owner"}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 w-56 overflow-y-auto">
              {lanes.length === 0 && <DropdownMenuLabel>No one is taking positions</DropdownMenuLabel>}
              {lanes.map((l) => (
                <DropdownMenuItem
                  key={l.user_id}
                  disabled={card.owner?.user_id === l.user_id}
                  onSelect={() => actions.assign?.(card, l.user_id)}
                >
                  <span className="truncate">{l.name}</span>
                  {l.on_leave_today && <span className="ml-auto text-xs text-muted-foreground">on leave</span>}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {canAllocate && actions.release && card.owner && (
          <DropdownMenuItem onSelect={() => actions.release?.(card)}>
            <UserMinus /> Move to unallocated
          </DropdownMenuItem>
        )}
        {card.can_edit && actions.move && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Columns3 className="size-4" /> Move to stage
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {STAGES.map((s) => (
                <DropdownMenuItem key={s} disabled={s === card.stage} onSelect={() => actions.move?.(card, s)}>
                  {STAGE_LABELS[s]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {card.can_edit && actions.nudge && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => actions.nudge?.(card, -1)}>
              <ArrowUp /> Move up
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => actions.nudge?.(card, 1)}>
              <ArrowDown /> Move down
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
