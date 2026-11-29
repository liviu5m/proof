"use client";

import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import Pagination from "@/components/Pagination";
import {
  LayoutDashboard,
  Eye,
  ArrowUpRight,
  CheckCircle2,
  PlayCircle,
  DollarSign,
  Download,
  Search,
  ArrowDown,
  ArrowUp,
  X,
} from "lucide-react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { exportRun, getRun, getRuns, getRunCost } from "@/api/run";
import { PromptVersionSummary, Result, Run } from "@/types";
import { useDebounced } from "@/libs/useDebounced";
import Loader from "@/components/Loader";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";

const PAGE_SIZE = 10;

const STATUSES = ["Completed", "Running", "Pending", "Failed"];

function formatScorerWeights(weights?: Run["scorer_weights"]) {
  if (!weights) return "Defaults";
  return `rule ${Math.round(weights.rule * 100)}% · LLM ${Math.round(
    weights.llm * 100,
  )}% · semantic ${Math.round(weights.semantic * 100)}%`;
}

function PromptVersionBadge({
  version,
}: {
  version?: PromptVersionSummary | null;
}) {
  if (!version) {
    return <span className="text-xs text-slate-500">Manual</span>;
  }

  return (
    <Link
      href={`/dashboard/prompts/${version.registry_id}`}
      title={`Prompt ${version.content_hash}${version.deleted ? " (deleted version)" : ""}`}
      className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-0.5 font-mono text-xs text-slate-300 transition-colors hover:border-indigo-500/40 hover:text-white"
    >
      v{version.version_number ?? "?"}
      <span className="text-slate-500">
        {version.content_hash.slice(0, 8)}
      </span>
      {version.deleted && <span className="text-rose-400">deleted</span>}
    </Link>
  );
}

