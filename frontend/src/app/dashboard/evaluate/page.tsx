"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  PlayCircle,
  Cpu,
  Database,
  Search,
  RefreshCw,
  Galaxy,
  Zap,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getDatasets } from "@/api/datasets";
import { getPromptRegistry } from "@/api/prompts";
import { Dataset, ScorerWeights } from "@/types";
import { createRun } from "@/api/run";
import { getModels, syncModels } from "@/api/models";
import { ModelCatalogItem } from "@/api/models";
import { PromptSelector } from "@/components/prompts/PromptSelector";
import { useAppContext } from "@/libs/AppProvider";
import { useDebounced } from "@/libs/useDebounced";
import SearchSelect from "@/components/SearchSelect";

const PROVIDER_OPTIONS = [
  {
    value: "google",
    label: "Google",
    color: "text-indigo-400",
    bg: "bg-indigo-500/10",
  },
  {
    value: "openai",
    label: "OpenAI",
    color: "text-slate-300",
    bg: "bg-slate-500/10",
  },
  {
    value: "anthropic",
    label: "Anthropic",
    color: "text-indigo-300",
    bg: "bg-indigo-500/10",
  },
  {
    value: "ollama",
    label: "Ollama",
    color: "text-emerald-400",
    bg: "bg-emerald-500/10",
  },
];

const DEFAULT_SCORER_WEIGHTS = { rule: 0.3, llm: 0.4, semantic: 0.3 };

function formatScorerWeights(weights?: ScorerWeights | null) {
  const w = weights ?? DEFAULT_SCORER_WEIGHTS;
  return `rule ${Math.round(w.rule * 100)}% · LLM ${Math.round(w.llm * 100)}% · semantic ${Math.round(w.semantic * 100)}%`;
}

