import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Field from "@/components/ui/Field";

afterEach(cleanup);

describe("Field contract", () => {
  it("associates the label and help text with the control", () => {
    render(<Field label="Email" name="email" value="" onChange={() => {}} help="Work email" />);
    const input = screen.getByLabelText("Email");
    expect(input.id).toBe("sf-field-email");
    expect(input.getAttribute("aria-describedby")).toBe("sf-field-email-help");
    expect(screen.getByText("Work email").id).toBe("sf-field-email-help");
  });

  it("marks validation errors on the control and the wrapper", () => {
    const { container } = render(
      <Field label="Title" name="title" value="" onChange={() => {}} error="Required" />,
    );
    expect(screen.getByLabelText("Title").getAttribute("aria-invalid")).toBe("true");
    expect((container.firstElementChild as HTMLElement).dataset.invalid).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe("Required");
  });

  it("renders a toggle as a checkbox from the string value", () => {
    render(<Field label="Show" name="show" value="true" onChange={() => {}} kind="toggle" />);
    expect((screen.getByLabelText("Show") as HTMLInputElement).checked).toBe(true);
  });
});
