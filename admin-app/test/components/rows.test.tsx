import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Rows from "@/components/ui/Rows";

afterEach(cleanup);

describe("Rows contract", () => {
  it("renders caption, columns, ids and first-cell links", () => {
    const { container } = render(
      <Rows
        caption="Orders"
        columns={["Order", "Total"]}
        items={[{ id: "o1", cells: ["o1", "12"], href: "/orders/o1", actions: <button>Edit</button> }]}
      />,
    );
    expect(screen.getByText("Orders").tagName).toBe("CAPTION");
    expect(screen.getByRole("columnheader", { name: "Order" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "o1" }).getAttribute("href")).toBe("/orders/o1");
    expect((container.querySelector('[data-row-id="o1"]') as HTMLElement)).toBeTruthy();
    expect(container.querySelector('[data-count="1"]')).toBeTruthy();
  });

  it("keeps all state out of class names", () => {
    const { container } = render(
      <Rows caption="Blogs" columns={["Title"]} items={[{ id: "b1", cells: ["Post"] }]} />,
    );
    const row = container.querySelector('[data-row-id="b1"]') as HTMLElement;
    expect(row.className).toBe("sf-rows__row");
  });
});
