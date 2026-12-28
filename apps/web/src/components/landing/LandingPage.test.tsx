import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { LandingPage } from "./LandingPage";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

describe("LandingPage", () => {
  it("renders hero stickers, 3-column footer, and working FAQ buttons", async () => {
    const user = userEvent.setup();
    render(<LandingPage />);

    // Hero heading and footer columns
    expect(
      screen.getByRole("heading", { level: 1 }),
    ).toHaveTextContent(/From.*paper prescriptions to a clearer.*health.*record\./);
    expect(screen.getByText("Product")).toBeInTheDocument();
    expect(screen.getByText("Workflows")).toBeInTheDocument();
    expect(screen.getByText("Trust & Legal")).toBeInTheDocument();

    // First FAQ is open by default; clicking second FAQ expands it and closes first
    const faq1 = screen.getByRole("button", {
      name: /Can it read both handwritten and printed prescriptions\?/i,
    });
    const faq2 = screen.getByRole("button", {
      name: /What happens if an extracted field is wrong or unclear\?/i,
    });

    expect(faq1).toHaveAttribute("aria-expanded", "true");
    expect(faq2).toHaveAttribute("aria-expanded", "false");

    await user.click(faq2);
    expect(faq2).toHaveAttribute("aria-expanded", "true");
    expect(faq1).toHaveAttribute("aria-expanded", "false");

    // Clicking an open FAQ collapses it cleanly
    await user.click(faq2);
    expect(faq2).toHaveAttribute("aria-expanded", "false");
  });
});
