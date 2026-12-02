export type InboxMessage = {
  id: string;
  from: string;
  subject: string;
  time: string;
  locked: boolean;
};

export type AliasBatch = {
  aliases: string[];
  requested: number;
};

export type InboxSnapshot = {
  messages: InboxMessage[];
  hidden: number;
};

export type OpenedMessage = {
  id: string;
  from: string;
  subject: string;
  date: string;
  content: string;
  locked: boolean;
  raw: string;
};

export type MailResult<T> = { ok: true; data: T } | { ok: false; error: string };

export type ProviderStatus = { ok: true } | { ok: false; error: string };
