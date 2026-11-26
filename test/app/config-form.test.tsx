import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ConfigForm from "@/app/(admin)/_components/ConfigForm";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("config form island", () => {
  it("loads, saves and reports success explicitly", async () => {
    const mock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ brandName: "Shop" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ brandName: "Shop" }), { status: 200 }));
    vi.stubGlobal("fetch", mock);
    render(<ConfigForm path="/api/admin/config/theme" screen="theme" method="PUT" />);
    expect(await screen.findByDisplayValue("Shop")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(mock).toHaveBeenCalledTimes(3);
  });

  it("surfaces 401 with a sign-in route instead of a silent fallback", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED" } }), { status: 401 })));
    render(<ConfigForm path="/api/admin/config/footer" screen="footer" method="PUT" />);
    expect(await screen.findByText(/session has expired/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to sign in" }).getAttribute("href")).toBe("/signin");
  });

  it("shows an empty state when the config document is absent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    render(<ConfigForm path="/api/admin/config/navigation" screen="navigation" method="PUT" />);
    expect(await screen.findByText(/No configuration has been stored yet/)).toBeTruthy();
  });
});
