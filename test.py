"""Live smoke checks for the deployed Paperlane REST API.

Run with ``python test.py``. The API key is read from FAKEGMAIL_API_KEY, or
requested with hidden input when running in an interactive terminal. The key,
generated aliases, and message contents are never printed.

Set FAKEGMAIL_TEST_MESSAGE_ID or pass --message-id to verify fetching a real
message. Without a message in the tested inbox, the script checks the endpoint's
missing-id validation and reports the full message fetch as skipped.
"""

from __future__ import annotations

import argparse
import getpass
import json
import os
import sys
from dataclasses import dataclass
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


DEFAULT_BASE_URL = "https://fakegmail.vercel.app"
REQUEST_TIMEOUT_SECONDS = 70


@dataclass
class ApiResult:
    status: int
    body: Any
    transport_error: str | None = None


class ApiClient:
    def __init__(self, base_url: str, api_key: str = "") -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key

    def request(self, method: str, path: str, body: dict[str, Any] | None = None) -> ApiResult:
        headers = {"Accept": "application/json"}
        data = None
        if body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(body).encode("utf-8")
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"

        request = Request(
            f"{self.base_url}{path}",
            data=data,
            headers=headers,
            method=method,
        )
        try:
            with urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                status = response.status
                raw_body = response.read()
        except HTTPError as error:
            status = error.code
            raw_body = error.read()
        except URLError as error:
            return ApiResult(0, None, f"network error: {error.reason}")
        except TimeoutError:
            return ApiResult(0, None, "request timed out")

        if not raw_body:
            return ApiResult(status, None)
        try:
            return ApiResult(status, json.loads(raw_body.decode("utf-8")))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return ApiResult(status, None, "server returned a non-JSON response")


class Results:
    def __init__(self) -> None:
        self.passed = 0
        self.failed = 0
        self.skipped = 0

    def pass_(self, name: str, detail: str = "") -> None:
        self.passed += 1
        print(f"[PASS] {name}" + (f" — {detail}" if detail else ""), flush=True)

    def fail(self, name: str, result: ApiResult, expected: str) -> None:
        self.failed += 1
        detail = result.transport_error or f"HTTP {result.status}; expected {expected}"
        if isinstance(result.body, dict):
            error = result.body.get("error")
            if isinstance(error, dict) and isinstance(error.get("code"), str):
                detail += f"; error code: {error['code']}"
        print(f"[FAIL] {name} — {detail}", flush=True)

    def skip(self, name: str, detail: str) -> None:
        self.skipped += 1
        print(f"[SKIP] {name} — {detail}", flush=True)

    def summary(self) -> int:
        print(
            f"\nSummary: {self.passed} passed, {self.failed} failed, "
            f"{self.skipped} skipped.",
            flush=True,
        )
        return 1 if self.failed else 0


def ok_envelope(result: ApiResult) -> bool:
    return (
        result.status == 200
        and isinstance(result.body, dict)
        and result.body.get("ok") is True
    )


def get_api_key() -> str:
    key = os.environ.get("FAKEGMAIL_API_KEY", "").strip()
    if key or not sys.stdin.isatty():
        return key
    try:
        return getpass.getpass("API key (input hidden): ").strip()
    except (EOFError, KeyboardInterrupt):
        print()
        return ""


def check_public_index(client: ApiClient, results: Results) -> None:
    result = client.request("GET", "/api/")
    endpoints = result.body.get("endpoints") if isinstance(result.body, dict) else None
    required = {
        ("GET", "/api/v1/status"),
        ("POST", "/api/v1/aliases"),
        ("POST", "/api/v1/inbox"),
        ("GET", "/api/v1/messages?id=<message-id>"),
    }
    discovered = {
        (entry.get("method"), entry.get("path"))
        for entry in endpoints
        if isinstance(entry, dict)
    } if isinstance(endpoints, list) else set()
    if (
        result.status == 200
        and isinstance(result.body, dict)
        and result.body.get("name") == "FakeGmail API"
        and required.issubset(discovered)
    ):
        results.pass_("GET /api/", "API index lists all v1 endpoints")
    else:
        results.fail("GET /api/", result, "200 with the v1 endpoint list")


def check_key_required_routes(client: ApiClient, results: Results) -> None:
    unauthorized_statuses = {401, 503}
    checks = [
        ("GET", "/api/v1/status", None),
        ("POST", "/api/v1/aliases", {"count": 1, "dotted": True, "plus": True}),
        ("POST", "/api/v1/inbox", {"email": "probe@gmail.com"}),
        ("GET", "/api/v1/messages?id=auth-check", None),
    ]
    for method, path, body in checks:
        result = client.request(method, path, body)
        if (
            result.status in unauthorized_statuses
            and isinstance(result.body, dict)
            and result.body.get("ok") is False
        ):
            results.pass_(f"{method} {path.split('?')[0]}", f"rejected without a key (HTTP {result.status})")
        else:
            results.fail(f"{method} {path.split('?')[0]}", result, "401 or 503 JSON error without a key")


