import { render, screen, waitFor, queryClient } from "./test-utils";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/libs/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    interceptors: { request: { use: vi.fn() } },
  },
}));

import { api } from "@/libs/api";
import ComparePage from "../app/dashboard/compare/page";

const mockGet = vi.mocked(api.get);

const mockRuns = [
  {
    id: 1,
    dataset_id: 1,
    model: "gemini-3.5-flash-lite",
    system_prompt: "You are helpful",
    judge_model: "gemini-3.5-flash-lite",
    avg_score: 4.5,
    total: 2,
    status: "Completed",
    created_at: "2026-01-01T00:00:00Z",
    datasetName: "Test Dataset",
    results: [
      { id: 0, idx: 0, question: "What is 2+2?", expected: "4", response: "4", score: 5.0, reason: "Correct" },
      { id: 1, idx: 1, question: "Capital of France?", expected: "Paris", response: "Paris", score: 4.0, reason: "Good" },
    ],
  },
  {
    id: 2,
    dataset_id: 1,
    model: "gemini-1.5-pro",
    system_prompt: "You are helpful",
    judge_model: "gemini-3.5-flash-lite",
    avg_score: 3.8,
    total: 2,
    status: "Completed",
    created_at: "2026-01-02T00:00:00Z",
    datasetName: "Test Dataset",
    results: [
      { id: 0, idx: 0, question: "What is 2+2?", expected: "4", response: "5", score: 1.0, reason: "Wrong" },
      { id: 1, idx: 1, question: "Capital of France?", expected: "Paris", response: "Paris", score: 5.0, reason: "Correct" },
    ],
  },
];

const runPage = { items: mockRuns, total: mockRuns.length, limit: 50, offset: 0 };

describe("ComparePage", () => {
  beforeEach(() => {
    queryClient.clear();
    mockGet.mockReset();
  });

  it("shows loading state while fetching runs", () => {
    mockGet.mockReturnValue(new Promise(() => {}));
    render(<ComparePage />);
    const loadingTexts = screen.getAllByText(/loading.../i);
    expect(loadingTexts.length).toBeGreaterThan(0);
  });

  it("renders without crashing with empty runs", async () => {
    mockGet.mockResolvedValue({
      data: { items: [], total: 0, limit: 50, offset: 0 },
    });
    render(<ComparePage />);
    await waitFor(() =>
      expect(screen.getByText(/no runs available for comparison/i)).toBeInTheDocument()
    );
  });

  it("renders without crashing with runs data", async () => {
    mockGet.mockResolvedValue({ data: runPage });
    render(<ComparePage />);
    await waitFor(() => expect(screen.getByText(/compare/i)).toBeInTheDocument());
  });

  it("renders run selector buttons", async () => {
    mockGet.mockResolvedValue({ data: runPage });
    render(<ComparePage />);
    await waitFor(() =>
      expect(screen.getAllByRole("button").length).toBeGreaterThan(0)
    );
  });

  it("shows the regression banner and deltas from the compare endpoint", async () => {
    const comparison = {
      run_a: { ...mockRuns[0], avg_score: 4.2, cost_usd: 0.2, unpriced: false },
      run_b: { ...mockRuns[1], avg_score: 3.5, cost_usd: 0.3, unpriced: false },
      same_dataset: true,
      metrics: {
        pass_rate_a: 80,
        pass_rate_b: 50,
        pass_rate_delta: -30,
        scored_a: 5,
        scored_b: 5,
        failures_a: 0,
        failures_b: 1,
        score_delta: -0.7,
        cost_delta: 0.1,
      },
      regression: { regressed: true, delta: -0.7, threshold: 0.5 },
      rows: [
        {
          idx: 0,
          question: "What is 2+2?",
          expected: "4",
          response_a: "4",
          response_b: "five",
          reason_a: "ok",
          reason_b: "wrong",
          score_a: 4,
          score_b: 3,
          score_delta: -1,
          status: "regressed",
          response_diff: "--- run #1\n+++ run #2\n-4\n+five\n",
        },
      ],
    };
    mockGet.mockImplementation((url: string) =>
      Promise.resolve({
        data: url.includes("/compare") ? comparison : runPage,
      }),
    );

    render(<ComparePage />);

    await waitFor(() =>
      expect(screen.getByText(/Regression vs baseline/i)).toBeInTheDocument(),
    );
    expect(screen.getByText(/-0.70 vs baseline/)).toBeInTheDocument();
    expect(screen.getByText("+five")).toBeInTheDocument();
  });
});
