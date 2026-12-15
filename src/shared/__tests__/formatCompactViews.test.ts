import { describe, expect, it } from "vitest";
import { formatCompactViews } from "../../utils";

describe("formatCompactViews", () => {
  it("keeps exact numbers under 1000", () => {
    expect(formatCompactViews(0)).toBe("0");
    expect(formatCompactViews(999)).toBe("999");
    expect(formatCompactViews("410")).toBe("410");
  });

  it("uses truncated one-decimal K for thousands", () => {
    expect(formatCompactViews(1000)).toBe("1K");
    expect(formatCompactViews(1499)).toBe("1.4K");
    expect(formatCompactViews(1500)).toBe("1.5K");
    expect(formatCompactViews(1532)).toBe("1.5K");
    expect(formatCompactViews(8700)).toBe("8.7K");
    expect(formatCompactViews(999999)).toBe("999.9K");
  });

  it("uses M for millions", () => {
    expect(formatCompactViews(1_000_000)).toBe("1M");
    expect(formatCompactViews(1_250_000)).toBe("1.2M");
    expect(formatCompactViews(8_700_000)).toBe("8.7M");
  });

  it("handles Persian digits and empty values", () => {
    expect(formatCompactViews("۱۵۳۲")).toBe("1.5K");
    expect(formatCompactViews(null)).toBe("");
    expect(formatCompactViews(undefined)).toBe("");
  });
});
