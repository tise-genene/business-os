---
name: ethiopian-tax-rule-authoring
description: >-
  Use this skill whenever adding, amending, or auditing Ethiopian VAT, Withholding Tax (WHT), or Income Tax calculations, seed rules, or Copilot tax answers. Ensures provenance, effective dates, withholding-agent eligibility, and legal review gating.
---

# Ethiopian Tax & WHT Authoring Runbook

Never invent Ethiopian tax rates, thresholds, or proclamations, and never hardcode statutory percentages inside application code.

## Rules & Required Fields

Every WHT or tax rule must live as a versioned `TaxRule` in PostgreSQL linked to:
- A `RegulatorySource` (`Official website` / `Legal repository` verified before `VERIFIED` status).
- A `RegulatoryDocument` with SHA-256 `contentHash`, `documentIdentifier` (e.g., `Proclamation No. 1395/2025`), and `effectiveDate`.
- A `LegalProvision` with `articleNumber` and original text excerpt.
- `TaxRule` fields:
  - `transactionScope` (`GOODS`, `SERVICES`, `EXEMPT_NON_WHT`, `ANY`)
  - `thresholdOperator` (`GT` for strict `"more than Birr 20,000"`, `GTE` only when statute explicitly says `>=`)
  - `requiresSupplierTin` (`true` for standard 3%/2%, `false` for non-TIN/unlicensed penal WHT)
  - `withholdingAgentOnly` (`true` so non-withholding-agent entities are not falsely charged WHT)
  - `legalInterpretationStatus` (`VERIFIED_STATUTORY` vs `UNRESOLVED_PROFESSIONAL_REVIEW` with `boundaryNote` for ambiguous statutory text like exact ETB 10,000.00 services)
  - `effectiveFrom` and `effectiveTo` (preserve historical regimes such as `Proc. No. 979/2016` before `2025-07-07`)
  - `approvalStatus: ReviewStatus.PENDING` on seeded or ingested proposals until approved by a human reviewer.

## Verification Checklist

1. Evaluate rules via `evaluateWhtEligibility` (`src/modules/tax/wht-engine.ts`) or `calculateVerifiedTax` (`src/modules/tax/service.ts`).
2. Add Vitest boundary tests covering `threshold - 0.01`, `threshold`, `threshold + 0.01`, historical date lookup, non-withholding-agent orgs, and non-WHT classifications (`BANK_CHARGE`, `INTERNAL_TRANSFER`, `LOAN_PROCEEDS`, `PAYROLL`).
