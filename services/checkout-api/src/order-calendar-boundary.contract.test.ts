import { describe, expect, it } from "vitest";
import { nextCalendarDay } from "./order-calendar";

describe("calendar day realtime boundary public contract", () => {
  it.each([
    ["Europe/Rome", "2026-03-29T12:00:00.000Z", "2026-03-29T22:00:00.000Z"],
    ["Europe/Rome", "2026-10-25T12:00:00.000Z", "2026-10-25T23:00:00.000Z"],
    ["UTC", "2026-11-30T12:00:00.000Z", "2026-12-01T00:00:00.000Z"],
    ["UTC", "2026-11-30T00:00:00.000Z", "2026-12-01T00:00:00.000Z"],
    ["Europe/Rome", "2026-03-28T23:00:00.000Z", "2026-03-29T22:00:00.000Z"],
    ["Europe/Rome", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z"],
  ])("returns the next local midnight in %s after %s", (zone, input, expected) => {
    const instant = Date.parse(input);
    const boundary = nextCalendarDay(zone, instant);
    expect(boundary).toBe(Date.parse(expected));
    expect(boundary).toBeGreaterThan(instant);
    expect(nextCalendarDay(zone, instant)).toBe(boundary);
  });
});
