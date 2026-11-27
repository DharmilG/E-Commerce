import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ThemeEditor from "@/app/(admin)/theme/_components/ThemeEditor";

const config = {
  configVersion: "2.2.0",
  revision: 7,
  theme: { "--color-brand": "#123456", "--nb-bg": "#ffffff" },
  palette: { brand: { brand: "#123456" } },
  navigation: [],
  footer: {},
  badges: [],
};

function mockBff(onPut?: (body: unknown) => void) {
  const mock = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") onPut?.(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(init?.method === "PUT" ? { ok: true } : config), { status: 200 });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("theme editor island", () => {
  it("renders nested groups from the config contract and saves a nested payload", async () => {
    let saved: unknown;
    mockBff((body) => { saved = body; });
    render(<ThemeEditor />);
    expect(await screen.findByDisplayValue("#123456")).toBeTruthy();
    expect(screen.getByText("Contract 2.2.0 · CMS revision 7")).toBeTruthy();
    expect(screen.getByText("Palette · sale and status")).toBeTruthy();
    expect(screen.getByText("Component · product-card CTA paints")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Brand", { exact: true }), { target: { value: "#000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(saved).toEqual({ configVersion: "2.2.0", theme: { palette: { brand: { brand: "#000000" } } } });
    expect(screen.queryByText("primaryColor")).toBeNull();
  });

  it("writes the empty-string sentinel when an inherited value is cleared", async () => {
    let saved: unknown;
    mockBff((body) => { saved = body; });
    render(<ThemeEditor />);
    fireEvent.change(await screen.findByDisplayValue("#123456"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(saved).toEqual({ configVersion: "2.2.0", theme: { palette: { brand: { brand: "" } } } });
  });

  it("shows validation feedback and never sends an invalid nested value", async () => {
    const mock = mockBff();
    render(<ThemeEditor />);
    fireEvent.change(await screen.findByDisplayValue("#123456"), { target: { value: "url(evil)" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect((await screen.findAllByText(/must be a valid colour/)).length).toBeGreaterThan(0);
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(1));
  });

  it("reports an empty theme without pretending a config was loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      ...config,
      theme: {},
      palette: {},
    }), { status: 200 })));
    render(<ThemeEditor />);
    expect(await screen.findByText(/No theme has been stored yet/)).toBeTruthy();
  });
});
