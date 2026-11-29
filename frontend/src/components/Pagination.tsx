"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function Pagination({
  total,
  limit,
  offset,
  onChange,
  loading = false,
}: {
  total: number;
  limit: number;
  offset: number;
  onChange: (offset: number) => void;
  loading?: boolean;
}) {
  if (total === 0) return null;

  const page = Math.floor(offset / limit) + 1;
  const pageCount = Math.max(1, Math.ceil(total / limit));
  const from = offset + 1;
  const to = Math.min(offset + limit, total);

  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-800/30 px-6 py-3 text-xs text-slate-400 sm:flex-row">
      <span className="tabular-nums">
        {from}–{to} of {total}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1 || loading}
          onClick={() => onChange(Math.max(0, offset - limit))}
          className="gap-1 border-slate-700 bg-transparent text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </Button>
        <span className="px-1 font-mono tabular-nums text-slate-500">
          {page} / {pageCount}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pageCount || loading}
          onClick={() => onChange(offset + limit)}
          className="gap-1 border-slate-700 bg-transparent text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
