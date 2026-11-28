"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { GitCompare, Search, ChevronDown, Check, PlayCircle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { getRunComparison, getRuns } from "@/api/run";
import Loader from "@/components/Loader";
import { ComparisonRow, Run } from "@/types";

function SearchableSelect({
  value,
  onChange,
  allRuns,
}: {
  value: number | null;
  onChange: (id: number) => void;
  allRuns: Run[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const dropdownRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const { data: filteredRuns = [] } = useQuery({
    queryKey: ["runs", search],
    queryFn: () => getRuns(search),
  });

  const selectedRun = allRuns.find((r: Run) => r.id === value) || allRuns[0];

  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  React.useEffect(() => {
    if (isOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [isOpen]);

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="bg-slate-950 border border-slate-800 rounded-lg text-xs text-white px-3 py-1.5 flex items-center gap-2 focus:outline-none focus:border-indigo-500 hover:border-slate-700 transition-colors"
      >
        <span>
          {selectedRun
            ? `${selectedRun.id} - ${selectedRun.model}`
            : "Select run..."}
        </span>
        <ChevronDown className="h-3 w-3 text-slate-400" />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-64 bg-slate-950 border border-slate-800 rounded-xl shadow-2xl z-50 overflow-hidden animate-in fade-in-50 zoom-in-95">
          <div className="p-2 border-b border-slate-800/80">
            <div className="relative flex items-center">
              <Search className="absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                ref={inputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search runs..."
                className="w-full bg-slate-900 border border-slate-800 rounded-lg text-xs text-white pl-8 pr-3 py-1.5 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
          <div className="max-h-60 overflow-y-auto p-1 space-y-1">
            {filteredRuns.length === 0 ? (
              <div className="px-3 py-2 text-xs text-slate-500 text-center">
                No runs found
              </div>
            ) : (
              filteredRuns.map((r: Run) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    onChange(r.id);
                    setIsOpen(false);
                    setSearch("");
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                    r.id === value
                      ? "bg-indigo-600/20 text-indigo-300 font-medium border border-indigo-500/30"
                      : "text-slate-300 hover:bg-slate-900 hover:text-white"
                  }`}
                >
                  <div>
                    <div className="font-mono">{r.id}</div>
                    <div className="text-[10px] text-slate-400">
                      {r.model} {r.datasetName ? `(${r.datasetName})` : ""}
                    </div>
                  </div>
                  {r.id === value && (
                    <Check className="h-3.5 w-3.5 text-indigo-400" />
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

function formatScorerWeights(weights?: Run["scorer_weights"]) {
  if (!weights) return "Defaults";
  return `rule ${Math.round(weights.rule * 100)}% · LLM ${Math.round(
    weights.llm * 100,
  )}% · semantic ${Math.round(weights.semantic * 100)}%`;
}

function PromptSummary({ run }: { run: Run }) {
  const version = run.prompt_version;

  return (
    <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-slate-400">Prompt version</p>
        {version ? (
          <Link
            href={`/dashboard/prompts/${version.registry_id}`}
            title={version.content_hash}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/60 px-2 py-0.5 font-mono text-xs text-slate-300 transition-colors hover:border-indigo-500/40 hover:text-white"
          >
            v{version.version_number ?? "?"}
            <span className="text-slate-500">
              {version.content_hash.slice(0, 8)}
            </span>
            {version.deleted && <span className="text-rose-400">deleted</span>}
          </Link>
        ) : (
          <span className="text-xs text-slate-500">Manual (no version)</span>
        )}
      </div>
      <p className="text-xs text-slate-500">
        Scorer weights:{" "}
        <span className="font-mono text-slate-400">
          {formatScorerWeights(run.scorer_weights)}
        </span>
      </p>
      <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800/80 bg-slate-900 p-2.5 font-mono text-xs text-slate-300">
        {run.system_prompt}
      </pre>
    </div>
  );
}

function ResponseDiff({ diff }: { diff: string }) {
  if (!diff.trim()) return null;

  return (
    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] leading-relaxed">
      {diff.split("\n").map((line, i) => (
        <div
          key={i}
          className={
            line.startsWith("+") && !line.startsWith("+++")
              ? "bg-emerald-500/[0.07] text-emerald-400"
              : line.startsWith("-") && !line.startsWith("---")
                ? "bg-rose-500/[0.07] text-rose-400"
                : "text-slate-500"
          }
        >
          {line || " "}
        </div>
      ))}
    </pre>
  );
}

const scoreText = (score: number | null | undefined) =>
  score != null ? Number(score).toFixed(1) : "N/A";

export default function ComparePage() {
  const { data: runs, isLoading } = useQuery({
    queryKey: ["runs"],
    queryFn: () => getRuns(),
  });

  const [runA, setRunA] = useState<number | null>(null);
  const [runB, setRunB] = useState<number | null>(null);

  React.useEffect(() => {
    if (runs && runs.length > 0) {
      if (runA === null) setRunA(runs[0].id);
      if (runB === null) setRunB(runs.length > 1 ? runs[1].id : runs[0].id);
    }
  }, [runs, runA, runB]);

  const { data: comparison } = useQuery({
    queryKey: ["comparison", runA, runB],
    queryFn: () => getRunComparison(runA as number, runB as number),
    enabled: typeof runA === "number" && typeof runB === "number",
  });

  if (isLoading) {
    return <Loader />;
  }

  if (!runs || runs.length === 0) {
    return (
      <div className="space-y-6 animate-in fade-in-50 duration-500">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
            <GitCompare className="h-8 w-8 text-lime-500" /> Compare Runs
          </h1>
          <p className="text-slate-400 mt-1">
            Side-by-side comparison of two evaluation runs to analyze score differences and prompt outputs.
          </p>
        </div>
        <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
          <CardContent className="flex flex-col items-center justify-center py-16 px-4 text-center space-y-4">
            <div className="bg-slate-800/50 p-4 rounded-full text-slate-400">
              <GitCompare className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-semibold text-white">No runs available for comparison</h3>
            <p className="text-sm text-slate-400 max-w-sm">
              You need at least two completed evaluation runs to perform side-by-side comparisons.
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

  if (runs.length === 1) {
    return (
      <div className="space-y-6 animate-in fade-in-50 duration-500">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
            <GitCompare className="h-8 w-8 text-lime-500" /> Compare Runs
          </h1>
          <p className="text-slate-400 mt-1">
            Side-by-side comparison of two evaluation runs to analyze score differences and prompt outputs.
          </p>
        </div>
        <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
          <CardContent className="flex flex-col items-center justify-center py-16 px-4 text-center space-y-4">
            <div className="bg-slate-800/50 p-4 rounded-full text-slate-400">
              <GitCompare className="h-8 w-8" />
            </div>
            <h3 className="text-lg font-semibold text-white">Need one more run</h3>
            <p className="text-sm text-slate-400 max-w-sm">
              You have only 1 run ({runs[0].model}). Create a second evaluation run to compare results.
            </p>
            <Button
              asChild
              className="gap-2 bg-lime-500 hover:bg-lime-400 text-slate-950 font-semibold cursor-pointer"
            >
              <Link href="/dashboard/evaluate">
                <PlayCircle className="h-4 w-4" /> Create Another Run
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const selectedRunA = runs.find((r: Run) => r.id === runA) || runs[0];
  const selectedRunB =
    runs.find((r: Run) => r.id === runB) ||
    (runs.length > 1 ? runs[1] : runs[0]);

  const rows: ComparisonRow[] = comparison?.rows ?? [];
  const metaA = comparison?.run_a;
  const metaB = comparison?.run_b;
  const metrics = comparison?.metrics;
  const regression = comparison?.regression;
  const scoreDelta = metrics?.score_delta ?? null;
  const regressed = Boolean(regression?.regressed);
  const promptChanged =
    selectedRunA.prompt_version_id !== selectedRunB.prompt_version_id ||
    selectedRunA.system_prompt !== selectedRunB.system_prompt;
  const weightsChanged =
    JSON.stringify(selectedRunA.scorer_weights ?? null) !==
    JSON.stringify(selectedRunB.scorer_weights ?? null);

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-500">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
          <GitCompare className="h-8 w-8 text-lime-500" /> Compare Runs
        </h1>
        <p className="text-slate-400 mt-1">
          Side-by-side comparison of two evaluation runs to analyze score differences and prompt outputs.
        </p>
        {scoreDelta != null && (
          <p
            className={`mt-2 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
              regressed
                ? "border-rose-500/30 bg-rose-500/10 text-rose-400"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
            }`}
          >
            {regressed
              ? `Regression vs baseline: ${scoreDelta.toFixed(2)} (threshold ${regression?.threshold})`
              : scoreDelta > 0
                ? `Improved vs baseline: +${scoreDelta.toFixed(2)} (threshold ${regression?.threshold})`
                : `Within tolerance: ${scoreDelta.toFixed(2)} (threshold ${regression?.threshold})`}
          </p>
        )}
        {!comparison?.same_dataset && comparison && (
          <span className="ml-2 mt-2 inline-flex rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-400">
            Runs use different datasets
          </span>
        )}
        {(promptChanged || weightsChanged) && (
          <p className="mt-2 ml-2 inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-400">
            Prompt or scorer weights differ between these runs
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
          <CardHeader className="border-b border-slate-800/30 px-6 py-4 flex flex-row items-center justify-between">
            <CardTitle className="text-base font-semibold text-white">
              Run A · baseline ({selectedRunA.id})
            </CardTitle>
            <SearchableSelect value={runA} onChange={setRunA} allRuns={runs} />
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            <div className="flex justify-between items-center bg-slate-950/60 p-4 rounded-xl border border-slate-800/60">
              <div>
                <p className="text-xs text-slate-400">Model</p>
                <p className="font-mono text-indigo-400 text-sm">
                  {metaA?.model ?? selectedRunA.model}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Pass rate: {metrics ? `${metrics.pass_rate_a}%` : "n/a"} ·
                  failures: {metrics ? metrics.failures_a : "n/a"}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-400">Score</p>
                <p className="font-bold text-lime-400 text-lg">
                  ★ {scoreText(metaA?.avg_score ?? selectedRunA.avg_score)} / 5.0
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Cost:{" "}
              <span className="font-mono text-slate-400">
                {metaA?.cost_usd != null ? `$${metaA.cost_usd.toFixed(4)}` : "n/a"}
              </span>
            </p>

            <PromptSummary run={selectedRunA} />

            <div className="space-y-3">
              {rows.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Comparison pending...
                </p>
              ) : (
                rows.map((row) => (
                  <div
                    key={row.idx}
                    className="p-4 rounded-xl bg-slate-950/40 border border-slate-800 space-y-2"
                  >
                    <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Prompt #{row.idx + 1}</span>
                      <span className="text-lime-400 font-bold">
                        Score: {row.score_a ?? "N/A"}
                      </span>
                    </div>
                    <p className="text-xs text-white font-medium">{row.question}</p>
                    <p className="text-xs text-slate-300 bg-slate-900 p-2.5 rounded-lg border border-slate-800/80">
                      {row.response_a ?? "—"}
                    </p>
                    {row.reason_a && (
                      <p className="text-[11px] text-slate-400 italic">
                        Judge: {row.reason_a}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
          <CardHeader className="border-b border-slate-800/30 px-6 py-4 flex flex-row items-center justify-between">
            <CardTitle className="text-base font-semibold text-white">
              Run B · candidate ({selectedRunB.id})
            </CardTitle>
            <SearchableSelect value={runB} onChange={setRunB} allRuns={runs} />
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            <div className="flex justify-between items-center bg-slate-950/60 p-4 rounded-xl border border-slate-800/60">
              <div>
                <p className="text-xs text-slate-400">Model</p>
                <p className="font-mono text-indigo-400 text-sm">
                  {metaB?.model ?? selectedRunB.model}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Pass rate: {metrics ? `${metrics.pass_rate_b}%` : "n/a"} ·
                  failures: {metrics ? metrics.failures_b : "n/a"}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-400">Score</p>
                <p className="font-bold text-lime-400 text-lg">
                  ★ {scoreText(metaB?.avg_score ?? selectedRunB.avg_score)} / 5.0
                </p>
                {scoreDelta != null && (
                  <p
                    className={`font-mono text-xs ${
                      regressed ? "text-rose-400" : "text-emerald-400"
                    }`}
                  >
                    {scoreDelta > 0 ? "+" : ""}
                    {scoreDelta.toFixed(2)} vs baseline
                  </p>
                )}
              </div>
            </div>
            <p className="text-xs text-slate-500">
              Cost:{" "}
              <span className="font-mono text-slate-400">
                {metaB?.cost_usd != null ? `$${metaB.cost_usd.toFixed(4)}` : "n/a"}
              </span>
              {metrics?.cost_delta != null && (
                <span className="ml-2 font-mono text-slate-500">
                  ({metrics.cost_delta > 0 ? "+" : ""}
                  {metrics.cost_delta.toFixed(4)} vs baseline)
                </span>
              )}
            </p>

            <PromptSummary run={selectedRunB} />

            <div className="space-y-3">
              {rows.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  Comparison pending...
                </p>
              ) : (
                rows.map((row) => (
                  <div
                    key={row.idx}
                    className="p-4 rounded-xl bg-slate-950/40 border border-slate-800 space-y-2"
                  >
                    <div className="flex justify-between items-center text-xs text-slate-400">
                      <span>Prompt #{row.idx + 1}</span>
                      <span className="text-lime-400 font-bold">
                        Score: {row.score_b ?? "N/A"}
                        {row.score_delta != null && row.score_delta !== 0 && (
                          <span
                            className={`ml-1.5 font-mono text-xs ${
                              row.score_delta < 0
                                ? "text-rose-400"
                                : "text-emerald-400"
                            }`}
                          >
                            ({row.score_delta > 0 ? "+" : ""}
                            {row.score_delta.toFixed(1)})
                          </span>
                        )}
                      </span>
                    </div>
                    <p className="text-xs text-white font-medium">{row.question}</p>
                    <p className="text-xs text-slate-300 bg-slate-900 p-2.5 rounded-lg border border-slate-800/80">
                      {row.response_b ?? "—"}
                    </p>
                    <ResponseDiff diff={row.response_diff} />
                    {row.reason_b && (
                      <p className="text-[11px] text-slate-400 italic">
                        Judge: {row.reason_b}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
