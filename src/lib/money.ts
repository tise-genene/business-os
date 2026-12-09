import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type MoneyInput = string | number | bigint | Decimal | Prisma.Decimal;

export function toDecimal(value: MoneyInput): Decimal {
  if (value instanceof Decimal) {
    return value;
  }
  return new Decimal(value.toString());
}

export function toPrismaDecimal(value: MoneyInput): Prisma.Decimal {
  return new Prisma.Decimal(toDecimal(value).toFixed(4));
}

export function addMoney(...values: MoneyInput[]): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(toDecimal(v)), new Decimal(0));
}

export function subMoney(a: MoneyInput, b: MoneyInput): Decimal {
  return toDecimal(a).minus(toDecimal(b));
}

export function mulMoney(a: MoneyInput, b: MoneyInput): Decimal {
  return toDecimal(a).times(toDecimal(b));
}

export function divMoney(a: MoneyInput, b: MoneyInput): Decimal {
  const divisor = toDecimal(b);
  if (divisor.isZero()) {
    throw new Error("Division by zero in monetary calculation");
  }
  return toDecimal(a).dividedBy(divisor);
}

export function roundEtb(value: MoneyInput): Decimal {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function formatEtb(value: MoneyInput): string {
  const num = toDecimal(value).toFixed(2);
  const parts = num.split(".");
  const intPart = parts[0] ?? "0";
  const decPart = parts[1] ?? "00";
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `ETB ${withCommas}.${decPart}`;
}
