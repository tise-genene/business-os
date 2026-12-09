# Product Specification — Eagle Pathway Business OS

## 1. Business Context

**Eagle Pathway Education Services PLC** is an Ethiopian tutoring and education services company based in Addis Ababa. The platform serves as the company's internal financial, operational, and regulatory operating system, structured for future multi-company SaaS expansion.

### Core Operational Model

1. **Students & Guardians**: Parents/guardians enroll students for tutoring across subjects and grade levels.
2. **Tutors & Instructors**: Tutors deliver scheduled lessons under specific tutoring arrangements.
3. **Attendance & Completed Lessons**: Revenue recognition and tutor compensation obligations depend on verified completed lessons, not merely cash deposits.
4. **Student Billing & Payments**: Guardians pay upfront packages, recurring invoices, or partial installments in ETB.
5. **Tutor Compensation & Company Commission**: Depending on the active `CommissionPolicy` and arrangement, Eagle Pathway earns a service/commission share while owing the tutor their net compensation.
6. **Expenses & Cash Flow**: Operational costs (office rent, marketing, staff salaries, utilities, software) are tracked against cash accounts and payable obligations.
7. **Ethiopian Tax & Compliance**: Regulatory rules (VAT, Withholding Tax, Turnover Tax where applicable, Business Income Tax, Employment Income Tax, Pension contributions) change over time via proclamations, regulations, and directives.

### Key Executive Questions the Platform Must Answer

- How much cash did we collect this month vs. how much tuition/commission revenue did we actually earn?
- Which students/guardians have overdue balances or unused prepaid lesson credits?
- How much do we currently owe each tutor for completed lessons?
- What are our monthly operating expenses and true net profit?
- What is our current cash position across bank and cash accounts?
- What Ethiopian tax obligations and filing deadlines are upcoming, and which verified legal rules govern them?
- Can the company afford to hire another employee based on cash runway and recurring obligations?

---

## 2. User Roles & Personas

| Role | Scope | Responsibilities |
| :--- | :--- | :--- |
| **Owner / Founder** | Full organization | Financial oversight, hiring/affordability decisions, policy & role management, final approvals |
| **Finance Manager** | Finance, Accounting, Tax | Invoicing, payment reconciliation, tutor payouts, expense approvals, journal posting, tax prep |
| **Operations Coordinator** | Education Operations | Students, guardians, tutors, arrangements, lesson schedules, attendance tracking |
| **Regulatory Reviewer** | Regulatory Intelligence | Verify official government sources, review extracted proclamations/directives, approve tax rules |
| **Tutor** (Future Portal) | Own lessons & payouts | View assigned schedules, submit lesson completion, view compensation statements |
| **Read-Only Auditor** | Read-only financial/audit | Inspect general ledger, trial balance, audit logs, and source documents |

---

## 3. Application Areas

1. **Executive Overview (`/dashboard`)**: Cash position, revenue earned, cash collected, receivables, tutor liabilities, expenses, net profit, upcoming compliance obligations (real data only; meaningful empty states).
2. **Students & Tutoring Operations (`/operations`)**: Students, guardians, arrangements, schedules, attendance, completed lessons.
3. **Tutors & Compensation (`/tutors`)**: Tutor profiles, effective-dated commission policies, accrued payables, payout batches.
4. **Payments & Receivables (`/receivables`)**: Invoices, ETB payment receipts, allocations, overdue balances, advance tuition.
5. **Expenses & Payables (`/expenses`)**: Operating expenses, vendor bills, approvals, cash disbursements.
6. **Accounting (`/accounting`)**: Chart of Accounts, manual/automated journal entries, General Ledger, Trial Balance, P&L, Balance Sheet, Cash Flow.
7. **Tax & Compliance (`/tax`)**: Tax periods, obligations, verified effective-dated rules, calculation worksheets.
8. **Regulatory Intelligence (`/regulatory`)**: Official source registry, Telegram/web ingestion feed, document review workspace, human verification & approval workflow, alerts.
9. **AI Business Copilot (`/copilot`)**: Source-grounded Q&A, transaction explanation, approval-gated proposed actions.
10. **Settings & Access Control (`/settings`)**: Organization profile, fiscal calendar preferences, member invitations, role & permission management, audit log viewer.

---

## 4. Open Business Questions & Safe Initial Assumptions

| Question | Current Assumption (Configurable Later) | Target Phase |
| :--- | :--- | :--- |
| **Prepaid tuition vs. per-lesson billing** | Support both: cash received before lessons posts to Unearned Revenue (Liability) and recognizes upon completed lessons; post-lesson billing recognizes upon completion/invoice. | Phase 2–3 |
| **Commission structure** | Policies are effective-dated per organization, tutor tier, or arrangement (percentage split, flat per-hour fee, or tiered rate). No hardcoded percentages. | Phase 2 |
| **Tutor employment classification** | Support distinguishing independent contractor tutors (potential WHT applicability) vs. salaried employees (employment income tax/pension) per verified legal rules. | Phase 2 & 4 |
| **Ethiopian Calendar vs. Gregorian** | Store canonical UTC timestamps and ISO dates in PostgreSQL; support dual Gregorian / Ethiopian Calendar (EC) display and Ethiopian fiscal year (Hamle 1 – Sene 30) reporting filters. | Phase 1–3 |
| **VAT vs. Turnover Tax registration status** | Organization profile stores taxpayer category (`VAT_REGISTERED`, `TOT_APPLICABLE`, `EXEMPT`, `UNSPECIFIED`) rather than assuming registration status. | Phase 1 & 4 |
| **Multi-currency** | ETB (`DECIMAL(19, 4)`) is the primary functional currency in Phase 1–3; foreign currency support can be layered via account currency later. | Phase 1 |
