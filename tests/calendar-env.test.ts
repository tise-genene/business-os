import { describe, expect, it } from "vitest";
import { formatDualDate, gregorianToEthiopian } from "@/lib/calendar/ethiopian";

describe("Ethiopian Calendar Conversion", () => {
  it("converts known Gregorian dates to Ethiopian Calendar accurately", () => {
    // September 11, 2024 GC is Meskerem 1, 2017 EC (non-leap EC year)
    const ecNewYear = gregorianToEthiopian(new Date("2024-09-11T00:00:00Z"));
    expect(ecNewYear).toEqual({
      year: 2017,
      month: 1,
      day: 1,
      monthName: "Meskerem",
    });

    const formatted = formatDualDate(new Date("2024-09-11T00:00:00Z"));
    expect(formatted.gregorian).toBe("2024-09-11");
    expect(formatted.ethiopian).toBe("Meskerem 1, 2017 EC");
  });
});
