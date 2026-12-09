import { ContentLanguage } from "@prisma/client";
import { extractText } from "unpdf";
import { detectLanguage } from "./telegram-adapter";

export interface ExtractedLink {
  url: string;
  label: string;
  isPdf: boolean;
}

export interface ExtractedProvisionDraft {
  articleNumber: string;
  heading: string;
  provisionText: string;
  language: ContentLanguage;
}

export function htmlToReadableText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(p|div|li|tr|h[1-6]|br)\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function extractDocumentLinksFromHtml(
  baseUrl: string,
  html: string,
): ExtractedLink[] {
  const linkRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const seen = new Set<string>();
  const results: ExtractedLink[] = [];

  let match: RegExpExecArray | null;
  while ((match = linkRegex.exec(html)) !== null) {
    const rawHref = match[1]?.trim() ?? "";
    const rawLabel = htmlToReadableText(match[2] ?? "").replace(/\s+/g, " ").trim();
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("javascript:") || rawHref.startsWith("mailto:")) {
      continue;
    }

    let resolved: string;
    try {
      resolved = new URL(rawHref, baseUrl).toString();
    } catch {
      continue;
    }

    if (seen.has(resolved)) continue;
    seen.add(resolved);

    const isPdf = /\.pdf(\?|$)/i.test(resolved);
    const isRelevant =
      isPdf ||
      /proclamation|directive|regulation|law|tax|vat|withholding|notice|circular|አዋጅ|መመሪያ|ደንብ|ግብር|ታክስ/i.test(
        `${resolved} ${rawLabel}`,
      );

    if (isRelevant) {
      results.push({
        url: resolved,
        label: rawLabel || resolved.split("/").pop() || "Official Document",
        isPdf,
      });
    }
  }

  return results;
}

export async function extractTextFromDocumentBuffer(
  buffer: Buffer,
  mimeType: string,
  filename?: string,
): Promise<string> {
  const lowerMime = mimeType.toLowerCase();
  const lowerName = (filename ?? "").toLowerCase();

  if (lowerMime.includes("pdf") || lowerName.endsWith(".pdf")) {
    const { text } = await extractText(new Uint8Array(buffer), { mergePages: true });
    return text.trim();
  }

  const utf8 = buffer.toString("utf8");
  if (lowerMime.includes("html") || lowerName.endsWith(".html") || lowerName.endsWith(".htm")) {
    return htmlToReadableText(utf8);
  }

  return utf8.trim();
}

export function splitIntoLegalProvisions(
  text: string,
  effectiveDate?: Date | null,
): ExtractedProvisionDraft[] {
  const lines = text.split(/\r?\n/);
  const markerRegex = /^(?:Article|Section|አንቀጽ)\s+([0-9፩-፼]+[A-Za-z0-9.\-]*)(?:[.:]\s*(.*))?$/i;

  const provisions: ExtractedProvisionDraft[] = [];
  let currentArticle: string | null = null;
  let currentHeading = "";
  let buffer: string[] = [];

  function flush() {
    if (currentArticle && buffer.length > 0) {
      const provisionText = buffer.join("\n").trim();
      if (provisionText) {
        provisions.push({
          articleNumber: currentArticle,
          heading: currentHeading || `Article ${currentArticle}`,
          provisionText,
          language: detectLanguage(provisionText),
        });
      }
    }
    buffer = [];
  }

  for (const line of lines) {
    const trimmed = line.trim();
    const m = markerRegex.exec(trimmed);
    if (m) {
      flush();
      currentArticle = m[1] ?? "1";
      currentHeading = (m[2] ?? "").trim() || trimmed;
    } else if (currentArticle) {
      buffer.push(line);
    }
  }
  flush();

  // If no explicit Article/አንቀጽ markers found, keep full text as a single Provision 1
  // so FTS and cited retrieval still work without fabricating article numbers.
  if (provisions.length === 0 && text.trim().length > 0) {
    const snippet = text.trim().slice(0, 12000);
    provisions.push({
      articleNumber: effectiveDate ? "FULL_TEXT" : "FULL_TEXT",
      heading: "Full Extracted Text",
      provisionText: snippet,
      language: detectLanguage(snippet),
    });
  }

  return provisions;
}
