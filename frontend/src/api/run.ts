import { api } from "@/libs/api";
import { RunComparison, RunData, TokenUsage, UsageSummary } from "@/types";

export async function createRun(data: RunData) {
  const response = await api.post("/api/runs/", data);
  return response.data;
}

export async function getRuns(search?: string) {
  const response = await api.get("/api/runs/", { params: search ? { search } : {} });
  return response.data;
}

export async function getRunCost(runId: number): Promise<TokenUsage> {
  const response = await api.get(`/api/runs/${runId}/cost`);
  return response.data;
}

export async function exportRun(
  runId: number,
  format: "csv" | "json",
): Promise<Blob> {
  const response = await api.get(`/api/runs/${runId}/export`, {
    params: { format },
    responseType: "blob",
  });
  return response.data as Blob;
}

export async function getRunComparison(
  runA: number,
  runB: number,
): Promise<RunComparison> {
  const response = await api.get<RunComparison>("/api/runs/compare", {
    params: { run_a: runA, run_b: runB },
  });
  return response.data;
}

export async function getUsage(days = 30): Promise<UsageSummary> {
  const response = await api.get<UsageSummary>("/api/runs/usage", {
    params: { days },
  });
  return response.data;
}
