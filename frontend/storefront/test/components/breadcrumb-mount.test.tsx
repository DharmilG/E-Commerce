// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import BreadcrumbMount from "@/app/_components/BreadcrumbMount";

const mockPath = vi.fn(() => "/signin");
vi.mock("next/navigation", () => ({ usePathname: () => mockPath() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("BreadcrumbMount", () => {
  it("renders the shared crumb block for the current path", () => {
    render(<BreadcrumbMount />);
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(nav.querySelectorAll("a")).toHaveLength(1);
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe("Sign in");
  });

  it("renders nothing on home", () => {
    mockPath.mockReturnValue("/");
    const { container } = render(<BreadcrumbMount />);
    expect(container.querySelector("nav")).toBeNull();
  });
});
