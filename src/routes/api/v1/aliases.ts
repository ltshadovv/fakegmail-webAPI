import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const aliasRequest = z.object({
  count: z.number().int().min(1).max(100).default(1),
  dotted: z.boolean().default(true),
  plus: z.boolean().default(true),
});

export const Route = createFileRoute("/api/v1/aliases")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { apiError, apiResponse, providerErrorResponse, readJsonBody, requireApiKey } =
          await import("@/lib/api.server");
        const authError = requireApiKey(request);
        if (authError) return authError;

        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = aliasRequest.safeParse(body.value);
        if (!parsed.success) {
          return apiError(400, "invalid_request", "Count must be an integer from 1 to 100.");
        }
        if (!parsed.data.dotted && !parsed.data.plus) {
          return apiError(400, "invalid_request", "Enable dotted aliases, plus aliases, or both.");
        }

        try {
          const { createAliases } = await import("@/lib/mail/provider.server");
          const data = await createAliases(parsed.data);
          return apiResponse({ ok: true, data });
        } catch (error) {
          return providerErrorResponse(error);
        }
      },
    },
  },
});
