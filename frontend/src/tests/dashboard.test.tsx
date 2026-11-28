import { render, screen, waitFor, queryClient } from "./test-utils";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

vi.mock("@/libs/api", () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    interceptors: { request: { use: vi.fn() } },
  },
}));

import { api } from "@/libs/api";
import OverviewPage from "../app/dashboard/page";

const mockGet = vi.mocked(api.get);

const usage = {
  days: 30,
  totals: {
    runs: 3,
    prompt_tokens: 1000,
    completion_tokens: 250,
    cost_usd: 0.42,
    unpriced_runs: 1,
    estimated: true,
  },
  datasets: [
    {
      dataset_id: 1,
      dataset_name: "QA",
      runs: 3,
      prompt_tokens: 1000,
      completion_tokens: 250,
      cost_usd: 0.42,
      unpriced_runs: 1,
    },
  ],
  daily: [{ date: "2026-11-27", runs: 3, tokens: 1250, cost_usd: 0.42 }],
};

describe("OverviewPage", () => {
  beforeEach(() => {
    queryClient.clear();
    mockGet.mockReset();
  });

  it("renders totals, pricing caveat and per-dataset row", async () => {
    mockGet.mockResolvedValue({ data: usage });

    render(<OverviewPage />);

    await waitFor(() =>
      expect(screen.getByText(/Overview/i)).toBeInTheDocument(),
    );
    expect(screen.getAllByText(/1.?250/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("$0.4200").length).toBeGreaterThan(0);
    expect(screen.getByText(/partially priced/i)).toBeInTheDocument();
    expect(screen.getByText("QA")).toBeInTheDocument();
  });

  it("shows empty states when there is no usage", async () => {
    mockGet.mockResolvedValue({
      data: {
        days: 30,
        totals: {
          runs: 0,
          prompt_tokens: 0,
          completion_tokens: 0,
          cost_usd: 0,
          unpriced_runs: 0,
          estimated: false,
        },
        datasets: [],
        daily: [],
      },
    });

    render(<OverviewPage />);

    await waitFor(() =>
      expect(
        screen.getByText(/No usage yet. Run an evaluation/i),
      ).toBeInTheDocument(),
    );
    expect(screen.getByText(/No dataset usage/i)).toBeInTheDocument();
  });
});
