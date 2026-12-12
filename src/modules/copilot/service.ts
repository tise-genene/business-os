import {
  AccountType,
  CopilotMessageRole,
  ProposedActionStatus,
  ReviewStatus,
  SupplierWhtStatus,
  TransactionClassification,
  WhtSupplyType,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { formatEtb, subMoney, toDecimal } from "@/lib/money";
import { recordExpense, recordPayment } from "@/modules/finance/service";
import { recordAuditEvent } from "@/modules/identity/audit";
import { getBusinessRealitySnapshot } from "@/modules/reality/engine";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";
import { evaluateWhtEligibility } from "@/modules/tax/wht-engine";
import {
  callConfiguredLlmWithTools,
  hasConfiguredLlmProvider,
  type LlmChatMessage,
  type LlmToolSpec,
} from "./llm-provider";
import {
  toolEvaluateHiringAffordability,
  toolGetExecutiveSummary,
  toolListAccruedPayables,
  toolListExpenseAndCashAccounts,
  toolListOutstandingReceivables,
  toolSearchApprovedTaxLaw,
  type CopilotCitation,
  type CopilotToolCallTrace,
} from "./tools";

export const copilotAskSchema = z.object({
  sessionId: z.string().optional().nullable(),
  prompt: z.string().trim().min(2).max(2000),
});

export const copilotDecisionSchema = z.object({
  actionId: z.string().min(1),
  decision: z.enum(["APPROVE", "REJECT"]),
});

export function isCopilotLlmConfigured(): boolean {
  return hasConfiguredLlmProvider();
}

export async function listCopilotSessions(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.COPILOT_QUERY);
  return prisma.copilotSession.findMany({
    where: { organizationId: ctx.organizationId, userId: ctx.userId },
    include: {
      messages: { orderBy: { createdAt: "asc" } },
      proposedActions: { orderBy: { createdAt: "desc" } },
    },
    orderBy: { updatedAt: "desc" },
    take: 10,
  });
}

