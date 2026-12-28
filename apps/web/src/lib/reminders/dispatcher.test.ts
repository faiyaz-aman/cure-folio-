// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { computeDueUtcForLocalTime } from "./dispatcher";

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
});
