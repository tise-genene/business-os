import {
  InboxDirection,
  InboxSourceChannel,
  TransactionClassification,
  WhtSupplyType,
} from "@prisma/client";
import Decimal from "decimal.js";
import { sha256Hex } from "@/lib/crypto";
import { toDecimal } from "@/lib/money";

export interface ParsedTransactionCandidate {
  sourceChannel: InboxSourceChannel;
  rawContent: string;
  rawPayloadHash: string;
  externalRef: string | null;
  direction: InboxDirection;
  classification: TransactionClassification;
  classificationConfidence: string;
  classificationReason: string;
  supplyType: WhtSupplyType;
  counterpartyName: string;
  amountEtb: string;
  occurredAt: Date;
  suggestedCategoryRole: string;
}

function parseDateFlexible(raw?: string | null): Date {
  if (!raw) return new Date();
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/.exec(raw.trim());
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (!Number.isNaN(d.getTime())) return d;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function inferCategoryRole(
  classification: TransactionClassification,
  text: string,
): string {
  if (classification === TransactionClassification.BANK_CHARGE) {
    return "BANK_CHARGES_EXPENSE";
  }
  if (classification === TransactionClassification.PAYROLL) {
    return "ADMIN_EXPENSE";
  }
  if (classification === TransactionClassification.TUTOR_OR_CONTRACTOR_PAYOUT) {
    return "DIRECT_DELIVERY_COST";
  }
  const lower = text.toLowerCase();
  if (/\b(rent|lease|office space|utilities|electric|water)\b/.test(lower)) {
    return "RENT_EXPENSE";
  }
  if (/\b(salary|payroll|staff|admin)\b/.test(lower)) {
    return "ADMIN_EXPENSE";
  }
  if (/\b(marketing|ad|facebook|tiktok|promo)\b/.test(lower)) {
    return "MARKETING_EXPENSE";
  }
  return "OPERATING_EXPENSE";
}

export function classifyTransactionText(
  direction: InboxDirection,
  text: string,
): {
  classification: TransactionClassification;
  confidence: string;
  reason: string;
  supplyType: WhtSupplyType;
} {
  const lower = text.toLowerCase();

  if (
    /\b(own account|internal transfer|between own|self transfer|cbe to |dashen to |awash to |abyssinia to )\b/.test(
      lower,
    )
  ) {
    return {
      classification: TransactionClassification.INTERNAL_TRANSFER,
      confidence: "0.9000",
      reason: "Matched internal/own-account transfer keywords.",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.OUTFLOW &&
    /\b(bank charge|service charge|transfer fee|sms fee|bank fee|commission fee)\b/.test(
      lower,
    )
  ) {
    return {
      classification: TransactionClassification.BANK_CHARGE,
      confidence: "0.9200",
      reason: "Matched bank fee / service charge keywords (non-WHT).",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.INFLOW &&
    /\b(loan|credit facility|borrowed|bank loan)\b/.test(lower)
  ) {
    return {
      classification: TransactionClassification.LOAN_PROCEEDS,
      confidence: "0.8600",
      reason: "Matched loan proceeds keywords (liability, not revenue).",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.OUTFLOW &&
    /\b(loan repayment|repay loan|loan installment|principal repayment)\b/.test(lower)
  ) {
    return {
      classification: TransactionClassification.LOAN_REPAYMENT,
      confidence: "0.8600",
      reason: "Matched loan repayment keywords (liability settlement).",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.INFLOW &&
    /\b(owner capital|owner contribution|equity injection|capital injection|shareholder deposit)\b/.test(
      lower,
    )
  ) {
    return {
      classification: TransactionClassification.OWNER_CONTRIBUTION,
      confidence: "0.8800",
      reason: "Matched owner capital contribution keywords (equity, not revenue).",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.OUTFLOW &&
    /\b(owner draw|owner drawing|drawings|owner withdrawal|dividend|personal draw)\b/.test(lower)
  ) {
    return {
      classification: TransactionClassification.OWNER_WITHDRAWAL,
      confidence: "0.8800",
      reason: "Matched owner withdrawal / drawings keywords (equity, non-WHT).",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.OUTFLOW &&
    /\b(refund|chargeback|return payment|refund to customer)\b/.test(lower)
  ) {
    return {
      classification: TransactionClassification.CUSTOMER_REFUND,
      confidence: "0.8400",
      reason: "Matched customer refund keywords (non-WHT).",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.INFLOW &&
    /\b(vendor refund|supplier refund|refund from|rebate)\b/.test(lower)
  ) {
    return {
      classification: TransactionClassification.SUPPLIER_REFUND,
      confidence: "0.8400",
      reason: "Matched supplier refund keywords.",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.OUTFLOW &&
    /\b(payroll|salary|salaries|monthly wage|staff pay)\b/.test(lower)
  ) {
    return {
      classification: TransactionClassification.PAYROLL,
      confidence: "0.9000",
      reason: "Matched employee payroll keywords (Schedule A PAYE, not domestic WHT).",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.OUTFLOW &&
    /\b(tutor|instructor|teaching payout|contractor payout|commission payout)\b/.test(
      lower,
    )
  ) {
    return {
      classification: TransactionClassification.TUTOR_OR_CONTRACTOR_PAYOUT,
      confidence: "0.8500",
      reason: "Matched tutor / contractor payout keywords.",
      supplyType: WhtSupplyType.SERVICES,
    };
  }

  if (
    direction === InboxDirection.INFLOW &&
    /\b(invoice|tuition|retainer|client|customer|package|deposit|subscription|sale)\b/.test(
      lower,
    )
  ) {
    return {
      classification: TransactionClassification.CUSTOMER_RECEIPT,
      confidence: "0.8000",
      reason: "Matched customer receipt / sales deposit keywords.",
      supplyType: WhtSupplyType.EXEMPT_NON_WHT,
    };
  }

  if (
    direction === InboxDirection.OUTFLOW &&
    /\b(rent|landlord|mural|art|decorat|internet|ethio telecom|electric|water|supplier|vendor|goods|inventory|laptop|equipment|repair|service)\b/.test(
      lower,
    )
  ) {
    const isGoods = /\b(goods|inventory|stock|equipment|laptop|furniture|supplies)\b/.test(
      lower,
    );
    return {
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      confidence: "0.8000",
      reason: `Matched supplier/vendor payment keywords (${isGoods ? "goods" : "services"}).`,
      supplyType: isGoods ? WhtSupplyType.GOODS : WhtSupplyType.SERVICES,
    };
  }

  // Generic bank transfer with no clear business context stays UNCERTAIN for human review!
  return {
    classification: TransactionClassification.UNCERTAIN,
    confidence: "0.3500",
    reason:
      "Generic bank/mobile transfer without clear business context—kept UNCERTAIN so it is not misclassified as revenue or expense.",
    supplyType: WhtSupplyType.SERVICES,
  };
}

function parseSingleSmsOrLine(line: string): ParsedTransactionCandidate | null {
  const trimmed = line.trim();
  if (trimmed.length < 6) return null;

  const lower = trimmed.toLowerCase();
  const amtMatch =
    /(?:etb|birr)\s*([\d,]+(?:\.\d{1,4})?)|([\d,]+(?:\.\d{1,4})?)\s*(?:etb|birr)/i.exec(
      trimmed,
    );
  const rawNum = (amtMatch?.[1] ?? amtMatch?.[2] ?? "").replace(/,/g, "");
  if (!rawNum) return null;

  const amount = toDecimal(rawNum);
  if (amount.lte(0)) return null;

  const isTelebirr =
    lower.includes("telebirr") ||
    /transaction id\s*[:#]?\s*[a-z0-9]{6,}/i.test(trimmed);
  const isCbe =
    lower.includes("cbe") ||
    /\bref(?:erence)?\s*[:#]?\s*ft[a-z0-9]+/i.test(trimmed) ||
    /transfered|transferred|credited with|debited with/i.test(trimmed);

  const sourceChannel = isTelebirr
    ? InboxSourceChannel.TELEBIRR_SMS
    : isCbe
      ? InboxSourceChannel.CBE_SMS
      : InboxSourceChannel.RECEIPT_TEXT;

  const isInflow =
    /\b(credited|received|collected|incoming|deposited by|from customer|client paid|loan proceeds|capital injection|vendor refund|supplier refund)\b/i.test(
      trimmed,
    ) && !/\b(debited|transferred|transfered|paid|sent to|bought|spent|repayment|withdrawal)\b/i.test(
      trimmed,
    );

  const direction = isInflow ? InboxDirection.INFLOW : InboxDirection.OUTFLOW;

  const refMatch =
    /(?:ref(?:erence)?|transaction id|txn id|id)\s*[:#]?\s*([A-Za-z0-9\-]{5,32})/i.exec(
      trimmed,
    );
  const externalRef = refMatch?.[1]
    ? refMatch[1].toUpperCase()
    : `AUTO-${sha256Hex(trimmed).slice(0, 14).toUpperCase()}`;

  const partyMatch = isInflow
    ? /\bfrom\s+([A-Za-z0-9\s.&'-]{2,60}?)(?:\s+(?:on|ref|via|for|transaction|etb|\d)|[.,;]|$)/i.exec(
        trimmed,
      )
    : /\b(?:to|paid)\s+([A-Za-z0-9\s.&'-]{2,60}?)(?:\s+(?:on|ref|via|for|transaction|etb|\d)|[.,;]|$)/i.exec(
        trimmed,
      );
  const counterpartyName =
    partyMatch?.[1]?.trim() ||
    (isInflow ? "Sender / Counterparty" : "Recipient / Counterparty");

  const dateMatch = /(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{4}-\d{2}-\d{2})/.exec(
    trimmed,
  );
  const occurredAt = parseDateFlexible(dateMatch?.[1] ?? null);
  const classified = classifyTransactionText(direction, trimmed);

  return {
    sourceChannel,
    rawContent: trimmed,
    rawPayloadHash: sha256Hex(trimmed),
    externalRef,
    direction,
    classification: classified.classification,
    classificationConfidence: classified.confidence,
    classificationReason: classified.reason,
    supplyType: classified.supplyType,
    counterpartyName,
    amountEtb: amount.toFixed(2),
    occurredAt,
    suggestedCategoryRole: inferCategoryRole(classified.classification, trimmed),
  };
}

function splitDelimitedRow(line: string, delimiter: "," | ";" | "\t"): string[] {
  if (delimiter !== ",") {
    return line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ""));
  }
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function trySafeDecimal(raw: string | undefined): Decimal | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/ETB|Birr/gi, "")
    .replace(/,/g, "")
    .replace(/\s+/g, "")
    .trim();
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  try {
    return toDecimal(cleaned);
  } catch {
    return null;
  }
}

function tryParseCsvStatement(rawText: string): ParsedTransactionCandidate[] | null {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  // Real Ethiopian bank statements (CBE/Awash/Dashen) include account metadata banners
  // at the top and "==== END OF RECORD ====" footers at the bottom. Scan for the actual header row.
  let headerIdx = -1;
  let delimiter: "," | ";" | "\t" = ",";

  for (let i = 0; i < Math.min(lines.length, 40); i += 1) {
    const candidate = lines[i]!;
    const lower = candidate.toLowerCase();
    for (const del of [",", "\t", ";"] as const) {
      if (!candidate.includes(del)) continue;
      const cells = splitDelimitedRow(lower, del);
      const hasDateCol = cells.some((c) => c.includes("date"));
      const hasMoneyCol = cells.some((c) =>
        /(debit|credit|amount|withdrawal|deposit|paid out|paid in|dr|cr)/.test(c),
      );
      if (cells.length >= 3 && hasDateCol && hasMoneyCol) {
        headerIdx = i;
        delimiter = del;
        break;
      }
    }
    if (headerIdx >= 0) break;
  }

  if (headerIdx < 0) {
    return null;
  }

  const cols = splitDelimitedRow(lines[headerIdx]!.toLowerCase(), delimiter);
  const dateIdx = cols.findIndex((c) => c.includes("date"));
  const descIdx = cols.findIndex(
    (c) =>
      c.includes("desc") ||
      c.includes("party") ||
      c.includes("narr") ||
      c.includes("particular") ||
      c.includes("detail") ||
      c.includes("remark") ||
      c.includes("name"),
  );
  const debitIdx = cols.findIndex(
    (c) =>
      c.includes("debit") ||
      c.includes("withdraw") ||
      c.includes("paid out") ||
      c === "out" ||
      c === "dr",
  );
  const creditIdx = cols.findIndex(
    (c) =>
      c.includes("credit") ||
      c.includes("deposit") ||
      c.includes("paid in") ||
      c === "in" ||
      c === "cr",
  );
  const amtIdx = cols.findIndex((c) => c.includes("amount"));
  const refIdx = cols.findIndex(
    (c) =>
      c.includes("ref") ||
      c.includes("txn") ||
      c.includes("cheque") ||
      c === "id" ||
      c.includes("trans id"),
  );

  const results: ParsedTransactionCandidate[] = [];

  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const rawLine = lines[i]!;
    if (/^[=\-*_]{4,}$/.test(rawLine) || /\bEND OF RECORD\b/i.test(rawLine)) {
      continue;
    }

    const row = splitDelimitedRow(rawLine, delimiter);
    const dateVal = dateIdx >= 0 ? row[dateIdx] : null;
    const descVal =
      descIdx >= 0 ? row[descIdx] || "Bank Statement Item" : "Bank Statement Item";
    if (/^(opening|closing)\s+balance$/i.test(descVal.trim())) {
      continue;
    }

    const refVal =
      refIdx >= 0 && row[refIdx]
        ? row[refIdx]!.toUpperCase()
        : `CSV-${sha256Hex(rawLine).slice(0, 14).toUpperCase()}`;

    let direction: InboxDirection | null = null;
    let amount = new Decimal(0);

    if (debitIdx >= 0 && creditIdx >= 0) {
      const deb = trySafeDecimal(row[debitIdx]);
      const cred = trySafeDecimal(row[creditIdx]);
      if (deb && deb.gt(0)) {
        direction = InboxDirection.OUTFLOW;
        amount = deb;
      } else if (cred && cred.gt(0)) {
        direction = InboxDirection.INFLOW;
        amount = cred;
      }
    } else if (amtIdx >= 0) {
      const rawAmt = trySafeDecimal(row[amtIdx]);
      if (rawAmt && !rawAmt.isZero()) {
        direction = rawAmt.isNegative() ? InboxDirection.OUTFLOW : InboxDirection.INFLOW;
        amount = rawAmt.abs();
      }
    }

    if (!direction || amount.lte(0)) continue;

    const classified = classifyTransactionText(direction, descVal);
    results.push({
      sourceChannel: InboxSourceChannel.BANK_CSV,
      rawContent: rawLine,
      rawPayloadHash: sha256Hex(rawLine),
      externalRef: refVal,
      direction,
      classification: classified.classification,
      classificationConfidence: classified.confidence,
      classificationReason: classified.reason,
      supplyType: classified.supplyType,
      counterpartyName: descVal.slice(0, 120),
      amountEtb: amount.toFixed(2),
      occurredAt: parseDateFlexible(dateVal),
      suggestedCategoryRole: inferCategoryRole(classified.classification, descVal),
    });
  }

  return results.length > 0 ? results : null;
}

export function parseEthiopianBankInput(rawText: string): ParsedTransactionCandidate[] {
  const csvParsed = tryParseCsvStatement(rawText);
  if (csvParsed) return csvParsed;

  const chunks = rawText
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const parsed: ParsedTransactionCandidate[] = [];
  for (const chunk of chunks) {
    const item = parseSingleSmsOrLine(chunk);
    if (item) parsed.push(item);
  }
  return parsed;
}
