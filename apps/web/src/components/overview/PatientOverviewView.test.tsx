import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PatientOverviewView } from "./PatientOverviewView";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/patient",
}));

function renderOverview() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PatientOverviewView />
    </QueryClientProvider>,
  );
}

describe("PatientOverviewView", () => {
  it("renders honest synthetic preview labeling and matching reminder count (3)", async () => {
    renderOverview();

    expect(
      screen.getByText(/Synthetic UI preview/),
    ).toBeInTheDocument();
    expect(await screen.findByText("3 reminders today")).toBeInTheDocument();
    expect(screen.getByText("1 prescription to review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Scan prescription" })).toBeEnabled();
  });

  it("toggles optional Mark as taken independently from delivery status", async () => {
    const user = userEvent.setup();
    renderOverview();

    const buttons = await screen.findAllByRole("button", {
      name: "Mark as taken",
    });
    expect(buttons).toHaveLength(3);

    await user.click(buttons[0]!);
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/User-confirmed/)).toBeInTheDocument();
  });

  it("switches cleanly between empty, loading, and error states", async () => {
    const user = userEvent.setup();
    renderOverview();

    await screen.findByText("3 reminders today");

    await user.click(screen.getByRole("button", { name: "Empty" }));
    expect(
      await screen.findByText("Add your first prescription"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Error" }));
    expect(
      await screen.findByText("Could not load your overview"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Loading" }));
    expect(
      screen.getByLabelText("Loading patient overview"),
    ).toBeInTheDocument();
  });
});
