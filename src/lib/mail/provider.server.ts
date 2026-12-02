import type { AliasBatch, InboxMessage, InboxSnapshot } from "./types";

const HOST = "https://www.emailnator.com";

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  Accept: "application/json",
  "Content-Type": "application/json",
  Origin: HOST,
  Referer: `${HOST}/`,
};

type JsonRecord = Record<string, unknown>;

export class ProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderError";
  }
}

function styleIds(dotted: boolean, plus: boolean): number[] {
  const ids: number[] = [];
  if (plus) ids.push(2);
  if (dotted) ids.push(3);
  return ids;
}

function isBlocked(message: JsonRecord): boolean {
  if (message.locked === true || message.blocked === true) return true;
  const from = String(message.from ?? "").toLowerCase();
  return from.includes("blocked") || from.startsWith("locked");
}

async function request(
  method: "GET" | "POST",
  path: string,
  payload?: JsonRecord,
  timeoutMs = 30_000,
): Promise<JsonRecord> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetch(`${HOST}${path}`, {
        method,
        headers: HEADERS,
        body: payload ? JSON.stringify(payload) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new ProviderError("The provider took too long to respond. Try again.");
      }
      throw new ProviderError(
        "Could not reach the mail provider. Check the connection and try again.",
      );
    }

    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }

    if (!response.ok) {
      const detail =
        json && typeof json === "object"
          ? String(
              (json as JsonRecord).message ??
                (json as JsonRecord).error ??
                "",
            )
          : text.slice(0, 180);
      throw new ProviderError(
        detail
          ? `Provider request failed (${response.status}): ${detail}`
          : `Provider request failed (${response.status}).`,
      );
    }

    if (!json || typeof json !== "object" || Array.isArray(json)) {
      throw new ProviderError("The provider returned a response that was not JSON.");
    }

    const record = json as JsonRecord;
    if (typeof record.status === "string" && record.status !== "success") {
      throw new ProviderError(
        String(record.message ?? record.error ?? "The provider rejected the request."),
      );
    }
    return record;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkProviderHealth(): Promise<void> {
  try {
    const response = await fetch(HOST, {
      method: "GET",
      headers: { Accept: "text/html", "User-Agent": HEADERS["User-Agent"] },
      signal: AbortSignal.timeout(12_000),
    });
    await response.body?.cancel();
    if (!response.ok) {
      throw new ProviderError(`The mail provider is unavailable (${response.status}).`);
    }
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("Could not reach the mail provider. Try again in a moment.");
  }
}

export async function createAliases(input: {
  count: number;
  dotted: boolean;
  plus: boolean;
}): Promise<AliasBatch> {
  const { count, dotted, plus } = input;
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new ProviderError("Count must be a whole number from 1 to 100.");
  }
  if (!dotted && !plus) {
    throw new ProviderError("Choose at least one style: dotted or plus.");
  }

  const json = await request(
    "POST",
    "/api/generate-bulk-email",
    { ids: styleIds(dotted, plus), count },
    count > 20 ? 60_000 : 30_000,
  );

  const results = Array.isArray(json.results) ? json.results : [];
  const aliases = results
    .map((item) => {
      if (!item || typeof item !== "object") return "";
      return String((item as JsonRecord).email ?? "").trim();
    })
    .filter((email) => email.includes("@"));

  if (aliases.length === 0) {
    throw new ProviderError("The provider did not return any addresses.");
  }

  return { aliases, requested: count };
}

export async function readInbox(
  email: string,
  includeBlocked: boolean,
): Promise<InboxSnapshot> {
  const address = email.trim();
  if (!address.includes("@") || /\s/.test(address) || address.length > 320) {
    throw new ProviderError("Enter a single email address, like name+test@gmail.com.");
  }

  const first = await request("POST", "/api/message-list", { email: address });
  const limit = Number(first.message_limit);
  const payload =
    Number.isFinite(limit) && limit > 0
      ? await request("POST", "/api/message-list", { email: address, limit })
      : first;

  const raw = Array.isArray(payload.messages) ? payload.messages : [];
  const records = raw.filter(
    (item): item is JsonRecord => Boolean(item) && typeof item === "object",
  );
  const visible = includeBlocked ? records : records.filter((item) => !isBlocked(item));

  const messages: InboxMessage[] = visible
    .map((item) => ({
      id: String(item.id ?? item.messageID ?? ""),
      from: String(item.from ?? "Unknown sender"),
      subject: String(item.subject ?? "(no subject)"),
      time: String(item.time_ago ?? ""),
      locked: isBlocked(item),
    }))
    .filter((item) => item.id.length > 0);

  return { messages, hidden: records.length - visible.length };
}

export async function readMessage(messageId: string): Promise<JsonRecord> {
  const id = messageId.trim();
  if (!id || id.length > 500 || /[\r\n]/.test(id)) {
    throw new ProviderError("That message has no usable id.");
  }
  return request("GET", `/api/message/${encodeURIComponent(id)}`);
}
