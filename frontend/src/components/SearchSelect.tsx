"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Input } from "@/components/ui/input";

export interface SearchSelectOption {
  id: number;
  label: string;
  hint?: string;
}

export default function SearchSelect({
  value,
  onChange,
  options,
  search,
  onSearch,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  selectedLabel,
  ariaLabel,
  loading = false,
  className = "",
}: {
  value: number | null;
  onChange: (id: number) => void;
  options: SearchSelectOption[];
  search: string;
  onSearch: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  selectedLabel?: string;
  ariaLabel: string;
  loading?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const selected = options.find((option) => option.id === value);
  const triggerLabel = selected?.label ?? selectedLabel ?? placeholder;

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [search, options.length]);

  useEffect(() => {
    optionRefs.current[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, []);

  const choose = (option: SearchSelectOption) => {
    onChange(option.id);
    setOpen(false);
    onSearch("");
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => Math.min(index + 1, options.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => Math.max(index - 1, 0));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActive(Math.max(options.length - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[active];
      if (option) choose(option);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className={`relative ${className}`} ref={rootRef}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        onClick={() => setOpen((isOpen) => !isOpen)}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "Enter")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="flex w-full items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-950/60 px-3 py-2 text-left text-sm text-white transition-colors hover:border-slate-700 focus:border-indigo-500 focus:outline-none"
      >
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          className="absolute z-50 mt-2 w-full overflow-hidden rounded-xl border border-slate-800 bg-slate-950 shadow-2xl animate-in fade-in-50 zoom-in-95"
          onKeyDown={onKeyDown}
        >
          <div className="border-b border-slate-800/80 p-2">
            <div className="relative flex items-center">
              <Search className="absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                ref={inputRef}
                value={search}
                onChange={(event) => onSearch(event.target.value)}
                placeholder={searchPlaceholder}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  options[active] ? `${listId}-${options[active].id}` : undefined
                }
                className="h-8 border-slate-800 bg-slate-900 pl-8 text-xs text-white placeholder-slate-500"
              />
            </div>
          </div>
          <div
            role="listbox"
            id={listId}
            aria-label={ariaLabel}
            className="max-h-60 overflow-y-auto p-1"
          >
            {loading && options.length === 0 ? (
              <p className="px-3 py-2 text-center text-xs text-slate-400">
                Loading...
              </p>
            ) : options.length === 0 ? (
              <p className="px-3 py-2 text-center text-xs text-slate-400">
                No results
              </p>
            ) : (
              options.map((option, index) => (
                <button
                  key={option.id}
                  ref={(node) => {
                    optionRefs.current[index] = node;
                  }}
                  id={`${listId}-${option.id}`}
                  type="button"
                  role="option"
                  aria-selected={option.id === value}
                  tabIndex={-1}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(option)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                    index === active
                      ? "bg-indigo-600/20 text-indigo-200"
                      : option.id === value
                        ? "text-indigo-300"
                        : "text-slate-300"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">
                      {option.label}
                    </span>
                    {option.hint && (
                      <span className="block truncate text-[10px] text-slate-400">
                        {option.hint}
                      </span>
                    )}
                  </span>
                  {option.id === value && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
