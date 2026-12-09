import { getServerEnv } from "@/lib/env";

export interface LlmToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmTurnResult {
  text: string | null;
  toolCalls: LlmToolCall[];
}

export type LlmChatMessage =
  | { role: "system" | "user" | "assistant"; content: string }
  | { role: "assistant"; content: string | null; toolCalls: LlmToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export function hasConfiguredLlmProvider(): boolean {
  const env = getServerEnv();
  return Boolean(env.OPENAI_API_KEY || env.GEMINI_API_KEY);
}

/**
 * Provider-independent tool-calling adapter.
 * Uses OpenAI-compatible Chat Completions (supports OpenAI or Gemini's OpenAI endpoint).
 */
export async function callConfiguredLlmWithTools(
  messages: LlmChatMessage[],
  tools: LlmToolSpec[],
): Promise<LlmTurnResult | null> {
  const env = getServerEnv();
  const apiKey = env.OPENAI_API_KEY || env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }

  const baseUrl =
    env.OPENAI_BASE_URL ??
    (env.OPENAI_API_KEY
      ? "https://api.openai.com/v1"
      : "https://generativelanguage.googleapis.com/v1beta/openai");
  const model =
    env.COPILOT_MODEL ??
    (env.OPENAI_API_KEY ? "gpt-4o-mini" : "gemini-2.5-flash");

  const formattedMessages = messages.map((m) => {
    if (m.role === "tool") {
      return {
        role: "tool",
        tool_call_id: m.toolCallId,
        content: m.content,
      };
    }
    if (m.role === "assistant" && "toolCalls" in m) {
      return {
        role: "assistant",
        content: m.content ?? "",
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.arguments),
          },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });

  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: formattedMessages,
      tools: tools.map((t) => ({
        type: "function",
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      })),
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    throw new Error(`LLM provider returned HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{
          id: string;
          function?: { name: string; arguments: string };
        }>;
      };
    }>;
  };

  const msg = json.choices?.[0]?.message;
  if (!msg) return null;

  const toolCalls: LlmToolCall[] = (msg.tool_calls ?? []).map((tc) => {
    let parsedArgs: Record<string, unknown> = {};
    try {
      parsedArgs = JSON.parse(tc.function?.arguments ?? "{}") as Record<
        string,
        unknown
      >;
    } catch {
      parsedArgs = {};
    }
    return {
      id: tc.id,
      name: tc.function?.name ?? "",
      arguments: parsedArgs,
    };
  });

  return {
    text: msg.content ?? null,
    toolCalls,
  };
}
