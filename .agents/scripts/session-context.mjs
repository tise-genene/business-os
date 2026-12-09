const payload = {
  injectSteps: [
    {
      systemMessage: {
        systemMessage:
          "Eagle Pathway Anti-Slop Harness active: (1) Follow src/app/AGENTS.md (no UI math/tax constants) and src/modules/AGENTS.md (tenant-scoped Decimal.js + TaxRule DB + AuditEvent); (2) Run `npm run verify` before concluding; (3) Run `vitest` ONLY against `eagle_pathway_test` (never `eagle_pathway_dev`).",
      },
    },
  ],
};

process.stdout.write(JSON.stringify(payload));
