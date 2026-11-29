import { render, screen, waitFor, fireEvent, queryClient } from "./test-utils";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => ({ get: vi.fn() }),
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("sweetalert2", () => ({
  default: { fire: vi.fn() },
}));

vi.mock("@/api/user", () => ({
  getUserJwt: vi.fn(),
}));

vi.mock("@/api/datasets", () => ({
  getDatasets: vi.fn(),
  createDataset: vi.fn(),
  updateDatasetScorerWeights: vi.fn(),
  downloadDataset: vi.fn(),
  deleteDataset: vi.fn(),
}));

import * as datasetsApi from "@/api/datasets";
import { getUserJwt } from "@/api/user";
import { toast } from "sonner";
import Swal from "sweetalert2";
import DatasetsPage from "../app/dashboard/datasets/page";

const getDatasets = vi.mocked(datasetsApi.getDatasets);
const createDataset = vi.mocked(datasetsApi.createDataset);
const updateWeights = vi.mocked(datasetsApi.updateDatasetScorerWeights);
const downloadDataset = vi.mocked(datasetsApi.downloadDataset);
const deleteDataset = vi.mocked(datasetsApi.deleteDataset);

const dataset = {
  id: 1,
  name: "Test Dataset",
  source_path: "user1/file.csv",
  item_count: 10,
  hash: "abc123def456",
  user_id: 1,
  createdAt: "2026-01-01T00:00:00Z",
};

function pageEnvelope(total = 1) {
  return { items: [dataset], total, limit: 10, offset: 0 };
}

function mockApi(total = 1) {
  vi.mocked(getUserJwt).mockResolvedValue({ id: 1 } as never);
  getDatasets.mockResolvedValue(pageEnvelope(total) as never);
}

async function renderReady() {
  render(<DatasetsPage />);
  await screen.findByText("Test Dataset");
}

