import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Notice from "@/components/ui/Notice";

afterEach(cleanup);

describe("Notice contract", () => {
  it("renders the six states with fixed tone mapping", () => {
    const { rerender } = render(<Notice state="success" />);
    expect(screen.getByRole("status").dataset.tone).toBe("success");
    rerender(<Notice state="forbidden" />);
    expect(screen.getByRole("alert").dataset.state).toBe("forbidden");
    expect(screen.getByRole("alert").dataset.tone).toBe("error");
  });

  it("lets flat copy win over the options object", () => {
    render(<Notice state="error" title="Nope" options={{ title: "Wrong", message: "hidden" }} />);
    expect(screen.getByText("Nope")).toBeTruthy();
    expect(screen.queryByText("Wrong")).toBeNull();
  });

  it("renders children and action content", () => {
    render(<Notice state="empty"><span>Details</span><a href="/x">Go</a></Notice>);
    expect(screen.getByText("Details")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go" }).getAttribute("href")).toBe("/x");
  });
});
