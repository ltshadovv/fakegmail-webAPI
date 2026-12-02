import { createHash, timingSafeEqual } from "node:crypto";

const JSON_HEADERS = {
  "cache-control": "no-store",
  "content-type": "application/json; charset=utf-8",
};

const MAX_JSON_BYTES = 16 * 1024;

export function apiResponse(body: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  for (const [name, value] of Object.entries(JSON_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(JSON.stringify(body), { status, headers });
}

export function apiError(
  status: number,
  code: string,
  message: string,
  extraHeaders?: HeadersInit,
): Response {
  return apiResponse({ ok: false, error: { code, message } }, status, extraHeaders);
}

/** Return an error response when the request is not authorized, otherwise null. */
export function requireApiKey(request: Request): Response | null {
  const expected = process.env.FAKEGMAIL_API_KEY?.trim() ?? "";
  if (expected.length < 32) {
    return apiError(503, "api_not_configured", "The API is not configured yet.");
  }

  const authorization = request.headers.get("authorization") ?? "";
  const bearerMatch = authorization.match(/^Bearer\s+(\S+)$/i);
  const supplied =
    bearerMatch?.[1] ?? request.headers.get("x-api-key")?.trim() ?? "";

  if (!supplied || supplied.length > 1024) {
    return apiError(401, "unauthorized", "A valid API key is required.", {
      "www-authenticate": "Bearer",
    });
  }

  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  const suppliedDigest = createHash("sha256").update(supplied, "utf8").digest();
  if (!timingSafeEqual(expectedDigest, suppliedDigest)) {
    return apiError(401, "unauthorized", "A valid API key is required.", {
      "www-authenticate": "Bearer",
    });
  }

  return null;
}

export type JsonBodyResult =
  | { ok: true; value: unknown }
  | { ok: false; response: Response };

export async function readJsonBody(request: Request): Promise<JsonBodyResult> {
  const contentType = request.headers
    .get("content-type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase();
  if (contentType !== "application/json") {
    return {
      ok: false,
      response: apiError(415, "unsupported_media_type", "Send a JSON request body."),
    };
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BYTES) {
    return {
      ok: false,
      response: apiError(413, "payload_too_large", "The JSON body must be 16 KB or smaller."),
    };
  }

  if (!request.body) {
    return { ok: false, response: apiError(400, "invalid_json", "A JSON body is required.") };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_JSON_BYTES) {
        await reader.cancel().catch(() => undefined);
        return {
          ok: false,
          response: apiError(413, "payload_too_large", "The JSON body must be 16 KB or smaller."),
        };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, response: apiError(400, "invalid_json", "The JSON body could not be read.") };
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {
        ok: false,
        response: apiError(400, "invalid_request", "The JSON body must be an object."),
      };
    }
    return { ok: true, value };
  } catch {
    return { ok: false, response: apiError(400, "invalid_json", "The request body is not valid JSON.") };
  }
}

export function providerErrorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : "The mail provider request failed.";
  return apiError(502, "provider_error", message);
}
