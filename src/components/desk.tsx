import { useEffect, useState } from "react";
import { Copy, Download, Lock, Minus, Plus, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { checkProvider, generateAliases, getMessage, listMessages } from "@/lib/mail/api";
import type { InboxMessage, OpenedMessage } from "@/lib/mail/types";

const STORAGE_KEY = "paperlane.aliases";
const PRESETS = [1, 10, 50, 100] as const;

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function safeFilename(value: string) {
  const cleaned = value.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "message";
}

function stampFrom(value: string) {
  if (/^\d+$/.test(value)) {
    const numeric = Number(value);
    const ms = numeric > 1e12 ? numeric : numeric * 1000;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return "";
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return value;
}

function displayWhen(value: string) {
  if (/^\d+$/.test(value)) {
    const numeric = Number(value);
    const ms = numeric > 1e12 ? numeric : numeric * 1000;
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
    }
  }
  return value;
}

function messageHtml(content: string) {
  if (!content) return "";
  if (/<!doctype html|<html[\s>]/i.test(content)) return content;
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${content}</body></html>`;
}

export function Desk() {
  const [status, setStatus] = useState<"checking" | "ready" | "down">("checking");
  const [statusError, setStatusError] = useState("");
  const [count, setCount] = useState(1);
  const [dotted, setDotted] = useState(true);
  const [plus, setPlus] = useState(true);
  const [aliases, setAliases] = useState<string[]>([]);
  const [aliasesReady, setAliasesReady] = useState(false);
  const [busyGen, setBusyGen] = useState(false);
  const [address, setAddress] = useState("");
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [hidden, setHidden] = useState(0);
  const [includeLocked, setIncludeLocked] = useState(false);
  const [opened, setOpened] = useState(false);
  const [busyList, setBusyList] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [message, setMessage] = useState<OpenedMessage | null>(null);
  const [busyMessage, setBusyMessage] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [watching, setWatching] = useState(false);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setAliases(parsed.filter((item): item is string => typeof item === "string"));
        }
      }
    } catch {
      setNote("Saved addresses on this device could not be read.");
    }
    setAliasesReady(true);
  }, []);

  useEffect(() => {
    if (!aliasesReady) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(aliases));
    } catch {
      setError("Could not save addresses on this device. The list is still on screen.");
    }
  }, [aliases, aliasesReady]);

  useEffect(() => {
    let cancelled = false;
    checkProvider()
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setStatus("ready");
          setStatusError("");
        } else {
          setStatus("down");
          setStatusError(result.error);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("down");
        setStatusError("Could not reach the mail provider.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!watching || !address.trim()) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void loadInbox(address, includeLocked, true);
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [watching, address, includeLocked]);

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied((current) => (current === value ? "" : current)), 1500);
    } catch {
      setError("Could not copy that address. Select it and copy it manually.");
    }
  }

  function remember(next: string[]) {
    setAliases((current) => {
      const merged = [...next, ...current.filter((item) => !next.includes(item))];
      return merged.slice(0, 200);
    });
  }

  async function onGenerate() {
    setError("");
    setNote("");
    setBusyGen(true);
    try {
      const result = await generateAliases({ data: { count, dotted, plus } });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      remember(result.data.aliases);
      if (result.data.aliases.length < result.data.requested) {
        setNote(
          `The provider returned ${result.data.aliases.length} of ${result.data.requested} addresses.`,
        );
      }
      if (result.data.aliases.length === 1) {
        setAddress(result.data.aliases[0]);
        await loadInbox(result.data.aliases[0], includeLocked, false);
      }
    } catch {
      setError("Could not generate addresses. Try again.");
    } finally {
      setBusyGen(false);
    }
  }

  async function loadInbox(target: string, withLocked: boolean, quiet: boolean) {
    const trimmed = target.trim();
    if (!trimmed) {
      setError("Enter an address to open its inbox.");
      return;
    }
    if (!quiet) {
      setError("");
      setBusyList(true);
      setMessage(null);
      setActiveId(null);
    }
    try {
      const result = await listMessages({
        data: { email: trimmed, includeBlocked: withLocked },
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpened(true);
      setAddress(trimmed);
      setMessages(result.data.messages);
      setHidden(result.data.hidden);
      setActiveId((current) =>
        current && result.data.messages.some((item) => item.id === current) ? current : null,
      );
    } catch {
      setError("Could not load that inbox. Try again.");
    } finally {
      if (!quiet) setBusyList(false);
    }
  }

  async function openMessage(item: InboxMessage) {
    setActiveId(item.id);
    setError("");
    setBusyMessage(true);
    try {
      const result = await getMessage({ data: { messageId: item.id } });
      if (!result.ok) {
        setMessage(null);
        setError(result.error);
        return;
      }
      setMessage(result.data);
    } catch {
      setMessage(null);
      setError("Could not open that message. Try again.");
    } finally {
      setBusyMessage(false);
    }
  }

  function saveAliases() {
    if (aliases.length === 0) {
      setError("Generate an address before saving a list.");
      return;
    }
    try {
      downloadFile("gmail-aliases.txt", `${aliases.join("\n")}\n`, "text/plain;charset=utf-8");
      setNote(`Saved ${aliases.length} address${aliases.length === 1 ? "" : "es"}.`);
      setError("");
    } catch {
      setError("Could not save the address list.");
    }
  }

  function saveJson() {
    if (!message) return;
    try {
      const id = safeFilename(message.id || activeId || "message");
      downloadFile(`${id}.json`, message.raw, "application/json");
      setNote("Saved the full message as JSON.");
      setError("");
    } catch {
      setError("Could not save the message as JSON.");
    }
  }

  function saveHtml() {
    if (!message) return;
    const html = message.content;
    if (!html) {
      setError("This message has no HTML to save.");
      return;
    }
    try {
      const id = safeFilename(message.id || activeId || "message");
      const date = safeFilename(stampFrom(message.date));
      const filename = date ? `${id}_${date}.html` : `${id}.html`;
      downloadFile(filename, html, "text/html;charset=utf-8");
      setNote("Saved the message as HTML.");
      setError("");
    } catch {
      setError("Could not save the message as HTML.");
    }
  }

  const html = message ? messageHtml(message.content) : "";

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-8 sm:py-10">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3 text-ink">
            <Mark />
            <div>
              <p className="font-display text-2xl font-medium tracking-tight">Paperlane</p>
              <p className="text-sm text-muted">Disposable addresses for sign-up tests.</p>
            </div>
          </div>
          <StatusChip status={status} />
        </div>
        {status === "down" ? (
          <p className="max-w-xl text-sm text-danger" role="alert">
            {statusError} Disposable addresses come from the public inbox service, and this desk
            cannot mint or read mail without it.
          </p>
        ) : null}
      </header>

      <main className="mx-auto grid w-full max-w-6xl gap-6 px-4 pb-16 sm:px-8 lg:grid-cols-5">
        <section className="panel flex flex-col gap-6 p-5 lg:col-span-2">
          <div className="flex flex-col gap-1">
            <h1 className="font-display text-3xl font-medium tracking-tight">New addresses</h1>
            <p className="text-sm text-muted">One address, or a batch of up to 100.</p>
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Button
                variant="quiet"
                size="icon"
                aria-label="Fewer addresses"
                onClick={() => setCount((value) => Math.max(1, value - 1))}
              >
                <Minus className="size-4" />
              </Button>
              <input
                className="field w-24 text-center font-medium tabular-nums"
                inputMode="numeric"
                aria-label="Number of addresses"
                value={count}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (!Number.isFinite(next)) return;
                  setCount(Math.min(100, Math.max(1, Math.round(next))));
                }}
              />
              <Button
                variant="quiet"
                size="icon"
                aria-label="More addresses"
                onClick={() => setCount((value) => Math.min(100, value + 1))}
              >
                <Plus className="size-4" />
              </Button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {PRESETS.map((preset) => (
                <Button
                  key={preset}
                  variant={count === preset ? "pressed" : "ghost"}
                  onClick={() => setCount(preset)}
                  aria-pressed={count === preset}
                >
                  {preset}
                </Button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant={dotted ? "pressed" : "quiet"}
                aria-pressed={dotted}
                onClick={() => setDotted((value) => !value)}
              >
                Dotted
              </Button>
              <Button
                variant={plus ? "pressed" : "quiet"}
                aria-pressed={plus}
                onClick={() => setPlus((value) => !value)}
              >
                Plus
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Button className="flex-1" disabled={busyGen || (!dotted && !plus)} onClick={() => void onGenerate()}>
              {busyGen ? "Generating…" : count === 1 ? "Generate address" : `Generate ${count}`}
            </Button>
            <Button variant="quiet" onClick={saveAliases} disabled={aliases.length === 0}>
              <Download className="size-4" />
              Save list
            </Button>
          </div>
          {!dotted && !plus ? (
            <p className="text-sm text-danger">Choose at least one style: dotted or plus.</p>
          ) : null}

          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-medium">On this device</h2>
              <span className="text-sm text-muted tabular-nums">{aliases.length}</span>
            </div>
            {aliases.length === 0 ? (
              <p className="text-sm text-muted">
                Generated addresses stay in this browser so you can reopen them later.
              </p>
            ) : (
              <ul className="flex max-h-80 flex-col gap-2 overflow-auto">
                {aliases.map((alias) => (
                  <li
                    key={alias}
                    className="flex items-center gap-2 rounded-sm border border-line bg-paper p-2"
                  >
                    <button
                      type="button"
                      className="min-w-0 flex-1 break-all text-left text-sm"
                      onClick={() => void loadInbox(alias, includeLocked, false)}
                    >
                      {alias}
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Copy ${alias}`}
                      onClick={() => void copyText(alias)}
                    >
                      {copied === alias ? (
                        <span className="text-xs font-medium">OK</span>
                      ) : (
                        <Copy className="size-4" />
                      )}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="panel flex flex-col gap-5 p-5 lg:col-span-3">
          <div className="flex flex-col gap-1">
            <h2 className="font-display text-3xl font-medium tracking-tight">Inbox</h2>
            <p className="text-sm text-muted">
              Public inboxes. Anyone with the address can read them, and mail usually disappears
              after a day.
            </p>
          </div>

          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void loadInbox(address, includeLocked, false);
            }}
          >
            <input
              className="field w-full min-w-0 font-mono text-sm"
              placeholder="name+test@gmail.com"
              aria-label="Address to open"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <Button type="submit" disabled={busyList}>
              {busyList ? "Opening…" : "Open"}
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="quiet"
              disabled={!address.trim() || busyList}
              onClick={() => void loadInbox(address, includeLocked, false)}
            >
              <RefreshCw className="size-4" />
              Refresh
            </Button>
            <Button
              variant={watching ? "pressed" : "quiet"}
              aria-pressed={watching}
              onClick={() => setWatching((value) => !value)}
            >
              {watching ? "Watching" : "Keep checking"}
            </Button>
            <Button
              variant={includeLocked ? "pressed" : "ghost"}
              aria-pressed={includeLocked}
              onClick={() => {
                const next = !includeLocked;
                setIncludeLocked(next);
                if (opened && address.trim()) void loadInbox(address, next, false);
              }}
            >
              <Lock className="size-4" />
              Locked
            </Button>
          </div>

          {error ? (
            <p className="text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}
          {note ? (
            <p className="text-sm text-muted" role="status">
              {note}
            </p>
          ) : null}

          {busyList ? (
            <div className="flex flex-col gap-2" aria-hidden="true">
              <div className="h-14 animate-pulse rounded-sm bg-paper" />
              <div className="h-14 animate-pulse rounded-sm bg-paper" />
              <div className="h-14 animate-pulse rounded-sm bg-paper" />
            </div>
          ) : null}

          {!busyList && opened && messages.length === 0 ? (
            <p className="text-sm text-muted">
              No open messages
              {hidden > 0 ? `, and ${hidden} older ${hidden === 1 ? "one is" : "ones are"} locked` : ""}.
              Send a test to this address, then refresh.
            </p>
          ) : null}

          {!busyList && messages.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {messages.map((item) => {
                const selected = item.id === activeId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void openMessage(item)}
                      className={`flex w-full min-w-0 flex-col gap-1 rounded-sm border p-3 text-left ${
                        selected ? "border-ink bg-paper" : "border-line bg-sheet hover:bg-paper"
                      }`}
                    >
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="truncate text-sm font-medium">
                          {item.locked ? "Locked · " : ""}
                          {item.from}
                        </span>
                        <span className="shrink-0 text-xs text-muted">{item.time}</span>
                      </span>
                      <span className="truncate text-sm text-muted">{item.subject}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {hidden > 0 && !includeLocked && messages.length > 0 ? (
            <p className="text-sm text-muted">
              {hidden} locked {hidden === 1 ? "message is" : "messages are"} hidden.
            </p>
          ) : null}

          {busyMessage ? <p className="text-sm text-muted">Opening message…</p> : null}

          {message && !busyMessage ? (
            <article className="rise flex flex-col gap-4 border-t border-line pt-5">
              <div className="flex flex-col gap-1">
                <h3 className="font-display text-2xl font-medium tracking-tight">
                  {message.subject || "(no subject)"}
                </h3>
                <p className="text-sm text-muted">
                  {message.from || "Unknown sender"}
                  {message.date ? ` · ${displayWhen(message.date)}` : ""}
                </p>
              </div>
              {html && !message.locked ? (
                <div className="h-96 overflow-hidden rounded-sm border border-line bg-sheet">
                  <iframe
                    title="Message"
                    sandbox=""
                    srcDoc={html}
                    className="h-full w-full bg-sheet"
                  />
                </div>
              ) : (
                <p className="text-sm text-muted">
                  {message.locked
                    ? "The provider locked this message. Only recent mail can be opened."
                    : "This message has no body."}
                </p>
              )}
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button variant="quiet" onClick={saveHtml}>
                  <Download className="size-4" />
                  Save HTML
                </Button>
                <Button variant="quiet" onClick={saveJson}>
                  <Download className="size-4" />
                  Save JSON
                </Button>
              </div>
            </article>
          ) : null}
        </section>
      </main>
    </div>
  );
}

function StatusChip({ status }: { status: "checking" | "ready" | "down" }) {
  const label =
    status === "checking" ? "Checking provider" : status === "ready" ? "Provider ready" : "Provider down";
  return (
    <p className="rounded-sm border border-line bg-sheet px-3 py-2 text-xs font-medium text-muted">
      <span
        className={`mr-2 inline-block size-2 rounded-full ${status === "down" ? "bg-danger" : status === "ready" ? "bg-accent" : "bg-line"}`}
        aria-hidden="true"
      />
      {label}
    </p>
  );
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-10 shrink-0" aria-hidden="true">
      <rect x="5" y="7" width="16" height="19" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M13 7h10.5L28 11.5V24a2 2 0 0 1-2 2H13" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M23.5 7v4.5H28" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
