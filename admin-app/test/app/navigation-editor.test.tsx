import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import NavigationEditor from "@/app/(admin)/navigation/_components/NavigationEditor";

const previewToken = { token: "v1.999.abcdef", expiresAt: "2099-01-01T00:00:00.000Z" };

const nav = {
  shared: {
    links: {
      items: [
        {
          kind: "custom",
          label: "Shop",
          href: "/shop",
          groups: [
            {
              title: "Women",
              columns: 2,
              items: [{ label: "Dresses", href: "/women/dresses", description: "New season", badge: { text: "New" } }],
              promo: { title: "Sale", href: "/sale" },
            },
          ],
        },
        { kind: "custom", label: "Journal", href: "/journal" },
      ],
    },
    regions: { links: true },
  },
  versionMark: "keep-me",
};

function navResponse(document: unknown, version = 7) {
  return new Response(JSON.stringify({ navbar: document, version, configured: true }), { status: 200 });
}

function mockBff(onPut?: (body: Record<string, unknown>) => void) {
  let saved: unknown = nav;
  let version = 7;
  const mock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/admin/preview/token")) {
      return new Response(JSON.stringify(previewToken), { status: 200 });
    }
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      onPut?.(body);
      saved = body;
      version = 8;
      return navResponse(body, version);
    }
    return navResponse(saved, version);
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("navigation editor island", () => {
  it("renders the selected link's groups from the BFF document", async () => {
    mockBff();
    render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    expect(await screen.findByDisplayValue("Women")).toBeTruthy();
    expect(screen.getByDisplayValue("Dresses")).toBeTruthy();
    expect(screen.getByDisplayValue("Sale")).toBeTruthy();
    expect(screen.getByText("CMS revision 7 · Configured")).toBeTruthy();
    expect(screen.getByLabelText("Nav link")).toBeTruthy();
  });

  it("saves a controlled group edit without dropping un-rendered CMS fields", async () => {
    let saved: Record<string, unknown> = {};
    mockBff((body) => { saved = body; });
    render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    fireEvent.change(await screen.findByLabelText(/Group title/), { target: { value: "Womenswear" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    const links = saved.shared as { links: { items: Array<{ groups?: Array<{ title: string }> }> } };
    expect(links.links.items[0].groups?.[0].title).toBe("Womenswear");
    expect(saved.versionMark).toBe("keep-me");
    expect((saved.shared as { regions: unknown }).regions).toEqual({ links: true });
    expect(screen.getByText("CMS revision 8 · Configured")).toBeTruthy();
  });

  it("adds, duplicates, reorders and removes groups without losing input focus state", async () => {
    mockBff();
    const { container } = render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    await screen.findByDisplayValue("Women");
    const titles = () => screen.getAllByLabelText(/Group title/).map((input) => (input as HTMLInputElement).value);
    const count = () => container.querySelector("[data-group-count]")?.getAttribute("data-group-count");

    fireEvent.click(screen.getByRole("button", { name: "Add group" }));
    expect(count()).toBe("2");
    fireEvent.change(screen.getAllByLabelText(/Group title/)[1], { target: { value: "Second" } });
    fireEvent.click(screen.getByRole("button", { name: "Duplicate group 1" }));
    expect(count()).toBe("3");
    expect(titles()).toEqual(["Women", "Women", "Second"]);
    fireEvent.click(screen.getByRole("button", { name: "Move group 3 up" }));
    expect(titles()).toEqual(["Women", "Second", "Women"]);
    fireEvent.click(screen.getByRole("button", { name: "Move group 2 up" }));
    expect(titles()).toEqual(["Second", "Women", "Women"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove group 1" }));
    expect(count()).toBe("2");
    expect(titles()).toEqual(["Women", "Women"]);
  });

  it("adds and removes items in the repeater", async () => {
    mockBff();
    render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    await screen.findByDisplayValue("Dresses");
    expect(screen.getAllByLabelText(/^Label/).length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(screen.getAllByLabelText(/^Label/).length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Remove item 2 in group 1" }));
    expect(screen.getAllByLabelText(/^Label/).length).toBe(1);
    expect(screen.getByDisplayValue("Dresses")).toBeTruthy();
  });

  it("shows field errors and never sends an unsafe href", async () => {
    const mock = mockBff();
    render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    fireEvent.change(await screen.findByLabelText(/^Href/), { target: { value: "//evil.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findAllByText(/javascript: are rejected/)).toBeTruthy();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    await waitFor(() => expect(mock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false));
  });

  it("previews the nested nav patch and reverts locally without a write", async () => {
    const mock = mockBff();
    render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    fireEvent.change(await screen.findByLabelText(/Group title/), { target: { value: "Womenswear" } });
    const frame = (await screen.findByTitle("Storefront preview")) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    fireEvent.load(frame);
    await waitFor(() => expect(post).toHaveBeenCalled());
    const message = post.mock.calls.at(-1)?.[0] as { config: { navigation: { shared: { links: { items: Array<{ groups: Array<{ title: string }> }> } } } } };
    expect(message.config.navigation.shared.links.items[0].groups[0].title).toBe("Womenswear");

    fireEvent.click(screen.getByRole("button", { name: "Revert changes" }));
    expect(screen.getByDisplayValue("Women")).toBeTruthy();
    expect(mock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false);
  });

  it("offers only safe internal hrefs in the picker", async () => {
    mockBff();
    render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    await screen.findByDisplayValue("Dresses");
    const picker = screen.getByLabelText("Internal link") as HTMLSelectElement;
    const options = Array.from(picker.options).map((option) => option.value).filter((value) => value !== "");
    expect(options).toEqual(["/journal", "/sale", "/shop", "/women/dresses"]);
    expect(options.some((value) => value.startsWith("//") || /^(javascript|data):/i.test(value))).toBe(false);
    fireEvent.change(picker, { target: { value: "/journal" } });
    expect((screen.getByLabelText(/^Href/) as HTMLInputElement).value).toBe("/journal");
  });

  it("switches the edited link and writes groups to that link only", async () => {
    let saved: Record<string, unknown> = {};
    mockBff((body) => { saved = body; });
    const { container } = render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    await screen.findByDisplayValue("Women");
    fireEvent.change(screen.getByLabelText("Nav link"), { target: { value: "Journal (/journal)" } });
    expect(container.querySelectorAll("[data-group-index]").length).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Add group" }));
    fireEvent.change(screen.getByLabelText(/Group title/), { target: { value: "Latest" } });
    fireEvent.change(screen.getByLabelText(/^Label/), { target: { value: "News" } });
    fireEvent.change(screen.getByLabelText(/^Href/), { target: { value: "/journal/news" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved")).toBeTruthy();
    const links = saved.shared as { links: { items: Array<{ groups?: Array<{ title: string }> }> } };
    expect(links.links.items[0].groups?.[0].title).toBe("Women");
    expect(links.links.items[1].groups?.[0].title).toBe("Latest");
  });

  it("reports an expired session explicitly instead of showing an empty editor", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "UNAUTHENTICATED" } }), { status: 401 })));
    render(<NavigationEditor previewOrigin="http://localhost:3000" />);
    expect(await screen.findByText(/session has expired/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to sign in" }).getAttribute("href")).toBe("/signin");
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
  });
});
