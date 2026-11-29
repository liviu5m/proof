import { render, screen, waitFor, fireEvent, act, queryClient } from "./test-utils";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/api/run", () => ({
  getRuns: vi.fn(),
  getRun: vi.fn(),
  getRunCost: vi.fn(),
  exportRun: vi.fn(),
}));

import * as runApi from "@/api/run";
import { toast } from "sonner";
import RunsPage from "../app/dashboard/runs/page";

const getRuns = vi.mocked(runApi.getRuns);
const getRun = vi.mocked(runApi.getRun);
const getRunCost = vi.mocked(runApi.getRunCost);
const exportRun = vi.mocked(runApi.exportRun);

const cost = {
  prompt_tokens: 10,
  completion_tokens: 20,
  cost_usd: 0.0123,
  input_cost_per_1m: 1,
  output_cost_per_1m: 2,
  cached_tokens: 0,
  reasoning_tokens: 0,
  total_latency_s: 1,
  total_attempts: 1,
  usage_estimated: false,
  pricing: "estimated",
};

function makeRun(overrides: Record<string, unknown> = {}) {
  return {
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
    cost_usd: 0.0123,
    pricing: "estimated",
    ...overrides,
  };
}

function envelope(items = [makeRun()], total = items.length) {
  return { items, total, limit: 10, offset: 0 };
}

async function renderReady(items = [makeRun()]) {
  getRuns.mockResolvedValue(envelope(items) as never);
  render(<RunsPage />);
  await screen.findAllByText("Test Dataset");
}

