"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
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
  const maxCost = Math.max(...daily.map((entry) => entry.cost_usd), 0.0001);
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
        <CardHeader className="border-b border-slate-800 px-5 py-4">
          <CardTitle className="text-base font-semibold text-white">
            Cost trend
          </CardTitle>
          <CardDescription className="text-xs text-slate-500">
            Daily estimated spend across all runs.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-5">
          {daily.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              No usage yet. Run an evaluation to see cost here.
            </p>
          ) : (
            <div className="space-y-2.5">
              {daily.map((entry) => (
                <div
                  key={entry.date}
                  title={`${entry.runs} run(s) · ${count(entry.tokens)} tokens`}
                  className="grid grid-cols-[6rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-xs"
                >
                  <span className="font-mono text-slate-400">{entry.date}</span>
                  <div className="h-2 overflow-hidden rounded bg-slate-800">
                    <div
                      className="h-2 rounded bg-lime-500"
                      style={{
                        width: `${Math.max((entry.cost_usd / maxCost) * 100, entry.cost_usd > 0 ? 2 : 0)}%`,
                      }}
                    />
                  </div>
                  <span className="text-right font-mono text-lime-400">
                    {money(entry.cost_usd)}
                  </span>
                </div>
              ))}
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
