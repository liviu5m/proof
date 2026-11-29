import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/libs/api", () => ({
  api: {
    post: vi.fn(),
    get: vi.fn(),
  },
}));

import { api } from "@/libs/api";
import { createRun, getRun, getRuns } from "../api/run";

const mockPost = vi.mocked(api.post);
const mockGet = vi.mocked(api.get);

describe("run API", () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockGet.mockReset();
  });

  it("createRun posts run data to /api/runs/", async () => {
    mockPost.mockResolvedValueOnce({ data: { id: 1 } });

    const res = await createRun({
      dataset_id: 1,
      model: "gemini-3.5-flash-lite",
      system_prompt: "You are a judge.",
      judge_model: "gemini-3.5-flash-lite",
      provider: "google",
      judge_provider: "google",
    });

    expect(mockPost).toHaveBeenCalledWith("/api/runs/", {
      dataset_id: 1,
      model: "gemini-3.5-flash-lite",
      system_prompt: "You are a judge.",
      judge_model: "gemini-3.5-flash-lite",
      provider: "google",
      judge_provider: "google",
    });
    expect(res).toEqual({ id: 1 });
  });

  it("getRuns gets runs without params", async () => {
    mockGet.mockResolvedValueOnce({
      data: { items: [], total: 0, limit: 20, offset: 0 },
    });

    await getRuns();

    expect(mockGet).toHaveBeenCalledWith("/api/runs/", { params: {} });
  });

  it("getRuns passes search, filters and pagination", async () => {
    const page = { items: [], total: 3, limit: 10, offset: 20 };
    mockGet.mockResolvedValueOnce({ data: page });

    const params = {
      search: "test",
      status: "Completed",
      sort: "avg_score" as const,
      order: "asc" as const,
      limit: 10,
      offset: 20,
    };
    const res = await getRuns(params);

    expect(mockGet).toHaveBeenCalledWith("/api/runs/", { params });
    expect(res).toEqual(page);
  });

  it("getRun fetches one run", async () => {
    mockGet.mockResolvedValueOnce({ data: { id: 7, results: [] } });

    const res = await getRun(7);

    expect(mockGet).toHaveBeenCalledWith("/api/runs/7");
    expect(res.id).toBe(7);
  });
});