def run_authenticated_checks(
    client: ApiClient,
    results: Results,
    email_override: str,
    message_id_override: str,
) -> None:
    status = client.request("GET", "/api/v1/status")
    if ok_envelope(status) and isinstance(status.body.get("data"), dict):
        results.pass_("GET /api/v1/status", "provider reports available")
    else:
        results.fail("GET /api/v1/status", status, "200 success JSON")

    alias_result = client.request(
        "POST",
        "/api/v1/aliases",
        {"count": 1, "dotted": True, "plus": True},
    )
    generated_email = ""
    if ok_envelope(alias_result):
        data = alias_result.body.get("data")
        aliases = data.get("aliases") if isinstance(data, dict) else None
        if isinstance(aliases, list) and aliases and isinstance(aliases[0], str):
            generated_email = aliases[0]
            results.pass_("POST /api/v1/aliases", f"generated {len(aliases)} alias(es)")
        else:
            results.fail("POST /api/v1/aliases", alias_result, "200 with a non-empty aliases list")
    else:
        results.fail("POST /api/v1/aliases", alias_result, "200 success JSON")

    email = email_override or generated_email
    inbox_messages: list[dict[str, Any]] = []
    if not email:
        results.skip("POST /api/v1/inbox", "alias generation failed and no --email was supplied")
    else:
        inbox_result = client.request(
            "POST",
            "/api/v1/inbox",
            {"email": email, "includeBlocked": False},
        )
        if ok_envelope(inbox_result):
            data = inbox_result.body.get("data")
            messages = data.get("messages") if isinstance(data, dict) else None
            if isinstance(messages, list):
                inbox_messages = [item for item in messages if isinstance(item, dict)]
                results.pass_("POST /api/v1/inbox", f"returned {len(inbox_messages)} message(s)")
            else:
                results.fail("POST /api/v1/inbox", inbox_result, "200 with a messages list")
        else:
            results.fail("POST /api/v1/inbox", inbox_result, "200 success JSON")

    message_id = message_id_override
    if not message_id:
        for item in inbox_messages:
            candidate = item.get("id") or item.get("messageID")
            if isinstance(candidate, str) and candidate.strip():
                message_id = candidate.strip()
                break

    if message_id:
        path = "/api/v1/messages?" + urlencode({"id": message_id})
        message_result = client.request("GET", path)
        if ok_envelope(message_result) and isinstance(message_result.body.get("data"), dict):
            results.pass_("GET /api/v1/messages", "full message returned")
        else:
            results.fail("GET /api/v1/messages", message_result, "200 with a message object")
    else:
        missing_id = client.request("GET", "/api/v1/messages")
        if (
            missing_id.status == 400
            and isinstance(missing_id.body, dict)
            and missing_id.body.get("ok") is False
        ):
            results.pass_("GET /api/v1/messages", "missing-id validation returned HTTP 400")
            results.skip(
                "full message retrieval",
                "the generated inbox has no messages; pass --message-id after sending a test email",
            )
        else:
            results.fail("GET /api/v1/messages", missing_id, "400 JSON error when id is missing")


def main() -> int:
    parser = argparse.ArgumentParser(description="Smoke-test the deployed FakeGmail REST API.")
    parser.add_argument(
        "--base-url",
        default=os.environ.get("FAKEGMAIL_API_BASE_URL", DEFAULT_BASE_URL),
        help=f"API origin (default: {DEFAULT_BASE_URL})",
    )
    parser.add_argument("--email", default="", help="Use an existing alias for the inbox check")
    parser.add_argument(
        "--message-id",
        default=os.environ.get("FAKEGMAIL_TEST_MESSAGE_ID", ""),
        help="Fetch this message id instead of choosing one from the inbox",
    )
    args = parser.parse_args()

    api_key = get_api_key()
    print(f"Testing {args.base_url.rstrip('/')}", flush=True)
    print(
        "API key: available" if api_key else "API key: not provided; checking protected-route rejection",
        flush=True,
    )

    results = Results()
    public_client = ApiClient(args.base_url)
    check_public_index(public_client, results)

    if not api_key:
        check_key_required_routes(public_client, results)
        results.skip("authenticated provider operations", "set FAKEGMAIL_API_KEY or enter it at the hidden prompt")
        return results.summary()

    authenticated_client = ApiClient(args.base_url, api_key)
    run_authenticated_checks(
        authenticated_client,
        results,
        email_override=args.email.strip(),
        message_id_override=args.message_id.strip(),
    )
    return results.summary()


if __name__ == "__main__":
    raise SystemExit(main())
