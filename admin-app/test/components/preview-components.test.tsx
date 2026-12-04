import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import PreviewControls from "@/components/admin/PreviewControls";
import PreviewFrame from "@/components/admin/PreviewFrame";
import PreviewSurface from "@/app/(admin)/_components/PreviewSurface";
import { PREVIEW_MESSAGE_TYPE } from "@/lib/preview/model";

const token = { token: "v1.999.abcdef", expiresAt: "2099-01-01T00:00:00.000Z" };
const draft = { theme: { palette: { brand: { brand: "#123456" } } } };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mockToken(body: unknown = token) {
  const fetchMock = vi.fn(async (url: string) => {
    expect(url).toBe("/api/admin/preview/token?expiresIn=300");
    return new Response(JSON.stringify(body), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("PreviewFrame contract", () => {
  it("renders a controlled storefront URL with isolation attributes", () => {
    const frameRef = createRef<HTMLIFrameElement>();
    render(
      <PreviewFrame
        src="http://localhost:3000/?preview=v1.999.abcdef"
        title="Storefront preview"
        frameRef={frameRef}
        onLoad={() => undefined}
        state="ready"
        configVersion="2.2.0"
      />,
    );
    const frame = screen.getByTitle("Storefront preview") as HTMLIFrameElement;
    expect(frame.getAttribute("src")).toBe("http://localhost:3000/?preview=v1.999.abcdef");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.dataset.configVersion).toBe("2.2.0");
    expect(frameRef.current).toBe(frame);
  });

  it("shows an explicit placeholder instead of an empty frame", () => {
    const frameRef = createRef<HTMLIFrameElement>();
    render(
      <PreviewFrame
        src={null}
        title="Storefront preview"
        frameRef={frameRef}
        onLoad={() => undefined}
        state="unavailable"
      />,
    );
    expect(screen.queryByTitle("Storefront preview")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/unavailable/i);
  });
});

describe("PreviewControls contract", () => {
  it("reports dirty/validation through props and forwards intent", () => {
    const onSave = vi.fn();
    const onRevert = vi.fn();
    const view = render(
      <PreviewControls dirty={false} busy={false} disabled={false} validationMessage={null} onSave={onSave} onRevert={onRevert} />,
    );
    const controls = view.container.querySelector("[data-dirty]") as HTMLElement;
    expect(controls.dataset.dirty).toBe("false");
    expect((screen.getByRole("button", { name: "Revert changes" }) as HTMLButtonElement).disabled).toBe(true);

    view.rerender(
      <PreviewControls dirty={true} busy={false} disabled={false} validationMessage="Brand must be a valid colour" onSave={onSave} onRevert={onRevert} />,
    );
    expect(controls.dataset.dirty).toBe("true");
    expect(controls.dataset.invalid).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain("valid colour");
    fireEvent.click(screen.getByRole("button", { name: "Revert changes" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onRevert).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe("PreviewSurface island", () => {
  it("mints a token through this origin, then posts the versioned patch to the storefront frame", async () => {
    mockToken();
    render(
      <PreviewSurface
        origin="http://localhost:3000"
        configVersion="2.2.0"
        revision={7}
        draft={draft}
      />,
    );
    const frame = (await screen.findByTitle("Storefront preview")) as HTMLIFrameElement;
    expect(frame.getAttribute("src")).toContain("?preview=v1.999.abcdef");
    expect(frame.getAttribute("src")).not.toMatch(/sf_at|sf_rt|Authorization/i);
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    fireEvent.load(frame);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [message, targetOrigin] = post.mock.calls[0] as [unknown, string];
    expect(message).toEqual({
      type: PREVIEW_MESSAGE_TYPE,
      configVersion: "2.2.0",
      revision: 7,
      config: draft,
    });
    expect(targetOrigin).toBe("http://localhost:3000");
    expect(JSON.stringify(message)).not.toMatch(/sf_at|sf_rt|Authorization/i);
  });

  it("posts an empty patch when validation fails and shows a token failure explicitly", async () => {
    mockToken();
    const view = render(
      <PreviewSurface
        origin="http://localhost:3000"
        configVersion="2.2.0"
        revision={7}
        draft={draft}
        invalid
      />,
    );
    const frame = (await screen.findByTitle("Storefront preview")) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    fireEvent.load(frame);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect((post.mock.calls[0][0] as { config: unknown }).config).toEqual({});
    view.unmount();

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code: "FORBIDDEN" } }), { status: 403 })));
    render(
      <PreviewSurface origin="http://localhost:3000" configVersion="2.2.0" revision={7} draft={draft} />,
    );
    expect(await screen.findByText(/preview could not be loaded/i)).toBeTruthy();
    expect(screen.queryByTitle("Storefront preview")).toBeNull();
  });
});
