import path from "node:path";
import { fileURLToPath } from "node:url";
import { runInvariantChecks } from "../../scripts/verify-invariants.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..", "..");

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

const input = await readStdin();

if (
  input.continuationActive === true ||
  (input.terminationReason && input.terminationReason !== "NO_TOOL_CALL")
) {
  process.stdout.write(JSON.stringify({ decision: "stop" }));
  process.exit(0);
}

const result = runInvariantChecks(repoRoot);
if (!result.ok) {
  process.stdout.write(
    JSON.stringify({
      decision: "continue",
      reason:
        "Anti-slop invariant check failed. Fix these violations before ending your turn:\n" +
        result.violations.map((v) => `- ${v}`).join("\n"),
    }),
  );
  process.exit(0);
}

process.stdout.write(JSON.stringify({ decision: "stop" }));