export async function listPendingProposedActions(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.COPILOT_QUERY);
  return prisma.copilotProposedAction.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      requestedBy: { select: { fullName: true } },
      reviewedBy: { select: { fullName: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
}

function isFinancialOverviewIntent(lower: string): boolean {
  return /\b(cash|balance|balances|revenue|profit|loss|margin|summary|financial|position|overview|how much|collected|expense|expenses|income|earning|earned|money|report|ebitda|numbers|stats|metrics|how are we doing|business status)\b/i.test(
    lower,
  );
}

function isGreetingOrHelpIntent(lower: string): boolean {
  const trimmed = lower.trim().replace(/[!?.]+$/, "");
  return (
    /^(hi|hello|hey|selam|yo|good morning|good afternoon|good evening|help|thanks|thank you|ok|okay|cool)$/.test(
      trimmed,
    ) ||
    /\b(what can you do|who are you|how do you work|what can you help|your capabilities)\b/i.test(
      lower,
    )
  );
}

function extractAmountFromText(text: string): string | null {
  const match = text.match(/(\d[\d,]*(?:\.\d+)?)\s*(?:etb|birr)?/i);
  return match?.[1]?.replace(/,/g, "") ?? null;
}

function isTaxQuestion(lower: string): boolean {
  return /\b(tax|vat|wht|withhold|withholding|tot|turnover|government|gov|tin|compliance|law|deduct|remit)\b/i.test(
    lower,
  );
}

function isNewExpenseIntent(lower: string): boolean {
  return (
    /\b(paid|pay|spent|spend|bought|buy|expense|cost|rent|decorat|mural|repair|supplies|internet|electricity|utility|vendor|contractor|freelancer)\b/i.test(
      lower,
    ) && !/\b(owe|how much do we owe|collected|receive|received|customer paid)\b/i.test(lower)
  );
}

function inferVendorAndDescription(prompt: string): {
  vendorName: string;
  description: string;
  preferredSystemRole: string;
  isServicePayment: boolean;
} {
  const lower = prompt.toLowerCase();
  if (lower.includes("rent") || lower.includes("lease")) {
    return {
      vendorName: "Landlord / Facility Vendor",
      description: prompt.slice(0, 200),
      preferredSystemRole: "RENT_EXPENSE",
      isServicePayment: true,
    };
  }
  if (lower.includes("marketing") || lower.includes("ad")) {
    return {
      vendorName: "Marketing Vendor",
      description: prompt.slice(0, 200),
      preferredSystemRole: "MARKETING_EXPENSE",
      isServicePayment: true,
    };
  }
  if (lower.includes("salary") || lower.includes("admin")) {
    return {
      vendorName: "Staff / Admin Payee",
      description: prompt.slice(0, 200),
      preferredSystemRole: "ADMIN_EXPENSE",
      isServicePayment: false,
    };
  }
  if (lower.includes("mural") || lower.includes("art") || lower.includes("decorat")) {
    return {
      vendorName: "Mural / Office Decor Contractor",
      description: "Office mural art & decoration service",
      preferredSystemRole: "OPERATING_EXPENSE",
      isServicePayment: true,
    };
  }
  return {
    vendorName: "Vendor / Service Provider",
    description: prompt.slice(0, 200),
    preferredSystemRole: "OPERATING_EXPENSE",
    isServicePayment: !/\b(bought|goods|inventory|laptop|desk|equipment|supplies)\b/i.test(lower),
  };
}

async function buildEthiopianExpenseTaxGuidance(
  ctx: ActorContext,
  amountStr: string | null,
  isService: boolean,
): Promise<{
  markdown: string;
  citations: CopilotCitation[];
}> {
  const org = await prisma.organization.findUnique({
    where: { id: ctx.organizationId },
    select: {
      taxpayerCategory: true,
      name: true,
      isWithholdingAgent: true,
      legalEntityType: true,
    },
  });

  const vatRules = await prisma.taxRule.findMany({
    where: {
      taxCategory: { in: ["VAT", "TURNOVER_TAX"] },
      approvalStatus: ReviewStatus.APPROVED,
      document: { reviewStatus: ReviewStatus.APPROVED },
    },
    include: { document: true },
    orderBy: { effectiveFrom: "desc" },
  });

  const citations: CopilotCitation[] = vatRules.map((r) => ({
    type: "LEGAL_RULE" as const,
    label: `${r.name} (${r.ruleCode})`,
    reference: r.document.title,
    effectiveDate: r.effectiveFrom.toISOString().slice(0, 10),
  }));

  const vatApproved = vatRules.some((r) => r.taxCategory === "VAT");
  const vatStatusTag = vatApproved
    ? "Approved in Tax KB"
    : "Statutory Reference (Confirm & Approve in /tax)";

  const lines: string[] = [];
  lines.push(`### Ethiopian Tax & Government Obligations for This Expense`);

  if (amountStr) {
    const supplyType = isService ? WhtSupplyType.SERVICES : WhtSupplyType.GOODS;
    const whtEval = await evaluateWhtEligibility({
      organizationId: ctx.organizationId,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType,
      supplierStatus: SupplierWhtStatus.UNKNOWN,
      grossAmountEtb: amountStr,
      transactionDate: new Date(),
      requireApprovedRules: false,
    });

    if (whtEval.ruleCode && whtEval.documentTitle) {
      citations.push({
        type: "LEGAL_RULE",
        label: `${whtEval.ruleName} (${whtEval.ruleCode})`,
        reference: `${whtEval.documentIdentifier ?? ""} ${whtEval.documentTitle}`.trim(),
        effectiveDate: whtEval.effectiveFrom ?? undefined,
      });
    }

    const whtStatusTag =
      whtEval.ruleApprovalStatus === ReviewStatus.APPROVED
        ? "Approved in Tax KB"
        : whtEval.ruleApprovalStatus === ReviewStatus.PENDING
          ? `Pending Human Approval in /tax (${whtEval.documentIdentifier ?? "Ethiopian Tax Proclamation"})`
          : "No Matching TaxRule Found in KB";

    lines.push(`- **1. Withholding Tax (WHT)** *(${whtStatusTag})*:`);
    if (whtEval.eligible) {
      const amt = toDecimal(amountStr);
      const whtAmt = toDecimal(whtEval.whtAmountEtb);
      const netStandard = subMoney(amt, whtAmt);
      lines.push(
        `  - **Yes — WHT Triggered**: ${whtEval.reason} (Source: \`${whtEval.documentIdentifier ?? whtEval.ruleCode}\` ${whtEval.articleNumber ?? ""}).`,
        `  - **With Valid TIN & Business License**: Withhold **${whtEval.ratePercent}% = ${formatEtb(whtAmt)}** (pay **${formatEtb(netStandard)}** net to vendor, issue WHT receipt, remit **${formatEtb(whtAmt)}** to tax authority).`,
      );
      if (whtEval.alternativeNoTinRatePercent && whtEval.alternativeNoTinWhtEtb) {
        const altWht = toDecimal(whtEval.alternativeNoTinWhtEtb);
        const netAlt = subMoney(amt, altWht);
        lines.push(
          `  - **Without Valid TIN / Business License**: ${whtEval.alternativeNoTinRatePercent}% non-TIN withholding applies = **${formatEtb(altWht)}** (net **${formatEtb(netAlt)}**).`,
        );
      }
      if (whtEval.requiresProfessionalReview && whtEval.boundaryWarnings.length > 0) {
        lines.push(
          `  - **Professional Review Flag**: ${whtEval.boundaryWarnings.join(" ")}`,
        );
      }
    } else {
      lines.push(`  - **Not Applicable / No WHT**: ${whtEval.reason}`);
      if (whtEval.requiresProfessionalReview || whtEval.boundaryWarnings.length > 0) {
        const label = whtEval.requiresProfessionalReview
          ? "Professional Review Required"
          : "Boundary / Legal Note";
        const detail =
          whtEval.boundaryWarnings.length > 0
            ? whtEval.boundaryWarnings.join(" ")
            : "Manual review recommended before filing.";
        lines.push(`  - **${label}**: ${detail}`);
      }
    }
  } else {
    lines.push(
      `- **1. Withholding Tax (WHT)**: Eligibility depends on whether **${org?.name ?? ctx.organizationName}** (${org?.legalEntityType ?? "PLC"}, withholding agent: **${org?.isWithholdingAgent !== false ? "Yes" : "No"}**) exceeds versioned statutory thresholds in \`/tax\` (\`> ETB 20,000\` goods, \`> ETB 10,000\` services under Amendment Proc. 1395/2025) and supplier TIN/license status.`,
    );
  }

  lines.push(
    `- **2. Value Added Tax (VAT — 15%)** *(${vatStatusTag})*:`,
    `  - Because you are the **buyer** paying an expense, you do **not** owe output VAT to the government on this payment.`,
    `  - You only pay **15% VAT** *to the supplier* if the supplier is VAT-registered and issues a valid fiscal/VAT invoice. Because **${org?.name ?? ctx.organizationName}** is \`${org?.taxpayerCategory ?? "UNSPECIFIED"}\`, eligible input VAT on a valid VAT invoice can reduce your VAT payable; otherwise **0% VAT** applies.`,
    `- **3. Business Income Tax Deductibility**:`,
    `  - To deduct this expense from taxable business profit, retain the **bank transfer / payment receipt**, a **signed agreement/invoice**, and valid supplier **TIN / WHT receipt** where required.`,
  );

  return { markdown: lines.join("\n"), citations };
}

async function runLlmOrchestration(
  ctx: ActorContext,
  sessionId: string,
  prompt: string,
  citations: CopilotCitation[],
  toolCalls: CopilotToolCallTrace[],
): Promise<string | null> {
  if (!hasConfiguredLlmProvider()) {
    return null;
  }

  const tools: LlmToolSpec[] = [
    {
      name: "get_executive_summary",
      description: "Get real cash position, revenue earned, receivables, payables, expenses, and profit.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "list_outstanding_receivables",
      description: "List unpaid customer invoices.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "list_accrued_payables",
      description: "List accrued amounts owed to employees, contractors, or agents.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "search_approved_tax_law",
      description: "Search human-approved Ethiopian tax rules and legal documents.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
        required: ["query"],
      },
    },
    {
      name: "evaluate_hiring_affordability",
      description: "Simulate hiring affordability for a monthly gross salary in ETB.",
      parameters: {
        type: "object",
        properties: { monthlyGrossSalaryEtb: { type: "string" } },
        required: ["monthlyGrossSalaryEtb"],
      },
    },
    {
      name: "get_business_reality_snapshot",
      description:
        "Get unified Core financials, Spendable Cash Reserve buffer, Data Quality warnings, and tenant-enabled industry extension slices (e.g., Retail SKU inventory).",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "propose_expense_recording",
      description:
        "Create a PENDING_APPROVAL proposal to record an operating expense. Never mutates ledger directly.",
      parameters: {
        type: "object",
        properties: {
          vendorName: { type: "string" },
          description: { type: "string" },
          amountEtb: { type: "string" },
        },
        required: ["vendorName", "description", "amountEtb"],
      },
    },
  ];

  const priorMessages = await prisma.copilotMessage.findMany({
    where: { sessionId },
    orderBy: { createdAt: "asc" },
    take: 10,
  });

  const messages: LlmChatMessage[] = [
    {
      role: "system",
      content:
        `You are the AI Business & Accounting Copilot for "${ctx.organizationName}" (an Ethiopian company operating in ETB). ` +
        `Never fabricate ledger balances. Always explain Cash vs. Revenue vs. Expense vs. Liability accurately, ` +
        `analyze Ethiopian VAT (15% if supplier is VAT-registered) and Withholding Tax (3% on services >= 10,000 ETB or goods >= 20,000 ETB with TIN/license; 30% if no TIN/license under Proc. 979/2016 & 1395/2025), and propose actions rather than mutating DB directly.`,
    },
    ...priorMessages.map((m) => ({
      role: (m.role === CopilotMessageRole.USER ? "user" : "assistant") as "user" | "assistant",
      content: m.content,
    })),
  ];

  for (let step = 0; step < 3; step += 1) {
    const turn = await callConfiguredLlmWithTools(messages, tools);
    if (!turn) return null;

    if (turn.toolCalls.length === 0) {
      return turn.text;
    }

    messages.push({
      role: "assistant",
      content: turn.text,
      toolCalls: turn.toolCalls,
    });

    for (const tc of turn.toolCalls) {
      let output: unknown;
      if (tc.name === "get_executive_summary") {
        output = await toolGetExecutiveSummary(ctx);
        toolCalls.push({ tool: tc.name, mode: "READ_ONLY", status: "OK" });
      } else if (tc.name === "list_outstanding_receivables") {
        output = await toolListOutstandingReceivables(ctx);
        toolCalls.push({ tool: tc.name, mode: "READ_ONLY", status: "OK" });
      } else if (tc.name === "list_accrued_payables") {
        output = await toolListAccruedPayables(ctx);
        toolCalls.push({ tool: tc.name, mode: "READ_ONLY", status: "OK" });
      } else if (tc.name === "search_approved_tax_law") {
        const res = await toolSearchApprovedTaxLaw(
          ctx,
          String(tc.arguments.query ?? prompt),
        );
        output = res;
        toolCalls.push({ tool: tc.name, mode: "READ_ONLY", status: "OK" });
        for (const rule of res.matchedRules.slice(0, 3)) {
          citations.push({
            type: "LEGAL_RULE",
            label: rule.name,
            reference: rule.document.title,
            effectiveDate: rule.effectiveFrom.toISOString().slice(0, 10),
          });
        }
      } else if (tc.name === "evaluate_hiring_affordability") {
        output = await toolEvaluateHiringAffordability(
          ctx,
          String(tc.arguments.monthlyGrossSalaryEtb ?? "15000"),
        );
        toolCalls.push({ tool: tc.name, mode: "READ_ONLY", status: "OK" });
      } else if (tc.name === "get_business_reality_snapshot") {
        output = await getBusinessRealitySnapshot(ctx);
        toolCalls.push({ tool: tc.name, mode: "READ_ONLY", status: "OK" });
      } else if (tc.name === "propose_expense_recording") {
        assertPermission(ctx, PERMISSIONS.COPILOT_PROPOSE);
        const { expenseAccounts, cashAccounts } =
          await toolListExpenseAndCashAccounts(ctx);
        const cat =
          expenseAccounts.find((a) => a.systemRole === "OPERATING_EXPENSE") ??
          expenseAccounts[0];
        const cash = cashAccounts[0];
        if (!cat || !cash) {
          output = { error: "No expense GL account or cash account configured." };
        } else {
          const amt = toDecimal(String(tc.arguments.amountEtb ?? "0")).toFixed(2);
          const proposal = await prisma.copilotProposedAction.create({
            data: {
              organizationId: ctx.organizationId,
              sessionId,
              requestedByUserId: ctx.userId,
              actionType: "RECORD_EXPENSE",
              summary: `Record ${formatEtb(amt)} operating expense to ${String(tc.arguments.vendorName ?? "Vendor")} (${cat.code} ${cat.name}) from ${cash.name}`,
              payload: {
                vendorName: String(tc.arguments.vendorName ?? "Vendor"),
                description: String(tc.arguments.description ?? prompt.slice(0, 160)),
                amountEtb: amt,
                categoryAccountId: cat.id,
                cashAccountId: cash.id,
              },
            },
          });
          output = { proposalId: proposal.id, status: proposal.status };
          toolCalls.push({ tool: tc.name, mode: "PROPOSE_MUTATION", status: "OK" });
        }
      } else {
        output = { error: `Unknown tool: ${tc.name}` };
      }

      messages.push({
        role: "tool",
        toolCallId: tc.id,
        name: tc.name,
        content: JSON.stringify(output),
      });
    }
  }

  return null;
}