export default function EvaluatePage() {
  const [datasetSearch, setDatasetSearch] = useState("");
  const debouncedDatasetSearch = useDebounced(datasetSearch);
  const [selectedDataset, setSelectedDataset] = useState<number>(0);
  const queryClient = useQueryClient();
  const router = useRouter();
  const [modelName, setModelName] = useState("gemini-3.5-flash-lite");
  const [judgemodelName, setJudgeModelName] = useState("gemini-3.5-flash-lite");
  const [providerName, setProviderName] = useState("google");
  const [judgeProviderName, setJudgeProviderName] = useState("google");
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState("http://localhost:11434");
  const [ollamaBaseUrlJudge, setOllamaBaseUrlJudge] = useState(
    "http://localhost:11434",
  );
  const [selectedRegistryId, setSelectedRegistryId] = useState<
    number | undefined
  >(undefined);
  const [selectedVersionId, setSelectedVersionId] = useState<
    number | undefined
  >(undefined);
  const [modelSearch, setModelSearch] = useState("");
  const [judgeModelSearch, setJudgeModelSearch] = useState("");
  const [systemPrompt, setSystemPrompt] = useState(
    "You are an expert AI judge evaluating responses based on accuracy, helpfulness, and tone.",
  );
  const [judgeSystemPrompt, setJudgeSystemPrompt] = useState(
    "You are an expert AI judge evaluating responses based on accuracy, helpfulness, and tone.",
  );
  const { user } = useAppContext();

  const {
    data: datasets,
    isLoading: datasetsLoading,
    error: datasetsError,
  } = useQuery({
    queryKey: ["datasets", "picker", debouncedDatasetSearch],
    queryFn: () =>
      getDatasets({ searchQuery: debouncedDatasetSearch, limit: 50 }),
    select: (data) => data.items,
  });

  const selectedDatasetObj = datasets?.find(
    (d: Dataset) => d.id === selectedDataset,
  );

  const {
    data: allModels = [],
    isLoading: modelsLoading,
    refetch: refetchModels,
  } = useQuery({
    queryKey: ["models"],
    queryFn: () => getModels(),
  });

  const syncMutation = useMutation({
    mutationFn: syncModels,
    onSuccess: (data) => {
      if (data.errors && data.errors.length > 0) {
        const errorMsg = data.errors
          .map((e: any) =>
            Object.entries(e)
              .map(([k, v]) => `${k}: ${v}`)
              .join(", "),
          )
          .join("; ");
        toast.warning(
          `Models synced (${data.count}). Some providers failed: ${errorMsg}`,
        );
      } else {
        toast.success(`Models synced successfully (${data.count} models)`);
      }
      refetchModels();
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to sync models");
    },
  });

  const filteredRunnerModels = allModels.filter((m: ModelCatalogItem) => {
    const matchesProvider = m.provider === providerName;
    const matchesSearch =
      m.name.toLowerCase().includes(modelSearch.toLowerCase()) ||
      m.id.toLowerCase().includes(modelSearch.toLowerCase());
    return matchesProvider && matchesSearch;
  });

  const filteredJudgeModels = allModels.filter((m: ModelCatalogItem) => {
    const matchesProvider = m.provider === judgeProviderName;
    const matchesSearch =
      m.name.toLowerCase().includes(judgeModelSearch.toLowerCase()) ||
      m.id.toLowerCase().includes(judgeModelSearch.toLowerCase());
    return matchesProvider && matchesSearch;
  });

  useEffect(() => {
    if (
      datasets &&
      datasets.length > 0 &&
      (!selectedDataset ||
        !datasets.some((d: Dataset) => d.id === selectedDataset))
    ) {
      setSelectedDataset(datasets[0].id);
    }
  }, [datasets, selectedDataset]);

  const { data: promptVersionContent, isLoading: promptVersionLoading } =
    useQuery({
      queryKey: ["promptVersion", selectedRegistryId, selectedVersionId],
      queryFn: async () => {
        if (!selectedRegistryId || !selectedVersionId) return "";
        const registry = await getPromptRegistry(selectedRegistryId);
        const version = registry?.versions?.find(
          (v: any) => v.id === selectedVersionId,
        );
        return version?.content || "";
      },
      enabled: Boolean(selectedRegistryId && selectedVersionId),
    });

  const { mutate: runEvaluation, isPending } = useMutation({
    mutationKey: ["runEvaluation"],
    mutationFn: () =>
      createRun({
        dataset_id: selectedDataset,
        model: modelName,
        system_prompt: promptVersionContent || systemPrompt,
        prompt_version_id: selectedVersionId,
        judge_model: judgemodelName,
        provider: providerName,
        judge_provider: judgeProviderName,
        ollama_base_url: providerName === "ollama" ? ollamaBaseUrl : undefined,
        ollama_base_url_judge:
          judgeProviderName === "ollama" ? ollamaBaseUrlJudge : undefined,
      }),
    onMutate: () => {
      // navigate as soon as the request is fired, not when it answers
      toast.success("Evaluation run started successfully!");
      router.push("/dashboard/runs");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["runs"] });
    },
    onError: (error: any) => {
      toast.error(
        error?.response?.data?.error || "Failed to start evaluation run",
      );
    },
  });

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-500 max-w-5xl mx-auto">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
          <Zap className="h-8 w-8 text-lime-500" /> Model Configuration
        </h1>
        <p className="text-slate-400 mt-1">
          Choose runner and judge models. Each can use a different provider.
        </p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Runner Model Card */}
        <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
          <CardHeader className="border-b border-slate-800/30 px-6 py-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-indigo-400" /> Runner Model
                </CardTitle>
                <CardDescription className="text-slate-500 text-sm">
                  Model that generates answers
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => syncMutation.mutate()}
                disabled={syncMutation.isPending}
                className="gap-2 bg-slate-800/50 border-slate-700 text-slate-300 hover:bg-slate-700 hover:text-white cursor-pointer disabled:opacity-50"
              >
                {syncMutation.isPending ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    Syncing...
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    Sync Models
                  </>
                )}
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-6 space-y-5">
            <div className="space-y-2">
              <Label className="text-slate-300 font-medium">Provider</Label>
              <div className="relative">
                <select
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-950/60 border border-slate-800/60 rounded-xl text-white text-sm focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  {PROVIDER_OPTIONS.map((p) => (
                    <option key={p.value} value={p.value} className={p.bg}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {providerName === "ollama" && (
              <div className="space-y-2">
                <Label className="text-slate-300 font-medium">
                  Ollama Base URL
                </Label>
                <div className="relative">
                  <Galaxy className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="http://localhost:11434"
                    value={ollamaBaseUrl}
                    onChange={(e) => setOllamaBaseUrl(e.target.value)}
                    className="bg-slate-950/60 border border-slate-800 text-white text-sm h-10"
                  />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Your local Ollama instance URL
                </p>
              </div>
            )}

            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder="Search models..."
                className="pl-10 bg-slate-950 border-slate-800 text-white text-sm h-10"
              />
            </div>
            <div className="relative">
              <Galaxy className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <select
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="w-full pl-10 pr-4 py-3 bg-slate-950/60 border border-slate-800/60 rounded-xl text-white text-sm focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                {filteredRunnerModels.length === 0 ? (
                  <option disabled value="" className="text-slate-500">
                    No models found. Sync models first.
                  </option>
                ) : (
                  filteredRunnerModels.map((m: ModelCatalogItem) => (
                    <option
                      key={m.id}
                      value={m.id}
                      className="bg-slate-900 text-white"
                    >
                      {m.name} ({m.provider})
                    </option>
                  ))
                )}
              </select>
            </div>
            {filteredRunnerModels.length > 0 && (
              <p className="text-xs text-slate-500">
                {filteredRunnerModels.length} model
                {filteredRunnerModels.length !== 1 ? "s" : ""} available
              </p>
            )}
          </CardContent>
        </Card>

        {/* Judge Model Card */}
        <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
          <CardHeader className="border-b border-slate-800/30 px-6 py-4">
            <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-purple-400" /> Judge Model
            </CardTitle>
            <CardDescription className="text-slate-500 text-sm">
              Model that evaluates answers
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 space-y-5">
            <div className="space-y-2">
              <Label className="text-slate-300 font-medium">Provider</Label>
              <div className="relative">
                <select
                  value={judgeProviderName}
                  onChange={(e) => setJudgeProviderName(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-950/60 border border-slate-800/60 rounded-xl text-white text-sm focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  {PROVIDER_OPTIONS.map((p) => (
                    <option key={p.value} value={p.value} className={p.bg}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {judgeProviderName === "ollama" && (
              <div className="space-y-2">
                <Label className="text-slate-300 font-medium">
                  Ollama Base URL
                </Label>
                <div className="relative">
                  <Galaxy className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <Input
                    placeholder="http://localhost:11434"
                    value={ollamaBaseUrlJudge}
                    onChange={(e) => setOllamaBaseUrlJudge(e.target.value)}
                    className="bg-slate-950/60 border border-slate-800 text-white text-sm h-10"
                  />
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Your local Ollama instance URL
                </p>
              </div>
            )}

            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                value={judgeModelSearch}
                onChange={(e) => setJudgeModelSearch(e.target.value)}
                placeholder="Search models..."
                className="pl-10 bg-slate-950 border-slate-800 text-white text-sm h-10"
              />
            </div>
            <div className="relative">
              <Galaxy className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <select
                value={judgemodelName}
                onChange={(e) => setJudgeModelName(e.target.value)}
                className="w-full pl-10 pr-4 py-3 bg-slate-950/60 border border-slate-800/60 rounded-xl text-white text-sm focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                {filteredJudgeModels.length === 0 ? (
                  <option disabled value="" className="text-slate-500">
                    No models found. Sync models first.
                  </option>
                ) : (
                  filteredJudgeModels.map((m: ModelCatalogItem) => (
                    <option
                      key={m.id}
                      value={m.id}
                      className="bg-slate-900 text-white"
                    >
                      {m.name} ({m.provider})
                    </option>
                  ))
                )}
              </select>
            </div>
            {filteredJudgeModels.length > 0 && (
              <p className="text-xs text-slate-500">
                {filteredJudgeModels.length} model
                {filteredJudgeModels.length !== 1 ? "s" : ""} available
              </p>
            )}
          </CardContent>
        </Card>
      </div>
      <Card className="bg-slate-900/80 border-slate-800/30 backdrop-blur-xl shadow-2xl rounded-2xl overflow-hidden">
        <CardHeader className="border-b border-slate-800/30 px-6 py-4">
          <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
            <Database className="h-4 w-4 text-lime-400" /> Dataset & Prompt
          </CardTitle>
        </CardHeader>
        <CardContent className="p-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2">
              <Label className="text-slate-300 font-medium">Dataset</Label>
              <SearchSelect
                value={selectedDataset > 0 ? selectedDataset : null}
                onChange={setSelectedDataset}
                options={(datasets ?? []).map((d: Dataset) => ({
                  id: d.id,
                  label: d.name,
                  hint: `${d.item_count} items`,
                }))}
                search={datasetSearch}
                onSearch={setDatasetSearch}
                selectedLabel={selectedDatasetObj?.name}
                placeholder="Select dataset"
                searchPlaceholder="Search datasets..."
                ariaLabel="Select dataset"
                loading={datasetsLoading}
              />
              <p className="text-xs text-slate-500">
                Scorer weights:{" "}
                <span className="font-mono text-slate-400">
                  {formatScorerWeights(selectedDatasetObj?.scorer_weights)}
                </span>{" "}
                ·{" "}
                <Link
                  href="/dashboard/datasets"
                  className="text-indigo-400 transition-colors hover:text-indigo-300"
                >
                  edit
                </Link>
              </p>
            </div>

            <div className="space-y-2">
              <Label className="text-slate-300 font-medium">
                System Prompt
              </Label>
              <PromptSelector
                selectedRegistryId={selectedRegistryId}
                selectedVersionId={selectedVersionId}
                onChange={(registryId, versionId) => {
                  setSelectedRegistryId(registryId);
                  setSelectedVersionId(versionId);
                }}
                className="w-full"
              />
              {promptVersionContent && !promptVersionLoading ? (
                <>
                  <p className="text-xs text-slate-500 mt-1">
                    Using prompt version content as system prompt.
                  </p>
                  <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 mt-2 max-h-64 overflow-y-auto">
                    <p className="text-xs text-slate-400 font-mono truncate">
                      {promptVersionContent}
                    </p>
                  </div>
                </>
              ) : promptVersionLoading ? (
                <p className="text-xs text-slate-400 mt-1">
                  Loading prompt version...
                </p>
              ) : null}
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-slate-300 font-medium">
              AI Judge System Prompt
            </Label>
            <Textarea
              value={judgeSystemPrompt}
              onChange={(e) => setJudgeSystemPrompt(e.target.value)}
              className="bg-slate-950/60 border border-slate-800 text-white min-h-[100px] resize-none"
              placeholder="Enter judge rubric instructions..."
            />
          </div>
        </CardContent>
      </Card>
      <div className="pt-4 flex justify-end">
        <Button
          onClick={() => runEvaluation()}
          disabled={isPending}
          className="gap-2 bg-lime-500 hover:bg-lime-400 text-slate-950 font-bold px-8 py-3 shadow-lg shadow-lime-500/20 cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isPending ? (
            <>
              <RefreshCw className="h-5 w-5 animate-spin" /> Processing...
            </>
          ) : (
            <>
              <PlayCircle className="h-5 w-5" /> Start Evaluation Run
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
