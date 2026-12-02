# Paperlane

Paperlane is a lightweight disposable email inbox for sign-up and mail-flow testing. Generate Gmail-style aliases, check their public inboxes, open messages, and save addresses or messages to your device.

**Live app:** [fakegmail.vercel.app](https://fakegmail.vercel.app/)

## Features

- Generate 1–100 dotted and/or plus-style email aliases at a time.
- Open an inbox for a generated address or any supported address.
- Refresh an inbox manually or check it automatically every 12 seconds.
- View message content and save the address list, message HTML, or message JSON.
- Keep generated addresses in the current browser, with no account required.
- Use the REST API to generate aliases and read inboxes from other apps.

## Public API

The API is hosted at `https://fakegmail.vercel.app`. The endpoint index is available at [`/api/`](https://fakegmail.vercel.app/api/).

This deployment shares the following key for free public use:

```text
U2JopvdoAzfXmz5kB4WjIxJ4_YqDa85WAG-oQb9xfr4
```

Anyone can use this shared key and call the API. For your own deployment, set a different `FAKEGMAIL_API_KEY` in your Vercel project settings. If the shared key needs to be replaced, update the Vercel environment variable and this README together.

Send the key in either the `Authorization` header as a Bearer token or in the `X-API-Key` header. For example, in a shell:

```sh
export FAKEGMAIL_API_KEY="U2JopvdoAzfXmz5kB4WjIxJ4_YqDa85WAG-oQb9xfr4"

curl -X POST "https://fakegmail.vercel.app/api/v1/aliases" \
  -H "Authorization: Bearer $FAKEGMAIL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"count":2,"dotted":true,"plus":true}'
```

### Endpoints

All `/api/v1/` endpoints require the shared key.

| Method | Path | Request | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/status` | — | Check whether the Emailnator provider is available. |
| `POST` | `/api/v1/aliases` | `{"count":1,"dotted":true,"plus":true}` | Generate 1–100 aliases. At least one style must be enabled. |
| `POST` | `/api/v1/inbox` | `{"email":"name+tag@gmail.com","includeBlocked":false}` | List messages for an address. `includeBlocked` defaults to `false`. |
| `GET` | `/api/v1/messages?id=<message-id>` | — | Get the full message returned by the provider. |

Example inbox request:

```sh
curl -X POST "https://fakegmail.vercel.app/api/v1/inbox" \
  -H "X-API-Key: $FAKEGMAIL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"email":"name+tag@gmail.com"}'
```

Successful responses use this shape:

```json
{"ok":true,"data":{"aliases":["example@gmail.com"],"requested":1}}
```

Errors return an appropriate HTTP status and a response like:

```json
{"ok":false,"error":{"code":"invalid_request","message":"..."}}
```

The browser app does not need the REST API key; the key is only required for direct REST API requests.

## Privacy

These are public temporary inboxes. Anyone who knows an address can read its messages, and the provider may remove messages after a short time. Do not use Paperlane for personal accounts, passwords, financial details, or other sensitive mail.

## Run locally

Requirements: Node.js and npm.

```sh
npm install
npm run dev
```

The development server is available at `http://localhost:8080`. The web app works without `FAKEGMAIL_API_KEY`; set that variable if you also want to call the protected REST endpoints locally.

To create a production build:

```sh
npm run build
```

## Deploy to Vercel

1. Import this repository into Vercel and keep the project root as the Root Directory.
2. Use the TanStack Start framework preset. The included `vercel.json` provides the install command.
3. Add `FAKEGMAIL_API_KEY` under **Project Settings → Environment Variables**. For this public service, use the shared key above; for a private deployment, create your own key with at least 32 characters.
4. Deploy the project. The Vercel URL serves the web app and the API.

The API key only protects the REST routes; the browser app remains publicly accessible. The app uses Emailnator for disposable mail, so app and API availability depend on that provider.

## Built with

- React and TypeScript
- TanStack Start and Vite
- Tailwind CSS
- Emailnator as the disposable inbox provider
