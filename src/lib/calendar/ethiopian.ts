const ETHIOPIAN_MONTHS = [
  "Meskerem",
  "Tikimt",
  "Hidar",
  "Tahsas",
  "Tir",
  "Yekatit",
  "Megabit",
  "Miazia",
  "Ginbot",
  "Sene",
  "Hamle",
  "Nehase",
  "Pagume",
] as const;

export interface EthiopianDate {
  year: number;
  month: number;
  day: number;
  monthName: string;
}

const JD_EPOCH_OFFSET_ETHIOPIC = 1723856;

function gregorianToJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

export function gregorianToEthiopian(date: Date): EthiopianDate {
  const jdn = gregorianToJdn(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
  );

  const r = (jdn - JD_EPOCH_OFFSET_ETHIOPIC) % 1461;
  const n = (r % 365) + 365 * Math.floor(r / 1460);

  const year =
    4 * Math.floor((jdn - JD_EPOCH_OFFSET_ETHIOPIC) / 1461) +
    Math.floor(r / 365) -
    Math.floor(r / 1460);
  const month = Math.floor(n / 30) + 1;
  const day = (n % 30) + 1;
  const monthName = ETHIOPIAN_MONTHS[month - 1] ?? "Pagume";

  return { year, month, day, monthName };
}

export function formatDualDate(date: Date): {
  gregorian: string;
  ethiopian: string;
} {
  const gregorian = date.toISOString().slice(0, 10);
  const ec = gregorianToEthiopian(date);
  return {
    gregorian,
    ethiopian: `${ec.monthName} ${ec.day}, ${ec.year} EC`,
  };
}
