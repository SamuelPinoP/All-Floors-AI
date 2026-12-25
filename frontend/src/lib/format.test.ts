import { afterEach, describe, expect, it, vi } from "vitest";
import { clock, clockTime, duration, gb, hourOf, number, percent, shortOp, timeAgo, timeOf, titleCase } from "./format";

afterEach(() => {
  vi.useRealTimers();
});

describe("number", () => {
  it("groups thousands and rounds to the digits asked for", () => {
    expect(number(1234567)).toBe("1,234,567");
    expect(number(1234.56)).toBe("1,235");
    expect(number(1234.56, 1)).toBe("1,234.6");
    expect(number(0, 2)).toBe("0.00");
  });

  it("shows a dash for a missing value", () => {
    expect(number(null)).toBe("—");
    expect(number(undefined)).toBe("—");
    expect(number(Number.NaN)).toBe("—");
  });
});

describe("gb", () => {
  it("turns megabytes into gigabytes with one decimal", () => {
    expect(gb(8192)).toBe("8.0 GB");
    expect(gb(6656)).toBe("6.5 GB");
    expect(gb(0)).toBe("0.0 GB");
    expect(gb(null)).toBe("—");
  });
});

describe("timeAgo", () => {
  const now = new Date("2026-12-16T12:00:00Z");
  const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();

  it("says how long ago, in the largest sensible unit", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    expect(timeAgo(ago(10))).toBe("just now");
    expect(timeAgo(ago(5 * 60))).toBe("5 min ago");
    expect(timeAgo(ago(3 * 3600))).toBe("3 h ago");
    expect(timeAgo(ago(2 * 86400))).toBe("2 d ago");
  });

  it("treats a time in the future as just now, and bad input as missing", () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    expect(timeAgo(ago(-120))).toBe("just now");
    expect(timeAgo("not a date")).toBe("—");
    expect(timeAgo(null)).toBe("—");
  });
});

describe("a time field", () => {
  it("shows an hour as a time and reads it back", () => {
    expect([timeOf(10.2), timeOf(0), timeOf(24), timeOf(13.5)]).toEqual(["10:12", "00:00", "00:00", "13:30"]);
    expect(hourOf("10:12")).toBeCloseTo(10.2);
    expect(hourOf("")).toBeNull();
    expect(percent(0.385)).toBe("39%");
  });
});

describe("clockTime", () => {
  it("shows a dash for missing or bad input", () => {
    expect(clockTime(undefined)).toBe("—");
    expect(clockTime("yesterday")).toBe("—");
  });
});

describe("titleCase and shortOp", () => {
  it("make backend identifiers readable", () => {
    expect(titleCase("not_configured")).toBe("Not Configured");
    expect(shortOp("assets.place_props")).toBe("place_props");
    expect(shortOp("terrain.erode")).toBe("erode");
    expect(shortOp("preview.compose")).toBe("compose");
  });
});

describe("duration", () => {
  it("shows milliseconds, then seconds", () => {
    expect(duration(420.4)).toBe("420 ms");
    expect(duration(2169)).toBe("2.2 s");
    expect(duration(null)).toBe("—");
  });
});

describe("clock", () => {
  it("turns an hour of the day into a clock time", () => {
    expect(clock(0)).toBe("12:00 AM");
    expect(clock(13.5)).toBe("1:30 PM");
    expect(clock(24)).toBe("12:00 AM");
    expect(clock(23.999)).toBe("12:00 AM");
  });
});
