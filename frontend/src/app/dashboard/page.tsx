"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { eachDayOfInterval, format, subDays } from "date-fns";
import { BarChart3, DollarSign, Hash, PlayCircle } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Loader from "@/components/Loader";
import { getUsage } from "@/api/run";

const money = (value: number) => `$${value.toFixed(4)}`;
const count = (value: number) => value.toLocaleString();

export default function OverviewPage() {
  const [metric, setMetric] = useState<"cost" | "tokens">("cost");
  const { data, isLoading, error } = useQuery({
    queryKey: ["usage"],
    queryFn: () => getUsage(30),
  });

  if (isLoading) return <Loader />;

  if (error || !data) {
    return (
      <p className="py-16 text-center text-sm text-red-400">
        Failed to load usage.
      </p>
    );
  }

  const { totals, datasets, daily } = data;
  const totalTokens = totals.prompt_tokens + totals.completion_tokens;
  const byDay = new Map(daily.map((entry) => [entry.date, entry]));
  // zero-fill the window so quiet days still show on the axis
  const series = eachDayOfInterval({
    start: subDays(new Date(), data.days - 1),
    end: new Date(),
  }).map((date) => {
    const key = format(date, "yyyy-MM-dd");
    const entry = byDay.get(key);
    return {
      date: key,
      runs: entry?.runs ?? 0,
      tokens: entry?.tokens ?? 0,
      cost_usd: entry?.cost_usd ?? 0,
    };
  });
  const valueOf = (entry: (typeof series)[number]) =>
    metric === "cost" ? entry.cost_usd : entry.tokens;
  const maxValue = Math.max(...series.map(valueOf), 1);
  const pricingLabel =
    totals.unpriced_runs > 0
      ? `partially priced · ${totals.unpriced_runs} unpriced`
      : totals.estimated
        ? "estimated"
        : "from model catalog";

  const stats = [
    {
      label: "Estimated cost",
      value: money(totals.cost_usd),
      hint: pricingLabel,
      icon: DollarSign,
    },
    {
      label: "Runs",
      value: count(totals.runs),
      hint: `last ${data.days} days`,
      icon: BarChart3,
    },
    {
      label: "Tokens",
      value: count(totalTokens),
      hint: `${count(totals.prompt_tokens)} in / ${count(totals.completion_tokens)} out`,
      icon: Hash,
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6 animate-in fade-in-50 duration-500">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
            <BarChart3 className="h-5 w-5 text-lime-500" />
            Overview
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Usage and estimated model spend for the last {data.days} days.
          </p>
        </div>
        <Button
          asChild
          className="gap-2 bg-lime-500 font-semibold text-slate-950 hover:bg-lime-400"
        >
          <Link href="/dashboard/evaluate">
            <PlayCircle className="h-4 w-4" /> New evaluation
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {stats.map((stat) => (
          <Card
            key={stat.label}
            className="border-slate-800/30 bg-slate-900/80 backdrop-blur-xl"
          >
            <CardContent className="px-5 py-4">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-slate-500">
                <stat.icon className="h-3.5 w-3.5" /> {stat.label}
              </p>
              <p className="mt-1.5 truncate text-2xl font-semibold text-white">
                {stat.value}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                {stat.hint}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="overflow-hidden rounded-2xl border-slate-800 bg-slate-900/70">
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="space-y-1">
            <CardTitle className="text-base font-semibold text-white">
              Usage trend
            </CardTitle>
            <CardDescription className="text-xs text-slate-400">
              Daily {metric === "cost" ? "estimated spend" : "tokens"} across
              all runs.
            </CardDescription>
          </div>
          <div
            role="group"
            aria-label="Trend metric"
            className="flex rounded-lg border border-slate-800 p-0.5"
          >
            {(
              [
                ["cost", "Cost"],
                ["tokens", "Tokens"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={metric === value}
                onClick={() => setMetric(value)}
                className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                  metric === value
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="p-5">
          {totals.runs === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">
              No usage yet. Run an evaluation to see usage here.
            </p>
          ) : (
            <div
              role="list"
              aria-label={`Daily ${metric === "cost" ? "cost" : "token"} usage`}
              className="space-y-2.5"
            >
              {series.map((entry) => {
                const value = valueOf(entry);
                return (
                  <div
                    key={entry.date}
                    role="listitem"
                    className="grid grid-cols-[5rem_minmax(0,1fr)_5rem] items-center gap-3 text-xs"
                  >
                    <span className="font-mono text-slate-400">
                      {entry.date.slice(5)}
                      <span className="sr-only">: </span>
                    </span>
                    <div
                      className="h-2 overflow-hidden rounded bg-slate-800"
                      role="img"
                      aria-label={`${entry.date}: ${entry.runs} run(s), ${count(entry.tokens)} tokens, ${money(entry.cost_usd)}`}
                    >
                      <div
                        className="h-2 rounded bg-lime-500"
                        style={{
                          width: `${Math.max(
                            (value / maxValue) * 100,
                            value > 0 ? 2 : 0,
                          )}%`,
                        }}
                      />
                    </div>
                    <span className="text-right font-mono text-lime-400">
                      {metric === "cost" ? money(entry.cost_usd) : count(entry.tokens)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden rounded-2xl border-slate-800 bg-slate-900/70">
        <CardHeader className="border-b border-slate-800 px-5 py-4">
          <CardTitle className="text-base font-semibold text-white">
            Cost by dataset
          </CardTitle>
          <CardDescription className="text-xs text-slate-500">
            Where the tokens went in the selected window.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {datasets.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">
              No dataset usage in this window.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-800/60 text-left text-xs uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3 font-medium">Dataset</th>
                    <th className="px-5 py-3 font-medium">Runs</th>
                    <th className="px-5 py-3 font-medium">Tokens</th>
                    <th className="px-5 py-3 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {datasets.map((entry) => (
                    <tr
                      key={entry.dataset_id}
                      className="border-b border-slate-800/40 last:border-0"
                    >
                      <td className="max-w-[18rem] truncate px-5 py-3 text-white">
                        {entry.dataset_name}
                      </td>
                      <td className="px-5 py-3 text-slate-300">{entry.runs}</td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-400">
                        {count(entry.prompt_tokens + entry.completion_tokens)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-lime-400">
                        {money(entry.cost_usd)}
                        {entry.unpriced_runs > 0 && (
                          <span className="ml-2 text-[10px] text-amber-400">
                            {entry.unpriced_runs} unpriced
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
