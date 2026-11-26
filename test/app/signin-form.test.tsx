import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }),
}));

import SigninForm from "@/app/(auth)/signin/_components/SigninForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function fill() {
  fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "admin@example.test" } });
  fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "secret" } });
}

describe("sign-in island", () => {
  it("blocks empty submissions with explicit validation copy", async () => {
    render(<SigninForm nextPath="/" />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Fix the highlighted fields and try again.")).toBeTruthy();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  it("shows a distinct message for 401", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "UNAUTHORIZED" } }), { status: 401 })));
    render(<SigninForm nextPath="/" />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Email or password is incorrect.")).toBeTruthy();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("navigates after a successful sign-in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ user: { id: "1", email: "a@b.co", roles: ["admin"] } }), { status: 200 })));
    render(<SigninForm nextPath="/theme" />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/theme"));
    expect((screen.getByLabelText(/Password/) as HTMLInputElement).type).toBe("password");
  });
});
