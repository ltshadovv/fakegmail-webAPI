import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import type { AliasBatch, InboxSnapshot, MailResult, OpenedMessage, ProviderStatus } from "./types";

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Something went wrong. Try again.";
}

const generateInput = z.object({
  count: z.number().int().min(1).max(100),
  dotted: z.boolean(),
  plus: z.boolean(),
});

const inboxInput = z.object({
  email: z.string().min(3).max(320),
  includeBlocked: z.boolean(),
});

const messageInput = z.object({
  messageId: z.string().min(1).max(500),
});

export const checkProvider = createServerFn({ method: "GET" }).handler(
  async (): Promise<ProviderStatus> => {
    try {
      const { checkProviderHealth } = await import("./provider.server");
      await checkProviderHealth();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  },
);

export const generateAliases = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }): Promise<MailResult<AliasBatch>> => {
    const parsed = generateInput.safeParse(data);
    if (!parsed.success) {
      return { ok: false, error: "Count must be a whole number from 1 to 100." };
    }
    if (!parsed.data.dotted && !parsed.data.plus) {
      return { ok: false, error: "Choose at least one style: dotted or plus." };
    }
    try {
      const { createAliases } = await import("./provider.server");
      return { ok: true, data: await createAliases(parsed.data) };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  });

export const listMessages = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }): Promise<MailResult<InboxSnapshot>> => {
    const parsed = inboxInput.safeParse(data);
    if (!parsed.success) {
      return { ok: false, error: "Enter a single email address to open its inbox." };
    }
    try {
      const { readInbox } = await import("./provider.server");
      return {
        ok: true,
        data: await readInbox(parsed.data.email, parsed.data.includeBlocked),
      };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  });

export const getMessage = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }): Promise<MailResult<OpenedMessage>> => {
    const parsed = messageInput.safeParse(data);
    if (!parsed.success) {
      return { ok: false, error: "That message has no usable id." };
    }
    try {
      const { readMessage } = await import("./provider.server");
      const record = await readMessage(parsed.data.messageId);
      const dateValue = record.date ?? record.timestamp ?? "";
      return {
        ok: true,
        data: {
          id: typeof record.id === "string" ? record.id : parsed.data.messageId,
          from: typeof record.from === "string" ? record.from : "Unknown sender",
          subject: typeof record.subject === "string" ? record.subject : "(no subject)",
          date: typeof dateValue === "string" || typeof dateValue === "number" ? String(dateValue) : "",
          content: typeof record.content === "string" ? record.content : "",
          locked: record.locked === true,
          raw: JSON.stringify(record, null, 2),
        },
      };
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  });
