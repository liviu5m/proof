import { render, screen, fireEvent, queryClient } from "./test-utils";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

vi.mock("@/api/prompts", () => ({
  getPromptRegistries: vi.fn(),
  getPromptRegistry: vi.fn(),
}));

import { getPromptRegistries, getPromptRegistry } from "@/api/prompts";
import { PromptSelector } from "@/components/prompts/PromptSelector";
import { PromptRegistry, PromptRegistryDetail } from "@/types/prompts";

const mockGetRegistries = vi.mocked(getPromptRegistries);
const mockGetRegistry = vi.mocked(getPromptRegistry);

const registry: PromptRegistry = {
  id: 7,
  name: "Support QA",
  description: null,
  user_id: 1,
  current_version_id: 3,
  current_version_position: 3,
  version_count: 3,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
};

const detail: PromptRegistryDetail = {
  ...registry,
  current_version: {
    id: 3,
    registry_id: 7,
    content_hash: "abcdef123456",
    content: "prompt content",
    description: null,
    is_current: true,
    version_number: 3,
    created_at: "2026-01-01",
  },
  versions: [
    {
      id: 3,
      registry_id: 7,
      content_hash: "abcdef123456",
      content: "prompt content",
      description: null,
      is_current: true,
      version_number: 3,
      created_at: "2026-01-01",
    },
  ],
};

describe("PromptSelector", () => {
  beforeEach(() => {
    queryClient.clear();
    mockGetRegistries.mockReset();
    mockGetRegistry.mockReset();
    mockGetRegistries.mockResolvedValue([registry]);
    mockGetRegistry.mockResolvedValue(detail);
  });

  it("reports the current version when a registry is picked", async () => {
    const onChange = vi.fn();
    render(<PromptSelector onChange={onChange} />);

    fireEvent.click(
      await screen.findByText("Select prompt registry"),
    );
    fireEvent.click(await screen.findByText("Support QA"));

    expect(onChange).toHaveBeenCalledWith(7, 3);
  });
});
