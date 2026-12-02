import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const inboxRequest = z.object({
  email: z.string().trim().min(3).max(320),
  includeBlocked: z.boolean().default(false),
});

export const Route = createFileRoute("/api/v1/inbox")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { apiError, apiResponse, providerErrorResponse, readJsonBody, requireApiKey } =
          await import("@/lib/api.server");
        const authError = requireApiKey(request);
        if (authError) return authError;

        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = inboxRequest.safeParse(body.value);
        if (!parsed.success) {
          return apiError(400, "invalid_request", "Provide one valid email address.");
        }

        try {
          const { readInbox } = await import("@/lib/mail/provider.server");
          const data = await readInbox(parsed.data.email, parsed.data.includeBlocked);
          return apiResponse({ ok: true, data });
        } catch (error) {
          return providerErrorResponse(error);
        }
      },
    },
  },
});