describe("RunsPage filters and actions", () => {
  beforeEach(() => {
    queryClient.clear();
    getRuns.mockReset();
    getRun.mockReset();
    getRunCost.mockReset();
    exportRun.mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(toast.success).mockReset();
    getRun.mockResolvedValue({ results: [] } as never);
    getRunCost.mockResolvedValue(cost as never);
  });

  it("sends the status filter", async () => {
    await renderReady();
    fireEvent.change(screen.getByLabelText(/filter by status/i), {
      target: { value: "Failed" },
    });
    await waitFor(() =>
      expect(
        getRuns.mock.calls.some(([params]) => params?.status === "Failed"),
      ).toBe(true),
    );
  });

  it("sorts by score and toggles order", async () => {
    await renderReady();
    const score = screen.getByRole("button", { name: /score \(1-5\)/i });
    fireEvent.click(score);
    await waitFor(() =>
      expect(
        getRuns.mock.calls.some(
          ([p]) => p?.sort === "avg_score" && p?.order === "desc",
        ),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(score.closest("th")).toHaveAttribute("aria-sort", "descending"),
    );

    fireEvent.click(score);
    await waitFor(() =>
      expect(
        getRuns.mock.calls.some(
          ([p]) => p?.sort === "avg_score" && p?.order === "asc",
        ),
      ).toBe(true),
    );
  });

  it("clears the search term", async () => {
    await renderReady();
    const input = screen.getByPlaceholderText(/search dataset/i);
    fireEvent.change(input, { target: { value: "abc" } });
    const clear = await screen.findByLabelText(/clear search/i);
    fireEvent.click(clear);
    expect(input).toHaveValue("");
  });

  it("requests the next page", async () => {
    getRuns.mockResolvedValue(envelope([makeRun()], 25) as never);
    render(<RunsPage />);
    await screen.findByText("Test Dataset");
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    await waitFor(() =>
      expect(
        getRuns.mock.calls.some(([params]) => params?.offset === 10),
      ).toBe(true),
    );
  });

  it("shows no-match state and clears filters", async () => {
    let filtered = false;
    getRuns.mockImplementation(() =>
      Promise.resolve((filtered ? envelope([], 0) : envelope()) as never),
    );
    render(<RunsPage />);
    await screen.findByText("Test Dataset");

    filtered = true;
    fireEvent.change(screen.getByPlaceholderText(/search dataset/i), {
      target: { value: "nothing" },
    });
    await screen.findByText(/no runs match your filters/i);

    filtered = false;
    fireEvent.click(screen.getByRole("button", { name: /clear filters/i }));
    await screen.findByText("Test Dataset");
    expect(
      getRuns.mock.calls.some(
        ([p]) => p?.search === undefined && p?.status === undefined,
      ),
    ).toBe(true);
  });

  it("renders running, pending and failed statuses", async () => {
    await renderReady([
      makeRun({ id: 1, status: "Running" }),
      makeRun({ id: 2, status: "Pending" }),
      makeRun({ id: 3, status: "Failed" }),
    ]);
    expect(screen.getAllByText(/running/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/pending/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/failed/i).length).toBeGreaterThan(0);
  });

  it("renders prompt version badges", async () => {
    await renderReady([
      makeRun({ id: 1 }),
      makeRun({
        id: 2,
        prompt_version: {
          registry_id: 3,
          version_number: 2,
          content_hash: "deadbeef1234",
          deleted: true,
        },
      }),
    ]);
    expect(screen.getByText("Manual")).toBeInTheDocument();
    expect(screen.getByText(/^v2/)).toBeInTheDocument();
    expect(screen.getByText(/deleted/i)).toBeInTheDocument();
  });

  it("renders cost and unknown pricing cells", async () => {
    await renderReady([
      makeRun({ id: 1 }),
      makeRun({ id: 2, cost_usd: null, pricing: "unknown" }),
    ]);
    expect(screen.getByText(/0\.0123/)).toBeInTheDocument();
    expect(screen.getByText("n/a")).toBeInTheDocument();
  });

  it("opens detail dialog with cost, tokens and results", async () => {
    getRun.mockResolvedValue({
      results: [
        {
          id: 1,
          idx: 0,
          question: "What is 2+2?",
          expected: "4",
          response: "4",
          score: 5,
          reason: "Correct",
        },
      ],
    } as never);
    await renderReady();
    fireEvent.click(screen.getByLabelText(/view results for run 1/i));

    await screen.findByText(/run results: 1/i);
    expect(await screen.findByText(/30 total/i)).toBeInTheDocument();
    expect(screen.getByText(/what is 2\+2\?/i)).toBeInTheDocument();
    expect(screen.getByText(/correct/i)).toBeInTheDocument();
    expect(screen.getByText(/defaults/i)).toBeInTheDocument();
  });

  it("exports csv and json", async () => {
    exportRun.mockResolvedValue(new Blob(["a"]) as never);
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();

    await renderReady();
    fireEvent.click(screen.getByLabelText(/view results for run 1/i));
    await screen.findByText(/run results: 1/i);

    fireEvent.click(screen.getByRole("button", { name: /export csv/i }));
    await waitFor(() => expect(exportRun).toHaveBeenCalledWith(1, "csv"));
    fireEvent.click(screen.getByRole("button", { name: /export json/i }));
    await waitFor(() => expect(exportRun).toHaveBeenCalledWith(1, "json"));
    expect(click).toHaveBeenCalled();
    click.mockRestore();
  });

  it("reports export failures", async () => {
    exportRun.mockRejectedValue(new Error("nope"));
    await renderReady();
    fireEvent.click(screen.getByLabelText(/view results for run 1/i));
    await screen.findByText(/run results: 1/i);
    fireEvent.click(screen.getByRole("button", { name: /export csv/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Export failed"),
    );
  });

  it("closes the results dialog", async () => {
    await renderReady();
    fireEvent.click(screen.getByLabelText(/view results for run 1/i));
    await screen.findByText(/run results: 1/i);
    fireEvent.click(
      screen.getAllByRole("button", { name: /^close$/i }).at(-1)!,
    );
    await waitFor(() =>
      expect(screen.queryByText(/run results: 1/i)).not.toBeInTheDocument(),
    );
  });

  it("shows the list error toast", async () => {
    getRuns.mockRejectedValue({
      response: { status: 429, data: { error: "boom" } },
    });
    render(<RunsPage />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("boom"));
  });
});

class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  readyState = 1;
  close = vi.fn();
  addEventListener = vi.fn();

  constructor(public url: string) {
    FakeSocket.instances.push(this);
  }
}

describe("RunsPage live updates", () => {
  const OriginalWebSocket = global.WebSocket;

  beforeEach(() => {
    queryClient.clear();
    getRuns.mockReset();
    getRuns.mockResolvedValue(envelope([makeRun({ status: "Running" })]) as never);
    getRun.mockResolvedValue({ results: [] } as never);
    getRunCost.mockResolvedValue(cost as never);
    FakeSocket.instances = [];
    global.WebSocket = FakeSocket as unknown as typeof WebSocket;
  });

  afterEach(() => {
    global.WebSocket = OriginalWebSocket;
  });

  it("announces progress and shows the live bar", async () => {
    render(<RunsPage />);
    await screen.findByText("Test Dataset");
    const socket = FakeSocket.instances[0];
    expect(socket.url).toContain("/ws");

    act(() => {
      socket.onmessage?.({
        data: JSON.stringify({
          run_id: 1,
          item: 1,
          total: 2,
          status: "running",
        }),
      });
    });

    expect(await screen.findByText(/run 1 is now running/i)).toBeInTheDocument();
    expect(screen.getByText(/1\/2/)).toBeInTheDocument();
  });

  it("ignores malformed messages and missing run ids", async () => {
    render(<RunsPage />);
    await screen.findByText("Test Dataset");
    const socket = FakeSocket.instances[0];

    act(() => {
      socket.onmessage?.({ data: "not json" });
      socket.onmessage?.({ data: JSON.stringify({ item: 1 }) });
    });

    expect(screen.queryByText(/is now/i)).not.toBeInTheDocument();
  });

  it("closes the socket on unmount", async () => {
    const { unmount } = render(<RunsPage />);
    await screen.findByText("Test Dataset");
    const socket = FakeSocket.instances[0];
    unmount();
    expect(socket.close).toHaveBeenCalledWith(1000, "unmount");
  });
});