export async function askCopilot(
  ctx: ActorContext,
  rawInput: z.input<typeof copilotAskSchema>,
) {
  assertPermission(ctx, PERMISSIONS.COPILOT_QUERY);
  const parsed = copilotAskSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid copilot prompt", parsed.error.flatten());
  }

  const prompt = parsed.data.prompt;
  const lower = prompt.toLowerCase();

  let session = parsed.data.sessionId
    ? await prisma.copilotSession.findFirst({
        where: {
          id: parsed.data.sessionId,
          organizationId: ctx.organizationId,
          userId: ctx.userId,
        },
      })
    : null;

  if (!session) {
    session = await prisma.copilotSession.create({
      data: {
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        title: prompt.slice(0, 80),
      },
    });
  }

  // Load recent session context BEFORE appending current user message
  const priorMessages = await prisma.copilotMessage.findMany({
    where: { sessionId: session.id },
    orderBy: { createdAt: "desc" },
    take: 8,
  });
  const recentExpenseProposals = await prisma.copilotProposedAction.findMany({
    where: {
      organizationId: ctx.organizationId,
      sessionId: session.id,
      actionType: "RECORD_EXPENSE",
    },
    orderBy: { createdAt: "desc" },
    take: 1,
  });

  await prisma.copilotMessage.create({
    data: {
      sessionId: session.id,
      role: CopilotMessageRole.USER,
      content: prompt,
    },
  });

  const citations: CopilotCitation[] = [];
  const toolCalls: CopilotToolCallTrace[] = [];

  const summary = await toolGetExecutiveSummary(ctx);
  toolCalls.push({
    tool: "get_executive_summary",
    mode: "READ_ONLY",
    status: "OK",
  });
  citations.push({
    type: "LEDGER",
    label: "Live General Ledger & Cash Position",
    reference: `Org ${ctx.organizationSlug}`,
  });

  let replyText: string | null = null;
  try {
    replyText = await runLlmOrchestration(
      ctx,
      session.id,
      prompt,
      citations,
      toolCalls,
    );
  } catch (err) {
    logger.warn("External LLM provider failed; falling back to deterministic copilot", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  if (!replyText) {
    const sections: string[] = [];
    const currentAmount = extractAmountFromText(prompt);
    const priorUserAmount = priorMessages
      .filter((m) => m.role === CopilotMessageRole.USER)
      .map((m) => extractAmountFromText(m.content))
      .find((a) => a !== null) ?? null;
    const latestProposalAmount =
      (recentExpenseProposals[0]?.payload as { amountEtb?: string } | undefined)
        ?.amountEtb ?? null;

    const contextualAmount = currentAmount ?? latestProposalAmount ?? priorUserAmount;
    const hasPriorExpenseContext =
      recentExpenseProposals.length > 0 ||
      priorMessages.some(
        (m) => m.role === CopilotMessageRole.USER && isNewExpenseIntent(m.content.toLowerCase()),
      );

    const askingTax = isTaxQuestion(lower);
    const askingNewExpense =
      isNewExpenseIntent(lower) && (currentAmount !== null || !hasPriorExpenseContext);

    if (askingNewExpense) {
      const amtStr = contextualAmount ? formatEtb(contextualAmount) : "this payment";
      const inferred = inferVendorAndDescription(prompt);

      sections.push(
        `### Accounting Impact of Paying ${amtStr} (${inferred.description})\n` +
          `- **Cash Impact**: Decreases your **Cash / Bank Asset** by ${amtStr} (Credit Cash/Bank).\n` +
          `- **Profit & Loss Impact**: Increases **Operating Expenses** (e.g., \`5090 General Operating Expense\`) by ${amtStr} (Debit Expense), reducing Net Profit by ${amtStr}.\n` +
          `- **Current Company Snapshot**: Cash Position is **${formatEtb(summary.cashPositionEtb)}**, Operating Expenses are **${formatEtb(summary.operatingExpensesEtb)}**, and Net Profit is **${formatEtb(summary.netProfitEtb)}**.`,
      );

      const taxGuidance = await buildEthiopianExpenseTaxGuidance(
        ctx,
        contextualAmount,
        inferred.isServicePayment,
      );
      toolCalls.push({
        tool: "search_approved_tax_law",
        mode: "READ_ONLY",
        status: "OK",
      });
      citations.push(...taxGuidance.citations);
      sections.push(taxGuidance.markdown);

      if (currentAmount && ctx.permissions.includes(PERMISSIONS.COPILOT_PROPOSE)) {
        const { expenseAccounts, cashAccounts } =
          await toolListExpenseAndCashAccounts(ctx);
        const categoryAcc =
          expenseAccounts.find(
            (a) => a.systemRole === inferred.preferredSystemRole,
          ) ??
          expenseAccounts.find((a) => a.systemRole === "OPERATING_EXPENSE") ??
          expenseAccounts[0];
        const cashAccount =
          cashAccounts.find((ca) =>
            lower.includes("cbe")
              ? ca.name.toLowerCase().includes("bank") ||
                ca.institutionName?.toLowerCase().includes("commercial bank")
              : true,
          ) ?? cashAccounts[0];

        if (categoryAcc && cashAccount) {
          const proposal = await prisma.copilotProposedAction.create({
            data: {
              organizationId: ctx.organizationId,
              sessionId: session.id,
              requestedByUserId: ctx.userId,
              actionType: "RECORD_EXPENSE",
              summary: `Record ${amtStr} expense to "${inferred.vendorName}" under ${categoryAcc.code} ${categoryAcc.name} paid from ${cashAccount.name}`,
              payload: {
                vendorName: inferred.vendorName,
                description: inferred.description,
                amountEtb: toDecimal(currentAmount).toFixed(2),
                categoryAccountId: categoryAcc.id,
                cashAccountId: cashAccount.id,
              },
            },
          });
          toolCalls.push({
            tool: "propose_expense_recording",
            mode: "PROPOSE_MUTATION",
            status: "OK",
          });
          sections.push(
            `> **Proposed Action Created (Requires Approval)**: Action \`${proposal.id}\` — *${proposal.summary}*. Click **Approve & Execute** in the right-hand panel to post this expense.`,
          );
        }
      }
    } else if (askingTax && hasPriorExpenseContext) {
      // Follow-up tax question on the prior expense in this conversation!
      const priorText =
        priorMessages.find((m) => m.role === CopilotMessageRole.USER)?.content ?? prompt;
      const inferred = inferVendorAndDescription(priorText);
      const bankMention = lower.includes("cbe")
        ? "CBE Bank Account"
        : lower.includes("cash")
          ? "Cash on Hand"
          : "selected bank/cash account";

      const taxGuidance = await buildEthiopianExpenseTaxGuidance(
        ctx,
        contextualAmount,
        inferred.isServicePayment,
      );
      toolCalls.push({
        tool: "search_approved_tax_law",
        mode: "READ_ONLY",
        status: "OK",
      });
      citations.push(...taxGuidance.citations);

      sections.push(
        `### Tax Breakdown for Your ${contextualAmount ? formatEtb(contextualAmount) : ""} Payment via ${bankMention}\n` +
          `Paying from **${bankMention}** confirms this is a traceable bank disbursement (Credit Bank Asset). Here is exactly what applies to the government:\n\n` +
          taxGuidance.markdown,
      );
    } else if (
      lower.includes("collect") ||
      lower.includes("payment") ||
      lower.includes("customer") ||
      lower.includes("client") ||
      lower.includes("receivable") ||
      lower.includes("unearned") ||
      lower.includes("deferred")
    ) {
      const receivables = await toolListOutstandingReceivables(ctx);
      toolCalls.push({
        tool: "list_outstanding_receivables",
        mode: "READ_ONLY",
        status: "OK",
      });

      if (contextualAmount && lower.includes("collect")) {
        const amtStr = formatEtb(contextualAmount);
        sections.push(
          `### Accounting Impact of Collecting ${amtStr}\n` +
            `- **Cash vs. Revenue**: Collecting ${amtStr} increases your **Cash/Bank Asset** by ${amtStr}, **not** immediate company revenue.\n` +
            `- If collected upfront before goods/services are delivered, it credits **Unearned / Deferred Revenue (Liability)** until delivery is completed and verified.\n` +
            `- If settling an existing issued invoice, it credits **Accounts Receivable (Asset)**.\n` +
            `- **Current Company Snapshot**: Cash Position is ${formatEtb(summary.cashPositionEtb)}, Unearned Revenue Liability is ${formatEtb(summary.unearnedRevenueEtb)}, and Earned Revenue is ${formatEtb(summary.revenueEarnedEtb)}.`,
        );

        if (currentAmount && ctx.permissions.includes(PERMISSIONS.COPILOT_PROPOSE)) {
          const [firstCustomer, firstCash] = await Promise.all([
            prisma.customer.findFirst({
              where: { organizationId: ctx.organizationId },
              orderBy: { createdAt: "asc" },
            }),
            prisma.cashAccount.findFirst({
              where: { organizationId: ctx.organizationId, isActive: true },
              orderBy: { createdAt: "asc" },
            }),
          ]);

          if (firstCustomer && firstCash) {
            const proposal = await prisma.copilotProposedAction.create({
              data: {
                organizationId: ctx.organizationId,
                sessionId: session.id,
                requestedByUserId: ctx.userId,
                actionType: "RECORD_PAYMENT",
                summary: `Record ${amtStr} advance customer receipt from ${firstCustomer.name} into ${firstCash.name}`,
                payload: {
                  customerId: firstCustomer.id,
                  cashAccountId: firstCash.id,
                  amountEtb: toDecimal(currentAmount).toFixed(2),
                  paymentMethod: "BANK_TRANSFER",
                },
              },
            });
            toolCalls.push({
              tool: "propose_payment_recording",
              mode: "PROPOSE_MUTATION",
              status: "OK",
            });
            sections.push(
              `> **Proposed Action Created (Requires Approval)**: Action \`${proposal.id}\` — *${proposal.summary}*. Verify the customer and approve on the right panel before any ledger entry is posted.`,
            );
          } else {
            sections.push(
              `- **Missing Prerequisite**: No customer or cash account is configured yet. Create a customer under *Customers & Delivery* before proposing a payment record.`,
            );
          }
        }
      } else {
        sections.push(
          `### Payments & Outstanding Receivables\n` +
            `- Total Cash Collected: **${formatEtb(summary.cashCollectedEtb)}**\n` +
            `- Outstanding Receivables (GL): **${formatEtb(summary.outstandingReceivablesEtb)}**\n` +
            `- Open Invoices: **${receivables.length}**` +
            (receivables.length > 0
              ? "\n" +
                receivables
                  .slice(0, 5)
                  .map(
                    (r) =>
                      `  - ${r.invoiceNumber} (${r.customer.name}): ${formatEtb(r.outstandingEtb)} due`,
                  )
                  .join("\n")
              : "\n  - No unpaid customer invoices currently exist."),
        );
      }
    }

    if (
      lower.includes("owe") ||
      lower.includes("payable") ||
      lower.includes("contractor") ||
      lower.includes("staff") ||
      lower.includes("commission") ||
      lower.includes("payout")
    ) {
      const payables = await toolListAccruedPayables(ctx);
      toolCalls.push({
        tool: "list_accrued_payables",
        mode: "READ_ONLY",
        status: "OK",
      });

      sections.push(
        `### Accrued Payables & Net Margin\n` +
          `- Total Accrued Payables (GL): **${formatEtb(summary.accruedPayablesEtb)}**\n` +
          `- Net Company Margin on Assigned Contracts: **${formatEtb(summary.companyMarginEtb)}**\n` +
          (payables.length > 0
            ? payables
                .map(
                  (p) =>
                    `- ${p.payeeName} (${p.payeeType}): **${formatEtb(p.totalOwedEtb)}** across ${p.itemsCount} item(s)`,
                )
                .join("\n")
            : `- No unpaid contractor, agent, or staff accruals at this time.`),
      );
    }

    if (askingTax && !askingNewExpense && !hasPriorExpenseContext) {
      const taxSearch = await toolSearchApprovedTaxLaw(ctx, prompt);
      toolCalls.push({
        tool: "search_approved_tax_law",
        mode: "READ_ONLY",
        status: "OK",
      });

      if (taxSearch.matchedRules.length === 0 && taxSearch.matchedDocs.length === 0) {
        const pendingRulesCount = await prisma.taxRule.count({
          where: { approvalStatus: ReviewStatus.PENDING },
        });
        sections.push(
          `### Ethiopian Tax & Regulatory Status\n` +
            `- **Verification Required**: No human-approved Ethiopian tax rules are active yet` +
            (pendingRulesCount > 0
              ? ` (${pendingRulesCount} statutory tax rule(s) including WHT & VAT are queued in *Tax & Compliance* awaiting human approval).`
              : `.`) +
            `\n- Go to **Regulatory Intelligence** and **Tax & Compliance** to approve the official rules for your company.`,
        );
      } else {
        for (const rule of taxSearch.matchedRules.slice(0, 5)) {
          citations.push({
            type: "LEGAL_RULE",
            label: `${rule.name} (${rule.ruleCode})`,
            reference: `${rule.document.title}${rule.provision ? ` · Art. ${rule.provision.articleNumber}` : ""}`,
            effectiveDate: rule.effectiveFrom.toISOString().slice(0, 10),
          });
        }
        sections.push(
          `### Approved Ethiopian Tax Rules & Sources\n` +
            taxSearch.matchedRules
              .slice(0, 5)
              .map(
                (r) =>
                  `- **${r.name}** (\`${r.ruleCode}\`, ${r.taxpayerCategory}): Effective ${r.effectiveFrom.toISOString().slice(0, 10)}, Source: *${r.document.title}* (${r.document.source.name})${r.provision ? `, Article ${r.provision.articleNumber}` : ""}.`,
              )
              .join("\n"),
        );
      }
    }

    if (
      lower.includes("inventory") ||
      lower.includes("stock") ||
      lower.includes("sku") ||
      lower.includes("spendable") ||
      lower.includes("reserve") ||
      lower.includes("reality")
    ) {
      const reality = await getBusinessRealitySnapshot(ctx);
      toolCalls.push({
        tool: "get_business_reality_snapshot",
        mode: "READ_ONLY",
        status: "OK",
      });
      for (const slice of reality.extensionSlices) {
        for (const cit of slice.citations) {
          citations.push({
            type: "OPERATIONS",
            label: cit.label,
            reference: cit.reference,
          });
        }
      }
      const extLines =
        reality.extensionSlices.length > 0
          ? reality.extensionSlices
              .map(
                (s) =>
                  `- **${s.label}**: ${s.highlights.join(" ")}`,
              )
              .join("\n")
          : "- No industry-specific extensions enabled for this workspace.";

      sections.push(
        `### Federated Business Reality (${ctx.organizationName})\n` +
          `- **True Spendable Cash**: ${formatEtb(reality.coreFinance.trueSpendableCashEtb)} (Configured Reserve Buffer: ${formatEtb(reality.policies.minimumCashReserveEtb)}, Cash Above Reserve: **${formatEtb(reality.coreFinance.spendableCashAboveReserveEtb)}**)\n` +
          `- **Enabled Extensions**: ${reality.enabledExtensions.length > 0 ? reality.enabledExtensions.join(", ") : "Core Only"}\n` +
          extLines,
      );
    }

    if (lower.includes("hire") || lower.includes("afford") || lower.includes("salary")) {
      const simSalary = contextualAmount ?? "15000";
      const sim = await toolEvaluateHiringAffordability(ctx, simSalary);
      toolCalls.push({
        tool: "evaluate_hiring_affordability",
        mode: "READ_ONLY",
        status: "OK",
      });
      sections.push(
        `### Hiring Affordability Analysis (Assuming ${formatEtb(sim.proposedMonthlySalaryEtb)}/month)\n` +
          `- Current Cash Position: **${formatEtb(sim.cashPositionEtb)}**\n` +
          `- Less Accrued Payables: **${formatEtb(sim.accruedPayablesEtb)}**\n` +
          `- Net Available Cash: **${formatEtb(sim.netAvailableCashEtb)}**\n` +
          `- Current Cumulative Net Profit: **${formatEtb(sim.currentNetProfitEtb)}**\n` +
          `- Estimated Salary Coverage from Net Cash: **${sim.estimatedSalaryCoverageMonths} month(s)** (${sim.canCoverFirstMonthFromNetCash ? "covers first month" : "insufficient net cash for first month"}).`,
      );
    }

    if (sections.length === 0) {
      if (isGreetingOrHelpIntent(lower)) {
        const reality = await getBusinessRealitySnapshot(ctx);
        const modeNote = hasConfiguredLlmProvider()
          ? "Live LLM + Ledger Tools"
          : "Deterministic Guardrail Mode (set `OPENAI_API_KEY` or `GEMINI_API_KEY` in `.env` for free-form conversational AI)";
        sections.push(
          `### Business OS Copilot — Ready for ${ctx.organizationName}\n` +
            `- **Active Engine**: ${modeNote}\n` +
            `- **Enabled Modules**: ${reality.enabledExtensions.length > 0 ? reality.enabledExtensions.join(", ") : "Universal Core Ledger"}\n` +
            `- **What I Can Answer & Stage Safely**:\n` +
            `  - **Cash & Profitability**: *"What is our financial position and true spendable cash?"*\n` +
            `  - **Expenses & Ethiopian Taxes**: *"We paid 27,000 ETB to a contractor — what VAT/WHT applies?"*\n` +
            `  - **Customer Receipts & AR**: *"We collected 20,000 ETB from a customer. Record it or explain cash vs revenue."*\n` +
            `  - **Hiring & Payables**: *"Can we afford to hire at 15,000 ETB/month?"* or *"How much do we owe staff/contractors?"*\n` +
            `  - **Operations / Stock**: *"Check our inventory and spendable cash reserve."*`,
        );
      } else if (isFinancialOverviewIntent(lower)) {
        sections.push(
          `### Financial Position Summary (${ctx.organizationName})\n` +
            `- **Cash Position**: ${formatEtb(summary.cashPositionEtb)}\n` +
            `- **Cash Collected**: ${formatEtb(summary.cashCollectedEtb)}\n` +
            `- **Earned Operating Revenue**: ${formatEtb(summary.revenueEarnedEtb)}\n` +
            `- **Unearned / Deferred Revenue (Liability)**: ${formatEtb(summary.unearnedRevenueEtb)}\n` +
            `- **Outstanding Receivables**: ${formatEtb(summary.outstandingReceivablesEtb)}\n` +
            `- **Accrued Payables**: ${formatEtb(summary.accruedPayablesEtb)}\n` +
            `- **Operating Expenses**: ${formatEtb(summary.operatingExpensesEtb)}\n` +
            `- **Net Profit**: ${formatEtb(summary.netProfitEtb)}`,
        );
      } else {
        const modeHint = hasConfiguredLlmProvider()
          ? "No accounting, tax, or operational action could be mapped from that message."
          : "Running in **Deterministic Guardrail Mode** (no `OPENAI_API_KEY` or `GEMINI_API_KEY` is configured), so unrecognized or off-topic text is not sent to a general chat model.";
        sections.push(
          `### Didn't Recognize a Business or Tax Question\n` +
            `${modeHint}\n` +
            `- Try asking a concrete question about **cash position, customer payments, expenses, VAT/WHT rules, payables, inventory, or hiring affordability** (for example: *"What is our spendable cash?"* or *"We paid 27,000 ETB for office rent — what tax applies?"*).`,
        );
      }
    }

    replyText = sections.join("\n\n");
  }

  const assistantMessage = await prisma.$transaction(async (tx) => {
    const msg = await tx.copilotMessage.create({
      data: {
        sessionId: session.id,
        role: CopilotMessageRole.ASSISTANT,
        content: replyText,
        citations: citations as unknown as object[],
        toolCalls: toolCalls as unknown as object[],
      },
    });

    await tx.copilotSession.update({
      where: { id: session.id },
      data: { updatedAt: new Date() },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "copilot.queried",
      entityType: "CopilotSession",
      entityId: session.id,
      metadata: {
        toolsUsed: toolCalls.map((t) => t.tool),
      },
    });

    return msg;
  });

  const proposedActions = await listPendingProposedActions(ctx);

  return { session, message: assistantMessage, citations, toolCalls, proposedActions };
}

export async function decideProposedAction(
  ctx: ActorContext,
  rawInput: z.input<typeof copilotDecisionSchema>,
) {
  assertPermission(ctx, PERMISSIONS.COPILOT_APPROVE);
  const parsed = copilotDecisionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid decision request", parsed.error.flatten());
  }

  const action = await prisma.copilotProposedAction.findFirst({
    where: {
      id: parsed.data.actionId,
      organizationId: ctx.organizationId,
    },
  });

  if (!action) {
    throw new NotFoundError("Proposed action not found in this organization");
  }
  if (action.status !== ProposedActionStatus.PENDING_APPROVAL) {
    throw new ValidationError(`Action is already ${action.status}`);
  }

  if (parsed.data.decision === "REJECT") {
    return prisma.$transaction(async (tx) => {
      const updated = await tx.copilotProposedAction.update({
        where: { id: action.id },
        data: {
          status: ProposedActionStatus.REJECTED,
          reviewedByUserId: ctx.userId,
          reviewedAt: new Date(),
        },
      });
      await recordAuditEvent(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.userId,
        action: "copilot.proposal_rejected",
        entityType: "CopilotProposedAction",
        entityId: action.id,
        metadata: { actionType: action.actionType },
      });
      return updated;
    });
  }

  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);

  let resultMeta: Record<string, unknown>;

  if (action.actionType === "RECORD_EXPENSE") {
    const payload = action.payload as {
      vendorName: string;
      description: string;
      amountEtb: string;
      categoryAccountId: string;
      cashAccountId: string;
    };
    const expenseAccount = await prisma.account.findFirst({
      where: {
        id: payload.categoryAccountId,
        organizationId: ctx.organizationId,
        type: AccountType.EXPENSE,
      },
    });
    if (!expenseAccount) {
      throw new NotFoundError("Target expense GL account not found");
    }
    const res = await recordExpense(ctx, {
      vendorName: payload.vendorName,
      description: payload.description,
      amountEtb: payload.amountEtb,
      categoryAccountId: expenseAccount.id,
      cashAccountId: payload.cashAccountId,
      expenseDate: new Date(),
    });
    resultMeta = {
      expenseId: res.expense.id,
      journalEntryNumber: res.journalEntry?.entryNumber ?? "COMMITTED",
    };
  } else {
    const payload = action.payload as {
      customerId: string;
      cashAccountId: string;
      amountEtb: string;
      paymentMethod:
        | "BANK_TRANSFER"
        | "CASH"
        | "TELEBIRR"
        | "CBE_BIRR"
        | "CHEQUE"
        | "OTHER";
    };

    const res = await recordPayment(ctx, {
      idempotencyKey: `copilot-${action.id}`,
      customerId: payload.customerId,
      cashAccountId: payload.cashAccountId,
      amountEtb: payload.amountEtb,
      receivedAt: new Date(),
      paymentMethod: payload.paymentMethod,
      notes: `Approved from Copilot proposal ${action.id}`,
    });
    resultMeta = {
      paymentId: res.payment.id,
      journalEntryNumber: res.journalEntry.entryNumber,
    };
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.copilotProposedAction.update({
      where: { id: action.id },
      data: {
        status: ProposedActionStatus.APPROVED_EXECUTED,
        reviewedByUserId: ctx.userId,
        reviewedAt: new Date(),
        resultMetadata: resultMeta as object,
      },
    });
    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "copilot.proposal_approved_executed",
      entityType: "CopilotProposedAction",
      entityId: action.id,
      metadata: resultMeta,
    });
    return updated;
  });
}
