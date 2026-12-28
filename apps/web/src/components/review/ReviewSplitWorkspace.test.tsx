import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Route } from "next";
import { describe, expect, it, vi } from "vitest";
import { ClinicScheduleView } from "@/components/schedule/ClinicScheduleView";
import {
  SYNTHETIC_APPOINTMENTS,
  SYNTHETIC_REVIEWS,
} from "@/lib/portal/synthetic-data";
import { ReviewSplitWorkspace } from "./ReviewSplitWorkspace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/patient/prescriptions/rx-4092/review",
}));

describe("ReviewSplitWorkspace clinical safety", () => {
  it("prevents patient role from seeing clinician approve/activate action", () => {
    render(
      <ReviewSplitWorkspace
        record={SYNTHETIC_REVIEWS["rx-4092"]!}
        mode="patient"
        backHref={"/patient/prescriptions" as Route}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Save patient-reported draft" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Approve & activate reminders/i }),
    ).not.toBeInTheDocument();
  });

  it("blocks clinician approval until flagged fields are resolved", async () => {
    const user = userEvent.setup();
    render(
      <ReviewSplitWorkspace
        record={SYNTHETIC_REVIEWS["rx-4092"]!}
        mode="clinician"
        backHref={"/staff/reviews" as Route}
      />,
    );

    const approveButton = screen.getByRole("button", {
      name: /Approve & activate reminders/i,
    });
    expect(approveButton).toBeDisabled();

    // Fill the two flagged fields (route & frequency) for Metformin (2nd card)
    const routeInput = document.getElementById("med-2-route")!;
    const freqInput = document.getElementById("med-2-freq")!;
    await user.type(routeInput, "oral");
    await user.type(freqInput, "once daily");

    expect(approveButton).toBeEnabled();
  });
});

describe("ClinicScheduleView scheduler privacy", () => {
  it("hides medication/clinical summary from scheduler role", () => {
    render(
      <ClinicScheduleView
        appointments={SYNTHETIC_APPOINTMENTS}
        roleView="scheduler"
      />,
    );

    expect(
      screen.getByText("Clinical data hidden for scheduler"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Amoxicillin 500 mg/)).not.toBeInTheDocument();
  });

  it("shows authorized clinical summary to clinician role", () => {
    render(
      <ClinicScheduleView
        appointments={SYNTHETIC_APPOINTMENTS}
        roleView="clinician"
      />,
    );

    expect(
      screen.getByText("Authorized clinical summary"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Amoxicillin 500 mg/)).toBeInTheDocument();
  });
});
