import { describe, it, expect, vi, afterEach } from "vitest";
import type { AxiosAdapter, AxiosError } from "axios";

import { api } from "@/libs/api";

type Handlers = {
  fulfilled: (response: unknown) => unknown;
  rejected: (error: unknown) => Promise<unknown>;
};

const handlers = (
  api.interceptors.response as unknown as { handlers: Handlers[] }
).handlers[0];

const originalAdapter = api.defaults.adapter;

function okAdapter(): AxiosAdapter {
  return async (config) => ({
    data: "ok",
    status: 200,
    statusText: "OK",
    headers: {},
    config,
  });
}

function authError() {
  return {
    config: { url: "/api/runs/", _retry: false },
    response: { status: 401 },
  } as unknown as AxiosError;
}

describe("api response interceptor", () => {
  afterEach(() => {
    api.defaults.adapter = originalAdapter;
    vi.restoreAllMocks();
  });

  it("passes successful responses through", () => {
    const response = { data: 1 };
    expect(handlers.fulfilled(response)).toBe(response);
  });

  it("rejects non-401 errors untouched", async () => {
    const error = { response: { status: 500 }, config: {} } as AxiosError;
    await expect(handlers.rejected(error)).rejects.toBe(error);
  });

  it("refreshes once then retries the original request", async () => {
    const post = vi.spyOn(api, "post").mockResolvedValue({} as never);
    api.defaults.adapter = okAdapter();
    const error = authError();

    const result = (await handlers.rejected(error)) as { data: string };

    expect(post).toHaveBeenCalledWith("/api/auth/refresh");
    expect(result.data).toBe("ok");
    expect((error.config as { _retry?: boolean })._retry).toBe(true);
  });

  it("still retries when refresh fails", async () => {
    vi.spyOn(api, "post").mockRejectedValue(new Error("refresh failed"));
    api.defaults.adapter = okAdapter();
    const error = authError();

    const result = (await handlers.rejected(error)) as { data: string };
    expect(result.data).toBe("ok");
  });

  it("does not retry a request that already retried", async () => {
    const error = authError();
    (error.config as { _retry?: boolean })._retry = true;
    await expect(handlers.rejected(error)).rejects.toBe(error);
  });

  it("shares one refresh call across concurrent 401s", async () => {
    let resolveRefresh: (value: unknown) => void = () => {};
    const refresh = new Promise((resolve) => {
      resolveRefresh = resolve;
    });
    const post = vi.spyOn(api, "post").mockReturnValue(refresh as never);
    api.defaults.adapter = okAdapter();

    const first = handlers.rejected(authError());
    const second = handlers.rejected(authError());
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    resolveRefresh({});

    await expect(first).resolves.toBeTruthy();
    await expect(second).resolves.toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
  });
});
