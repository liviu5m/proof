import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/libs/api", () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

import { api } from "@/libs/api";
import {
  activatePromptVersion,
  comparePromptVersions,
  createPromptRegistry,
  createPromptVersion,
  deletePromptRegistry,
  deletePromptVersion,
  getPromptRegistries,
  getPromptRegistry,
  rollbackPromptVersion,
  updatePromptRegistry,
} from "../api/prompts";

const get = vi.mocked(api.get);
const post = vi.mocked(api.post);
const patch = vi.mocked(api.patch);
const del = vi.mocked(api.delete);

describe("prompts API", () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    patch.mockReset();
    del.mockReset();
  });

  it("lists registries", async () => {
    get.mockResolvedValueOnce({ data: [{ id: 1 }] });
    expect(await getPromptRegistries()).toEqual([{ id: 1 }]);
    expect(get).toHaveBeenCalledWith("/api/prompts/");
  });

  it("gets one registry", async () => {
    get.mockResolvedValueOnce({ data: { id: 2 } });
    expect(await getPromptRegistry(2)).toEqual({ id: 2 });
    expect(get).toHaveBeenCalledWith("/api/prompts/2");
  });

  it("creates a registry with only writable fields", async () => {
    post.mockResolvedValueOnce({ data: { id: 3 } });
    const res = await createPromptRegistry({
      name: "n",
      description: "d",
      initial_content: "c",
    } as never);
    expect(post).toHaveBeenCalledWith("/api/prompts/", {
      name: "n",
      description: "d",
      initial_content: "c",
    });
    expect(res).toEqual({ id: 3 });
  });

  it("updates a registry", async () => {
    patch.mockResolvedValueOnce({ data: { id: 4 } });
    expect(await updatePromptRegistry(4, { name: "x" } as never)).toEqual({
      id: 4,
    });
    expect(patch).toHaveBeenCalledWith("/api/prompts/4", { name: "x" });
  });

  it("creates a version", async () => {
    post.mockResolvedValueOnce({ data: { id: 5 } });
    expect(
      await createPromptVersion(1, { content: "c", description: "d" } as never),
    ).toEqual({ id: 5 });
    expect(post).toHaveBeenCalledWith("/api/prompts/1/versions", {
      content: "c",
      description: "d",
    });
  });

  it("activates a version", async () => {
    post.mockResolvedValueOnce({ data: { active_version_id: 9 } });
    expect(await activatePromptVersion(1, 9)).toEqual({
      active_version_id: 9,
    });
    expect(post).toHaveBeenCalledWith("/api/prompts/1/versions/9/activate");
  });

  it("compares versions with query params", async () => {
    get.mockResolvedValueOnce({ data: { diff: [] } });
    expect(await comparePromptVersions(1, 2, 3)).toEqual({ diff: [] });
    expect(get).toHaveBeenCalledWith("/api/prompts/1/compare", {
      params: { v1: 2, v2: 3 },
    });
  });

  it("deletes a version", async () => {
    del.mockResolvedValueOnce({ data: {} });
    await deletePromptVersion(1, 2);
    expect(del).toHaveBeenCalledWith("/api/prompts/1/versions/2");
  });

  it("rollback delegates to activate", async () => {
    post.mockResolvedValueOnce({ data: { id: 1 } });
    expect(await rollbackPromptVersion(1, 7)).toEqual({ id: 1 });
    expect(post).toHaveBeenCalledWith("/api/prompts/1/versions/7/activate");
  });

  it("deletes a registry", async () => {
    del.mockResolvedValueOnce({ data: {} });
    await deletePromptRegistry(8);
    expect(del).toHaveBeenCalledWith("/api/prompts/8");
  });

  it("propagates errors", async () => {
    get.mockRejectedValueOnce(new Error("nope"));
    await expect(getPromptRegistries()).rejects.toThrow("nope");
  });
});