describe("DatasetsPage actions", () => {
  beforeEach(() => {
    queryClient.clear();
    vi.mocked(getUserJwt).mockReset();
    getDatasets.mockReset();
    createDataset.mockReset();
    updateWeights.mockReset();
    downloadDataset.mockReset();
    deleteDataset.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(Swal.fire).mockReset();
  });

  it("sends the search term after debounce", async () => {
    mockApi();
    await renderReady();
    fireEvent.change(screen.getByPlaceholderText(/search datasets/i), {
      target: { value: "foo" },
    });
    await waitFor(
      () =>
        expect(
          getDatasets.mock.calls.some(
            ([params]) => params?.searchQuery === "foo",
          ),
        ).toBe(true),
      { timeout: 2000 },
    );
  });

  it("requests the next page", async () => {
    mockApi(25);
    await renderReady();
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    await waitFor(() =>
      expect(
        getDatasets.mock.calls.some(([params]) => params?.offset === 10),
      ).toBe(true),
    );
  });

  it("opens upload dialog and submits a csv", async () => {
    mockApi();
    createDataset.mockResolvedValue({} as never);
    await renderReady();

    fireEvent.click(screen.getByRole("button", { name: /upload csv/i }));
    await screen.findByRole("dialog");

    const input = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    const file = new File(["input,expected\n1,2"], "my-file.csv", {
      type: "text/csv",
    });
    fireEvent.change(input, { target: { files: [file] } });
    expect(screen.getByText("my-file.csv")).toBeInTheDocument();
    expect(screen.getByLabelText(/dataset name/i)).toHaveValue("my-file");

    fireEvent.click(screen.getByRole("button", { name: /^upload dataset$/i }));
    await waitFor(() => expect(createDataset).toHaveBeenCalledTimes(1));
    expect(createDataset.mock.calls[0][0]).toBeInstanceOf(FormData);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Dataset uploaded successfully!",
      ),
    );
  });

  it("does nothing when submitting without a file", async () => {
    mockApi();
    await renderReady();
    fireEvent.click(screen.getByRole("button", { name: /upload csv/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: /^upload dataset$/i }));
    expect(createDataset).not.toHaveBeenCalled();
  });

  it("shows upload errors from the API", async () => {
    mockApi();
    createDataset.mockRejectedValue({ response: { data: { error: "bad csv" } } });
    await renderReady();
    fireEvent.click(screen.getByRole("button", { name: /upload csv/i }));
    await screen.findByRole("dialog");
    const input = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["x"], "x.csv", { type: "text/csv" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: /^upload dataset$/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("bad csv"));
  });

  it("closes the upload dialog with cancel", async () => {
    mockApi();
    await renderReady();
    fireEvent.click(screen.getByRole("button", { name: /upload csv/i }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("opens the details dialog with full metadata", async () => {
    mockApi();
    await renderReady();
    fireEvent.click(screen.getByLabelText(/view dataset test dataset/i));
    expect(
      await screen.findByText(/dataset details: test dataset/i),
    ).toBeInTheDocument();
    expect(screen.getByText("abc123def456")).toBeInTheDocument();
    expect(screen.getByText("user1/file.csv")).toBeInTheDocument();
    fireEvent.click(
      screen.getAllByRole("button", { name: /^close$/i }).at(-1)!,
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("edits and saves scorer weights", async () => {
    mockApi();
    updateWeights.mockResolvedValue({} as never);
    await renderReady();

    fireEvent.click(
      screen.getByLabelText(/edit scorer weights for test dataset/i),
    );
    await screen.findByText(/scorer weights: test dataset/i);

    fireEvent.change(screen.getByLabelText(/rule-based weight/i), {
      target: { value: "0.5" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save weights/i }));

    await waitFor(() => expect(updateWeights).toHaveBeenCalledTimes(1));
    expect(updateWeights).toHaveBeenCalledWith(1, {
      rule: 0.5,
      llm: 0.4,
      semantic: 0.3,
    });
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Scorer weights saved"),
    );
  });

  it("disables saving when all weights are zero", async () => {
    mockApi();
    await renderReady();
    fireEvent.click(
      screen.getByLabelText(/edit scorer weights for test dataset/i),
    );
    await screen.findByText(/scorer weights: test dataset/i);

    for (const label of ["rule-based", "llm judge", "semantic"]) {
      fireEvent.change(
        screen.getByLabelText(new RegExp(`${label} weight`, "i")),
        { target: { value: "0" } },
      );
    }
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /save weights/i }),
      ).toBeDisabled(),
    );
  });

  it("cancels the weights dialog", async () => {
    mockApi();
    await renderReady();
    fireEvent.click(
      screen.getByLabelText(/edit scorer weights for test dataset/i),
    );
    await screen.findByText(/scorer weights: test dataset/i);
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("deletes after confirmation", async () => {
    mockApi();
    deleteDataset.mockResolvedValue({} as never);
    vi.mocked(Swal.fire).mockResolvedValue({ isConfirmed: true } as never);
    await renderReady();

    fireEvent.click(screen.getByLabelText(/delete dataset test dataset/i));
    await waitFor(() => expect(Swal.fire).toHaveBeenCalled());
    await waitFor(() => expect(deleteDataset).toHaveBeenCalledWith(1));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Dataset deleted successfully",
      ),
    );
  });

  it("keeps the dataset when deletion is cancelled", async () => {
    mockApi();
    vi.mocked(Swal.fire).mockResolvedValue({ isConfirmed: false } as never);
    await renderReady();
    fireEvent.click(screen.getByLabelText(/delete dataset test dataset/i));
    await waitFor(() => expect(Swal.fire).toHaveBeenCalled());
    expect(deleteDataset).not.toHaveBeenCalled();
  });

  it("opens the signed download url", async () => {
    mockApi();
    downloadDataset.mockResolvedValue({ url: "https://file.test/x.csv" } as never);
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    await renderReady();

    fireEvent.click(screen.getByLabelText(/download dataset test dataset/i));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith("https://file.test/x.csv", "_blank"),
    );
    open.mockRestore();
  });

  it("warns when no download url is returned", async () => {
    mockApi();
    downloadDataset.mockResolvedValue({} as never);
    await renderReady();
    fireEvent.click(screen.getByLabelText(/download dataset test dataset/i));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Could not retrieve download URL",
      ),
    );
  });

  it("reports download failures", async () => {
    mockApi();
    downloadDataset.mockRejectedValue({ response: { data: { error: "gone" } } });
    await renderReady();
    fireEvent.click(screen.getByLabelText(/download dataset test dataset/i));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("gone"));
  });

  it("shows the list error state", async () => {
    vi.mocked(getUserJwt).mockResolvedValue({ id: 1 } as never);
    getDatasets.mockRejectedValue({ response: { data: { error: "boom" } } });
    render(<DatasetsPage />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("boom"));
    expect(await screen.findByText(/no datasets found/i)).toBeInTheDocument();
  });

  it("shows search-specific empty copy", async () => {
    vi.mocked(getUserJwt).mockResolvedValue({ id: 1 } as never);
    getDatasets.mockResolvedValue({
      items: [],
      total: 0,
      limit: 10,
      offset: 0,
    } as never);
    render(<DatasetsPage />);
    await screen.findByText(/no datasets found/i);
    fireEvent.change(screen.getByPlaceholderText(/search datasets/i), {
      target: { value: "zzz" },
    });
    await waitFor(() =>
      expect(
        screen.getByText(/no datasets match your search query/i),
      ).toBeInTheDocument(),
    );
  });
});
