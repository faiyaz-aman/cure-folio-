// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  computeDueUtcForLocalTime,
  resolveReminderExpansionStartDate,
} from "./dispatcher";

vi.mock("server-only", () => ({}));

describe("computeDueUtcForLocalTime", () => {
  it("computes PST and PDT UTC offsets accurately", () => {
    // Winter (PST = UTC-8): 2026-12-28 08:00 -> 16:00 UTC
    const winter = computeDueUtcForLocalTime("2026-12-28", "08:00", "America/Los_Angeles");
    expect(winter.toISOString()).toBe("2026-12-28T16:00:00.000Z");

    // Summer (PDT = UTC-7): 2026-07-15 08:00 -> 15:00 UTC
    const summer = computeDueUtcForLocalTime("2026-07-15", "08:00", "America/Los_Angeles");
    expect(summer.toISOString()).toBe("2026-07-15T15:00:00.000Z");
  });

  it("clamps UTC starts_on to the patient's local today", () => {
    // 2026-12-30T21:56Z is already 2026-12-31 03:26 in Asia/Kolkata, while a
    // Postgres `current_date` default would store 2026-12-30.
    const now = new Date("2026-12-30T21:56:00.000Z");
    expect(
      resolveReminderExpansionStartDate("2026-12-30", "Asia/Kolkata", undefined, now),
    ).toBe("2026-12-31");

    // Future schedule start dates are preserved.
    expect(
      resolveReminderExpansionStartDate("2027-01-05", "Asia/Kolkata", undefined, now),
    ).toBe("2027-01-05");

    // An explicit later fromDate also wins.
    expect(
      resolveReminderExpansionStartDate(
        "2026-12-30",
        "Asia/Kolkata",
        "2027-01-02",
        now,
      ),
    ).toBe("2027-01-02");
  });
});
