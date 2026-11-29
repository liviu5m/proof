import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/libs/api", () => ({
  api: {
    post: vi.fn(),
    get: vi.fn(),
  },
}));

import { api } from "@/libs/api";
import {
  forgotPassword,
  getUserJwt,
  loginUser,
  logoutUser,
  refreshToken,
  registerUser,
  resendVerification,
  resetPassword,
  verifyEmail,
} from "../api/user";

const mockPost = vi.mocked(api.post);
const mockGet = vi.mocked(api.get);

describe("user API", () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockGet.mockReset();
  });

  it("loginUser posts to /api/auth/login", async () => {
    mockPost.mockResolvedValueOnce({ data: { token: "abc" } });

    const res = await loginUser({ email: "a@b.com", password: "secret" });

    expect(mockPost).toHaveBeenCalledWith("/api/auth/login", {
      email: "a@b.com",
      password: "secret",
    });
    expect(res).toEqual({ token: "abc" });
  });

  it("registerUser posts to /api/auth/register", async () => {
    mockPost.mockResolvedValueOnce({ data: { id: 1 } });

    const res = await registerUser({
      name: "John",
      email: "john@test.com",
      password: "password123",
      passwordConfirmation: "password123",
    });

    expect(mockPost).toHaveBeenCalledWith("/api/auth/register", {
      name: "John",
      email: "john@test.com",
      password: "password123",
      passwordConfirmation: "password123",
    });
    expect(res).toEqual({ id: 1 });
  });

  it("getUserJwt gets from /api/user/jwt", async () => {
    mockGet.mockResolvedValueOnce({ data: { user: { id: "1" } } });

    const res = await getUserJwt();

    expect(mockGet).toHaveBeenCalledWith("/api/user/jwt");
    expect(res).toEqual({ user: { id: "1" } });
  });

  it("logoutUser posts to /api/auth/logout", async () => {
    mockPost.mockResolvedValueOnce({ data: { ok: true } });

    const res = await logoutUser();

    expect(mockPost).toHaveBeenCalledWith("/api/auth/logout");
    expect(res).toEqual({ ok: true });
  });

  it("propagates login errors", async () => {
    mockPost.mockRejectedValueOnce(new Error("Invalid credentials"));

    await expect(
      loginUser({ email: "a@b.com", password: "wrong" })
    ).rejects.toThrow("Invalid credentials");
  });

  it("refreshToken posts to /api/auth/refresh", async () => {
    mockPost.mockResolvedValueOnce({ data: { ok: true } });
    expect(await refreshToken()).toEqual({ ok: true });
    expect(mockPost).toHaveBeenCalledWith("/api/auth/refresh");
  });

  it("verifyEmail posts the token", async () => {
    mockPost.mockResolvedValueOnce({ data: { ok: true } });
    await verifyEmail({ token: "t" });
    expect(mockPost).toHaveBeenCalledWith("/api/auth/email-verification", {
      token: "t",
    });
  });

  it("resendVerification posts the email", async () => {
    mockPost.mockResolvedValueOnce({ data: { ok: true } });
    await resendVerification({ email: "a@b.com" });
    expect(mockPost).toHaveBeenCalledWith("/api/auth/resend-verification", {
      email: "a@b.com",
    });
  });

  it("forgotPassword posts the email", async () => {
    mockPost.mockResolvedValueOnce({ data: { ok: true } });
    await forgotPassword({ email: "a@b.com" });
    expect(mockPost).toHaveBeenCalledWith(
      "/api/auth/password-reset/request",
      { email: "a@b.com" }
    );
  });

  it("resetPassword posts token and password", async () => {
    mockPost.mockResolvedValueOnce({ data: { ok: true } });
    await resetPassword({ token: "t", new_password: "newpassword1" });
    expect(mockPost).toHaveBeenCalledWith("/api/auth/password-reset/confirm", {
      token: "t",
      new_password: "newpassword1",
    });
  });
});