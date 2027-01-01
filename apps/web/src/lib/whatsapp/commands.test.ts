// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseDeterministicCommand, parseTimeExpression } from "./commands";

describe("parseTimeExpression", () => {
  it("parses 12h, 24h, and bare-hour expressions", () => {
    expect(parseTimeExpression("9 pm")).toBe("21:00");
    expect(parseTimeExpression("10:30 p.m.")).toBe("22:30");
    expect(parseTimeExpression("12:05 am")).toBe("00:05");
    expect(parseTimeExpression("12:00 pm")).toBe("12:00");
    expect(parseTimeExpression("08:15")).toBe("08:15");
    expect(parseTimeExpression("9:05")).toBe("09:05");
    expect(parseTimeExpression("21")).toBe("21:00");
  });

  it("rejects invalid times", () => {
    expect(parseTimeExpression("25:00")).toBeNull();
    expect(parseTimeExpression("08:77")).toBeNull();
    expect(parseTimeExpression("13 pm")).toBeNull();
    expect(parseTimeExpression("tomorrow")).toBeNull();
  });
});

describe("parseDeterministicCommand", () => {
  it("parses help, today, meds, schedule, shares, labs, timeline, metrics", () => {
    expect(parseDeterministicCommand("HELP")).toEqual({ type: "help" });
    expect(parseDeterministicCommand("?")).toEqual({ type: "help" });
    expect(parseDeterministicCommand("TODAY")).toEqual({ type: "today" });
    expect(parseDeterministicCommand("what do I have today?")).toEqual({
      type: "today",
    });
    expect(parseDeterministicCommand("MEDS")).toEqual({ type: "meds" });
    expect(parseDeterministicCommand("SCHEDULE")).toEqual({ type: "schedule" });
    expect(parseDeterministicCommand("APPOINTMENTS")).toEqual({
      type: "appointments",
    });
    expect(parseDeterministicCommand("SHARES")).toEqual({ type: "shares" });
    expect(parseDeterministicCommand("LABS")).toEqual({ type: "labs" });
    expect(parseDeterministicCommand("TIMELINE")).toEqual({ type: "timeline" });
    expect(parseDeterministicCommand("METRICS")).toEqual({ type: "metrics" });
  });

  it("parses dose actions and optional selectors", () => {
    expect(parseDeterministicCommand("TAKEN")).toEqual({
      type: "taken",
      query: null,
    });
    expect(parseDeterministicCommand("taken Metformin")).toEqual({
      type: "taken",
      query: "Metformin",
    });
    expect(parseDeterministicCommand("SNOOZE 30")).toEqual({
      type: "snooze",
      minutes: 30,
    });
    expect(parseDeterministicCommand("SNOWZE 10")).toEqual({
      type: "snooze",
      minutes: 10,
    });
    expect(parseDeterministicCommand("snooze")).toEqual({
      type: "snooze",
      minutes: 10,
    });
    expect(parseDeterministicCommand("SNOOZE 999")).toBeNull();
    expect(parseDeterministicCommand("SKIP 08:00")).toEqual({
      type: "skip",
      query: "08:00",
    });
  });

  it("parses reminder time, timezone, and delete commands", () => {
    expect(parseDeterministicCommand("SET EVENING 21:00")).toEqual({
      type: "set_time",
      slot: "evening",
      time: "21:00",
    });
    expect(parseDeterministicCommand("shift my night medicine to 10:30 pm")).toEqual({
      type: "set_time",
      slot: "bedtime",
      time: "22:30",
    });
    expect(parseDeterministicCommand("change my morning reminder to 7 am")).toEqual({
      type: "set_time",
      slot: "morning",
      time: "07:00",
    });
    expect(parseDeterministicCommand("SET TIMEZONE Asia/Kolkata")).toEqual({
      type: "set_timezone",
      timezone: "Asia/Kolkata",
    });
    expect(parseDeterministicCommand("TIMEZONE America/New_York")).toEqual({
      type: "set_timezone",
      timezone: "America/New_York",
    });
    expect(parseDeterministicCommand("DELETE Metformin")).toEqual({
      type: "delete_medication",
      query: "Metformin",
    });
    expect(parseDeterministicCommand("DELETE")).toEqual({
      type: "delete_medication",
      query: "",
    });
  });

  it("returns null for free-form requests that should reach the agent", () => {
    expect(parseDeterministicCommand("")).toBeNull();
    expect(parseDeterministicCommand("Can I take these together?")).toBeNull();
    expect(parseDeterministicCommand("book me a doctor visit tomorrow")).toBeNull();
  });
});
