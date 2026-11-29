import { api } from "@/libs/api";
import {
  Paginated,
  Run,
  RunComparison,
  RunData,
  TokenUsage,
  UsageSummary,
} from "@/types";

export interface RunListParams {
  search?: string;
  status?: string;
  sort?: "created_at" | "avg_score";
  order?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export async function createRun(data: RunData) {
  const response = await api.post("/api/runs/", data);
  return response.data;
}

export async function getRuns(
  params: RunListParams = {},
): Promise<Paginated<Run>> {
  const response = await api.get<Paginated<Run>>("/api/runs/", { params });
  return response.data;
}

export async function getRun(runId: number): Promise<Run> {
  const response = await api.get<Run>(`/api/runs/${runId}`);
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
