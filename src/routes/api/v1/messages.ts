import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/messages")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { apiError, apiResponse, providerErrorResponse, requireApiKey } = await import(
          "@/lib/api.server"
        );
        const authError = requireApiKey(request);
        if (authError) return authError;

        const messageId = new URL(request.url).searchParams.get("id")?.trim() ?? "";
        if (!messageId) {
          return apiError(400, "invalid_request", "Provide a message id in the `id` query parameter.");
        }

        try {
          const { readMessage } = await import("@/lib/mail/provider.server");
          const data = await readMessage(messageId);
          return apiResponse({ ok: true, data });
        } catch (error) {
          return providerErrorResponse(error);
        }
      },
    },
  },
});