function SortHead({
  label,
  column,
  sort,
  order,
  onSort,
  className,
}: {
  label: string;
  column: "created_at" | "avg_score";
  sort: "created_at" | "avg_score";
  order: "asc" | "desc";
  onSort: (column: "created_at" | "avg_score") => void;
  className?: string;
}) {
  const active = sort === column;
  return (
    <TableHead
      className={className}
      aria-sort={active ? (order === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider transition-colors ${
          active ? "text-white" : "text-slate-400 hover:text-slate-200"
        }`}
      >
        {label}
        {active &&
          (order === "asc" ? (
            <ArrowUp className="h-3 w-3 text-lime-400" />
          ) : (
            <ArrowDown className="h-3 w-3 text-lime-400" />
          ))}
      </button>
    </TableHead>
  );
}

type LiveProgress = { item: number; total: number; status: string };

function RunStatusCell({ run, live }: { run: Run; live?: LiveProgress }) {
  const status =
    run.status === "Completed" || run.status === "Failed"
      ? run.status
      : (live?.status ?? run.status);

  if (status === "Completed") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
        <CheckCircle2 className="h-3.5 w-3.5" /> Completed
      </span>
    );
  }

  if (
    status === "running" ||
    status === "Running" ||
    status === "judge" ||
    status === "Pending"
  ) {
    const palette =
      status === "judge"
        ? { bar: "bg-amber-500", text: "text-amber-400", border: "border-amber-500/20" }
        : status === "running" || status === "Running"
          ? { bar: "bg-lime-500", text: "text-lime-400", border: "border-lime-500/20" }
          : { bar: "bg-slate-500", text: "text-slate-300", border: "border-slate-500/20" };
    const label =
      status === "judge" ? "Judging" : status === "Pending" ? "Pending" : "Running";
    const percent =
      live && live.total > 0
        ? Math.min(100, Math.round((live.item / live.total) * 100))
        : 0;

    return (
      <div className="space-y-1.5">
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${palette.text} bg-white/5 px-2.5 py-1 rounded-full border ${palette.border} ${status === "Pending" ? "animate-pulse" : ""}`}
        >
          ⏳ {label}
          {live ? ` ${live.item}/${live.total}` : ""}
        </span>
        {live && live.total > 0 && (
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full ${palette.bar} transition-all duration-300`}
              style={{ width: `${percent}%` }}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 bg-red-500/10 px-2.5 py-1 rounded-full border border-red-500/20">
      ❌ {run.status || "Failed"}
    </span>
  );
}

export default function RunsPage() {
  const [selectedRun, setSelectedRun] = useState<Run | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);
  const [live, setLive] = useState<Record<number, LiveProgress>>({});
  const [announcement, setAnnouncement] = useState("");

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<"created_at" | "avg_score">("created_at");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [offset, setOffset] = useState(0);
  const debouncedSearch = useDebounced(search);

  useEffect(() => {
    const apiUrl =
      process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    const wsUrl =
      process.env.NEXT_PUBLIC_WS_URL ||
      `${apiUrl.replace(/^http/, "ws").replace(/\/api\/?$/, "")}/ws`;

    const ws = new WebSocket(wsUrl);
    ws.onmessage = (e: MessageEvent<string>) => {
      try {
        const data = JSON.parse(e.data);
        if (typeof data?.run_id !== "number") return;
        if (data.status) {
          setAnnouncement(`Run ${data.run_id} is now ${data.status}`);
        }
        setLive((prev) => ({
          ...prev,
          [data.run_id]: {
            item: Number(data.item) || 0,
            total: Number(data.total) || 0,
            status: String(data.status ?? "running"),
          },
        }));
      } catch {}
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) ws.close(1000, "unmount");
      else ws.addEventListener("open", () => ws.close(1000, "unmount"));
    };
  }, []);

  const handleExport = async (format: "csv" | "json") => {
    if (!selectedRun) return;
    setExporting(format);
    try {
      const blob = await exportRun(selectedRun.id, format);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `run-${selectedRun.id}-results.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Export failed");
    } finally {
      setExporting(null);
    }
  };

  const {
    data: page,
    isLoading,
    isFetching,
    error: runsError,
  } = useQuery({
    queryKey: ["runs", debouncedSearch, status, sort, order, offset],
    queryFn: () =>
      getRuns({
        search: debouncedSearch || undefined,
        status: status || undefined,
        sort,
        order,
        limit: PAGE_SIZE,
        offset,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (r) => r.status === "Pending" || r.status === "Running",
      )
        ? 30000
        : false,
    retry: (count, error: any) => error?.response?.status !== 429 && count < 2,
  });

  // cost and results are fetched only when a run is opened, not for every row
  const { data: selectedCost } = useQuery({
    queryKey: ["run-cost", selectedRun?.id],
    queryFn: () => getRunCost(selectedRun!.id),
    enabled: !!selectedRun,
  });

  const { data: runDetail } = useQuery({
    queryKey: ["run", selectedRun?.id],
    queryFn: () => getRun(selectedRun!.id),
    enabled: !!selectedRun,
  });

  const onSort = (column: "created_at" | "avg_score") => {
    setOffset(0);
    if (sort === column) {
      setOrder(order === "desc" ? "asc" : "desc");
    } else {
      setSort(column);
      setOrder("desc");
    }
  };

  if (runsError) {
    toast.error(
      (runsError as any)?.response?.data?.error || "Failed to load runs",
    );
  }

  if (isLoading) {
    return <Loader />;
  }

  const runs = page?.items ?? [];
  const total = page?.total ?? 0;
  const filtered = Boolean(debouncedSearch || status);

  const header = (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
          <LayoutDashboard className="h-8 w-8 text-lime-500" /> Evaluation Runs
        </h1>
        <p className="text-slate-400 mt-1">
          Review history, scores, and detailed item evaluations for all
          benchmark runs.
        </p>
      </div>
      <Link href="/dashboard/evaluate">
        <Button className="gap-2 bg-lime-500 hover:bg-lime-400 text-slate-950 font-semibold shadow-lg shadow-lime-500/20 cursor-pointer transition-all">
          <ArrowUpRight className="h-4 w-4" /> New Run
        </Button>
      </Link>
    </div>
  );

  if (!page || (total === 0 && !filtered)) {
    return (
      <div className="space-y-6 animate-in fade-in-50 duration-500">
        {header}
        <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
          <CardContent className="flex flex-col items-center justify-center py-16 px-4 text-center space-y-4">
            <div className="bg-slate-800/50 p-4 rounded-full text-slate-400">
              <LayoutDashboard className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-semibold text-white">
              No runs created
            </h3>
            <p className="text-sm text-slate-400 max-w-sm">
              You haven't executed any evaluation runs yet. Run your first
              benchmark to track performance.
            </p>
            <Button
              asChild
              className="gap-2 bg-lime-500 hover:bg-lime-400 text-slate-950 font-semibold cursor-pointer"
            >
              <Link href="/dashboard/evaluate">
                <PlayCircle className="h-4 w-4" /> Go to Evaluation
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-500">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      {header}

      <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
        <CardHeader className="px-6 py-5 border-b border-slate-800/30">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <CardTitle className="text-lg font-semibold text-white">
              Past Runs{" "}
              <span className="ml-1 font-mono text-sm text-slate-500">
                ({total})
              </span>
            </CardTitle>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  placeholder="Search dataset, model or ID..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setOffset(0);
                  }}
                  className="pl-10 w-full sm:w-64 bg-slate-950/60 border-slate-800/50 text-white placeholder-slate-500 focus-visible:border-lime-500 focus-visible:ring-lime-500/20"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearch("");
                      setOffset(0);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <select
                aria-label="Filter by status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setOffset(0);
                }}
                className="h-9 w-full rounded-md border border-slate-800/60 bg-slate-950/60 px-3 text-sm text-slate-200 focus:border-lime-500 focus:outline-none sm:w-auto"
              >
                <option value="">All statuses</option>
                {STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div
            className={`overflow-x-auto transition-opacity ${isFetching ? "opacity-60" : ""}`}
          >
            <Table>
              <TableHeader className="bg-slate-950/40">
                <TableRow className="border-slate-800/30 hover:bg-transparent">
                  <TableHead className="text-xs font-semibold text-slate-400 uppercase tracking-wider pl-6">
                    Run ID
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    Dataset
                  </TableHead>
                  <TableHead className="hidden text-xs font-semibold text-slate-400 uppercase tracking-wider md:table-cell">
                    Prompt
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    Model
                  </TableHead>
                  <SortHead
                    label="Score (1-5)"
                    column="avg_score"
                    sort={sort}
                    order={order}
                    onSort={onSort}
                    className="text-xs font-semibold text-slate-400 uppercase tracking-wider"
                  />
                  <TableHead className="hidden text-xs font-semibold text-slate-400 uppercase tracking-wider md:table-cell">
                    Cost
                  </TableHead>
                  <TableHead className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                    Status
                  </TableHead>
                  <SortHead
                    label="Created"
                    column="created_at"
                    sort={sort}
                    order={order}
                    onSort={onSort}
                    className="text-xs font-semibold text-slate-400 uppercase tracking-wider"
                  />
                  <TableHead className="text-right text-xs font-semibold text-slate-400 uppercase tracking-wider pr-6">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.length === 0 ? (
                  <TableRow className="border-slate-800/20 hover:bg-transparent">
                    <TableCell colSpan={9} className="py-14 text-center">
                      <p className="text-sm font-medium text-white">
                        No runs match your filters
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Try a different search term or status.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSearch("");
                          setStatus("");
                          setOffset(0);
                        }}
                        className="mt-4 border-slate-700 bg-transparent text-slate-300 hover:bg-slate-800 hover:text-white"
                      >
                        Clear filters
                      </Button>
                    </TableCell>
                  </TableRow>
                ) : (
                  runs.map((run: Run) => (
                    <TableRow
                      key={run.id}
                      className="border-slate-800/20 hover:bg-slate-800/40 transition-colors"
                    >
                      <TableCell className="font-mono text-sm text-slate-300 pl-6">
                        {run.id}
                      </TableCell>
                      <TableCell className="font-medium text-white">
                        {run.datasetName}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <PromptVersionBadge version={run.prompt_version} />
                      </TableCell>
                      <TableCell className="font-mono text-xs text-indigo-400">
                        {run.model}
                      </TableCell>
                      <TableCell>
                        <Badge className="bg-lime-500/10 text-lime-400 border-lime-500/20 font-bold">
                          ★{" "}
                          {run.avg_score != null
                            ? Number(run.avg_score).toFixed(1)
                            : "N/A"}{" "}
                          / 5.0
                        </Badge>
                      </TableCell>
                      <TableCell className="hidden font-mono text-xs md:table-cell">
                        {run.cost_usd == null ? (
                          <span className="text-slate-500">
                            {run.pricing === "unknown" ? "n/a" : "—"}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-lime-400">
                            <DollarSign className="h-3 w-3" />$
                            {run.cost_usd.toFixed(4)}
                            <span className="text-[10px] text-slate-500">
                              ({run.pricing})
                            </span>
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <RunStatusCell run={run} live={live[run.id]} />
                      </TableCell>
                      <TableCell className="text-sm text-slate-400">
                        {run.created_at
                          ? format(
                              parseISO(run.created_at),
                              "MMM d, yyyy h:mm a",
                            )
                          : ""}
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={(event) => {
                            triggerRef.current = event.currentTarget;
                            setSelectedRun(run);
                          }}
                          className="h-8 w-8 text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                          title="View Results"
                          aria-label={`View results for run ${run.id}`}
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          <Pagination
            total={total}
            limit={PAGE_SIZE}
            offset={offset}
            onChange={setOffset}
            loading={isFetching}
          />
        </CardContent>
      </Card>

      {selectedRun && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelectedRun(null);
          }}
        >
          <DialogContent
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              triggerRef.current?.focus();
            }}
            className="max-h-[85vh] max-w-2xl overflow-y-auto border-slate-800 bg-slate-900"
          >
            <DialogHeader>
              <DialogTitle className="text-xl font-semibold text-white">
                Run Results: {selectedRun.id} ({selectedRun.datasetName})
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 text-sm bg-slate-950/60 p-4 rounded-xl border border-slate-800/60 sm:grid-cols-2">
                <div>
                  <span className="text-slate-400 block">Model:</span>
                  <span className="font-mono text-indigo-400">
                    {selectedRun.model}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Average Score:</span>
                  <span className="font-bold text-lime-400">
                    {selectedRun.avg_score != null
                      ? Number(selectedRun.avg_score).toFixed(1)
                      : "N/A"}{" "}
                    / 5.0
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Prompt version:</span>
                  <PromptVersionBadge version={selectedRun.prompt_version} />
                </div>
                <div>
                  <span className="text-slate-400 block">Scorer weights:</span>
                  <span className="font-mono text-xs text-slate-300">
                    {formatScorerWeights(selectedRun.scorer_weights)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Cost:</span>
                  {!selectedCost ? (
                    <span className="text-slate-500">—</span>
                  ) : selectedCost.cost_usd == null ? (
                    <span className="text-slate-500">n/a</span>
                  ) : (
                    <span className="flex items-center gap-1 text-lime-400">
                      <DollarSign className="h-3 w-3" />$
                      {selectedCost.cost_usd.toFixed(4)}
                      <span className="text-[10px] text-slate-500">
                        ({selectedCost.pricing})
                      </span>
                    </span>
                  )}
                </div>
                <div>
                  <span className="text-slate-400 block">Tokens:</span>
                  {!selectedCost ? (
                    <span className="text-slate-500">—</span>
                  ) : (
                    <span className="font-mono text-slate-300">
                      {selectedCost.prompt_tokens + selectedCost.completion_tokens}{" "}
                      total
                      <span className="text-slate-500">
                        {" "}
                        ({selectedCost.prompt_tokens} in /{" "}
                        {selectedCost.completion_tokens} out)
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider pt-2">
                Evaluated Items
              </h3>
              <div className="space-y-3">
                {(runDetail?.results ?? []).map((res: Result) => (
                  <div
                    key={res.id}
                    className="p-4 rounded-xl bg-slate-950/40 border border-slate-800 space-y-2"
                  >
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-mono text-indigo-400">
                        Prompt #{res.idx + 1}
                      </span>
                      <Badge className="bg-lime-500/10 text-lime-400 border-lime-500/20 font-bold">
                        Score: {Number(res.score).toFixed(1)}
                      </Badge>
                    </div>
                    <p className="text-sm font-medium text-white">
                      Q: {res.question}
                    </p>
                    <p className="text-xs text-slate-300 bg-slate-900 p-2.5 rounded-lg border border-slate-800/80">
                      A: {res.response}
                    </p>
                    <p className="text-xs text-slate-400 italic">
                      Judge: {res.reason}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-4">
                <Button
                  variant="outline"
                  onClick={() => handleExport("csv")}
                  disabled={exporting !== null}
                  className="gap-2 border-slate-700 bg-transparent text-slate-200 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  {exporting === "csv" ? "Exporting..." : "Export CSV"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => handleExport("json")}
                  disabled={exporting !== null}
                  className="gap-2 border-slate-700 bg-transparent text-slate-200 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  {exporting === "json" ? "Exporting..." : "Export JSON"}
                </Button>
                <Button
                  onClick={() => setSelectedRun(null)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  Close
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
