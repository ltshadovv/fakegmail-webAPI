import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/")({
  server: {
    handlers: {
      GET: () =>
        new Response(
          JSON.stringify(
            {
              name: "FakeGmail API",
              version: "v1",
              authentication: {
                requiredFor: "/api/v1/* operations",
                methods: ["Authorization: Bearer <API_KEY>", "X-API-Key: <API_KEY>"],
                note: "Keep the API key on a trusted server. Do not put it in browser code.",
              },
              endpoints: [
                { method: "GET", path: "/api/v1/status", description: "Check provider availability." },
                { method: "POST", path: "/api/v1/aliases", description: "Generate up to 100 aliases." },
                { method: "POST", path: "/api/v1/inbox", description: "List messages for an alias." },
                { method: "GET", path: "/api/v1/messages?id=<message-id>", description: "Fetch a full message." },
              ],
              documentation: "See the project README for request and response examples.",
            },
            null,
            2,
          ),
          {
            headers: {
              "cache-control": "public, max-age=300",
              "content-type": "application/json; charset=utf-8",
            },
          },
        ),
    },
  },
});
