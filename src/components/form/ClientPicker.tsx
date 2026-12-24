"use client";
import React, { useEffect, useState } from "react";
import { Check, ChevronDown, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface ClientOption {
  id: number;
  name: string;
}

interface ClientPickerProps {
  id?: string;
  value: ClientOption | null;
  onChange: (client: ClientOption | null) => void;
  /** The client is set and this person may not change it. */
  locked?: boolean;
}

/** Names that start with what was typed come first, then names with a word
 *  that starts with it, then names that contain it anywhere. */
function rank(name: string, typed: string): number {
  const n = name.toLowerCase();
  const q = typed.trim().toLowerCase();
  if (!q || n.startsWith(q)) return 1;
  if (n.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(q))) return 0.8;
  return n.includes(q) ? 0.5 : 0;
}

/** Type-to-search dropdown of the organization's active clients. */
export default function ClientPicker({ id, value, onChange, locked = false }: ClientPickerProps) {
  const [open, setOpen] = useState(false);
  const [clients, setClients] = useState<ClientOption[] | null>(null);
  const [failed, setFailed] = useState(false);

  // Loaded each time it opens, so a client added a moment ago is there.
  useEffect(() => {
    if (!open) return;
    let current = true;
    setFailed(false);
    api<ClientOption[]>("/jobs/clients")
      .then((rows) => current && setClients(rows))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [open]);

  return (
    <div className="relative mt-2">
      {/* modal: otherwise a dialog behind it swallows the mouse wheel. */}
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            role="combobox"
            aria-expanded={open}
            disabled={locked}
            className={cn(
              "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 text-left text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-input/30",
              value && !locked && "pr-14",
            )}
          >
            <span className={cn("truncate", !value && "text-muted-foreground")}>
              {value ? value.name : "Search and select a client"}
            </span>
            {!(value && !locked) && <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 p-0">
          <Command filter={rank}>
            <CommandInput placeholder="Type a client name..." />
            <CommandList>
              {failed ? (
                <p className="px-3 py-6 text-center text-sm text-red-600 dark:text-red-400">
                  Could not load clients. Close this and try again.
                </p>
              ) : clients === null ? (
                <p className="flex items-center justify-center gap-2 py-6 text-sm text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading clients...
                </p>
              ) : clients.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                  No clients yet. An admin can add them in Control Center, under Setup.
                </p>
              ) : (
                <>
                  <CommandEmpty>No client matches.</CommandEmpty>
                  {/* A group, not a div: cmdk can only reorder matches inside one. */}
                  <CommandGroup>
                    {clients.map((c) => (
                      <CommandItem
                        key={c.id}
                        value={c.name}
                        onSelect={() => {
                          onChange(c);
                          setOpen(false);
                        }}
                      >
                        <span className="min-w-0 flex-1 truncate">{c.name}</span>
                        {value?.id === c.id && <Check className="h-4 w-4" />}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {value && !locked && (
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label="Clear client"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
