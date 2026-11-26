import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Button from "@/components/ui/Button";

afterEach(cleanup);

describe("Button contract", () => {
  it("renders resolved state/variant/size as data attrs", () => {
    render(<Button variant="danger" size="sm">Delete</Button>);
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button.dataset.state).toBe("idle");
    expect(button.dataset.variant).toBe("danger");
    expect(button.dataset.size).toBe("sm");
    expect(button.getAttribute("type")).toBe("button");
  });

  it("exposes loading and disabled without opacity", () => {
    const { rerender } = render(<Button loading>Saving</Button>);
    expect(screen.getByRole("button").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("button").dataset.state).toBe("loading");
    rerender(<Button disabled>Off</Button>);
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button").dataset.state).toBe("disabled");
  });
});
