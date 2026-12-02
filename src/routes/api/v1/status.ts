import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { apiError, apiResponse, providerErrorResponse, requireApiKey } = await import(
          "@/lib/api.server"
        );
        const authError = requireApiKey(request);
        if (authError) return authError;

        try {
          const { checkProviderHealth } = await import("@/lib/mail/provider.server");
          await checkProviderHealth();
          return apiResponse({ ok: true, data: { provider: "Emailnator", status: "available" } });
        } catch (error) {
          if (error instanceof Error) {
            return apiError(502, "provider_unavailable", error.message);
          }
          return providerErrorResponse(error);
        }
      },
    },
  },
});
