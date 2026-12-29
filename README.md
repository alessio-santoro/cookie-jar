# CookieJar

A privacy-focused audit tool with an accessible React interface and a
same-origin API for fresh, isolated visits to one public page. Live checks run
only when the local browser and network protections are available; deployment
and public service readiness have not been verified. The audit observes cookie
metadata before a consent choice and does not claim purpose, safety, or
compliance.

## Requirements

- Node.js 22 (22.17 or newer within that major version)
- npm
- Linux with `unshare` and either `ip` or BusyBox, plus user/network namespaces
  enabled for the current user.
- A C compiler and static C library only when regenerating the bundled
  namespace helper with `npm run build:namespace-helper`. Vercel uses the
  checked-in Linux binary and does not compile native code during deployment.
- A host security policy that permits Chromium's own sandbox namespaces.

No Java, Maven, TypeScript, Vercel account, or separate browser download is
needed. The packaged Linux Chromium binary and its system libraries are used by
the live scanner. Live checks fail closed with HTTP 503 when the Linux boundary
or Chromium sandbox cannot start; there is no `--no-sandbox` fallback. Other
operating systems are not supported for live scans. If using nvm, run `nvm use`
from the repository root.

## Local development

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. One command serves both the minimal React
page and `/api/audit` on the same origin; no backend URL variable is needed.
Browser code uses the relative path `/api/audit`, so local and later same-origin
requests do not need a configured backend host.

The local adapter in [vite.config.js](vite.config.js) invokes the same Node handler
as the future Vercel Function in [api/audit.js](api/audit.js). Restart the local
server after changing the handler. This adapter does not emulate Vercel limits,
isolation, packaging, or network enforcement.

To confirm same-origin API routing and the local-target safety gate (use the
actual port Vite prints):

```sh
curl -i http://127.0.0.1:5173/api/audit \
  -H 'Content-Type: application/json' \
  --data '{"url":"http://127.0.0.1"}'
```

The expected response is **400**, JSON code `UNSAFE_TARGET`, and a request ID.
The private address is rejected before Chromium starts. To request a real live
check, use a public HTTP(S) URL that you are authorized to submit; this contacts
that site from the local service. A successful response is possible only when
all browser and network gates pass. Other methods return **405** with
`Allow: POST`. Unknown API routes return **404** instead of the React HTML page.

Malformed JSON is rejected before any browser work:

```sh
curl -i http://127.0.0.1:5173/api/audit \
  -H 'Content-Type: application/json' \
  --data '{'
```

### Request errors and retries

Application errors are JSON with a stable `code`, readable `message`, and
`requestId`; responses are not cached.

| Response | Meaning and action |
| --- | --- |
| 400 `INVALID_JSON` / `INVALID_REQUEST` / `UNSAFE_TARGET` | Correct the JSON/address; only public HTTP(S) destinations on their default ports are accepted. |
| 403 `ORIGIN_NOT_ALLOWED` | Submit from the same origin; repeating the disallowed request will not help. |
| 405 `METHOD_NOT_ALLOWED` | Use POST as shown above. |
| 413 `REQUEST_TOO_LARGE` / 415 `UNSUPPORTED_MEDIA_TYPE` | Send a smaller JSON request with `Content-Type: application/json`. |
| 429 `AUDIT_BUSY` | One local browser check is active; wait for `Retry-After` seconds before retrying. No request is queued. |
| 502 `TARGET_UNAVAILABLE` / `TARGET_HTTP_ERROR` | The site could not be reached or returned an HTTP error. |
| 503 `BROWSER_NETWORK_UNAVAILABLE` / `BROWSER_RUNTIME_UNAVAILABLE` | Required network isolation or Chromium sandbox startup failed; no unprotected scan is attempted. |
| 504 `AUDIT_TIMEOUT` | The bounded browser check exceeded its time limit. |
| 500 `INVALID_AUDIT_REPORT` / `AUDIT_FAILED` | The executor failed or returned an invalid report; use the request ID for diagnosis and do not retry automatically. |

### API availability is not browser readiness

The local API validates the request and the public destination before starting
one fresh Chromium context. A successful response from Vite or a working
`/api/audit` route does not prove that the local Chromium sandbox or egress
protections are available. Live scans require Linux user/network namespaces,
loopback as the browser's only network interface, and a forced proxy that
validates every destination and pins each approved public DNS address. The
namespace has no external route; QUIC is disabled. A missing or failed gate
returns 503 instead of falling back to direct networking or an unsandboxed
browser.

One local API process admits one browser check at a time, with no queue. The
server deadline is 35 seconds including browser startup, capture, and cleanup;
Chromium launch is capped at 15 seconds. Navigation waits up to 20 seconds for
the DOM, then tries network idle for 3 seconds and observes cookies after a
2-second settle period. The browser request itself times out after 70 seconds,
leaving room for a server error response and cleanup.

On this host, Chromium's sandbox cannot create its required nested user
namespace (the host security policy blocks it), so the real-browser boundary
test is skipped and live API requests return `503 BROWSER_RUNTIME_UNAVAILABLE`.
The proxy/namespace boundary tests still run. Configure the host to permit
Chromium sandbox namespaces before expecting successful local scans; do not
weaken the launch flags to work around this limitation.

## Validation and build

```sh
npm run lint
npm test
npm run test:components
npm run test:browser
npm run observe:fixture
npm run build
npm run preview
```

Tests start and close their own loopback Vite server on an available port. They
verify React entrypoint/JSX compilation and actual same-origin HTTP routing.
They also launch the packaged Chromium twice against an owned loopback fixture
and verify actual HTTP-only and JavaScript cookies in fresh contexts.
`npm run test:browser` verifies the isolated network/proxy boundary, owned
observation fixture, and packaged-browser spike. The isolated real-browser test
is skipped only when the host refuses Chromium sandbox namespaces; the live API
then remains unavailable. The test-only observation fixture accepts no URL and
is not an exception in the production destination policy.
`npm run test:components` covers the form, API client, outcome summary, and
responsive cookie evidence, including keyboard focus and expiry formatting.
`npm run observe:fixture` runs the separate, owned local Chromium observation
fixture; it is not connected to the audit API and accepts no target URL.
`npm run build` writes the frontend to `dist/`; the Node API is not bundled into
the browser assets. The local preview command serves that build and uses the
same development API adapter. A static host alone cannot execute the API.

## Findings contract (live API is locally gated)

The shared JavaScript contract and classifier are tested against
[the audit fixtures](test/fixtures/audit-contract.js). A live API response is
returned only after the destination policy, isolated network boundary, and
sandboxed browser start succeed. The named owned observation fixture is
test-only; it is not exposed as a live-scan URL exception.

A successful report contains `requestedUrl`, `finalUrl`, `capturedAt`,
`durationMs`, `outcome`, `summary`, `observation`, `warnings`, and `cookies`.
Summary counts cover Essential, Analytics, Marketing, Unclassified, and total.
Cookie evidence includes its name, domain, path, category, provider, matched
signature, expiration, and secure/HTTP-only/same-site metadata. Cookie values
are never part of the report. Unknown provider/signature and session expiration
are represented as `null`. The visitor's query string and fragment are removed
from reported requested/final URLs so token-bearing links are not echoed back.

This example is the `validAuditReport` fixture and is checked by the report
validator; it is not a result from a real live visit:

```json
{
  "requestedUrl": "https://example.com/",
  "finalUrl": "https://example.com/",
  "capturedAt": "2026-10-26T15:00:00Z",
  "durationMs": 5420,
  "outcome": "FAIL",
  "summary": {
    "total": 1,
    "essential": 0,
    "analytics": 1,
    "marketing": 0,
    "unclassified": 0
  },
  "observation": {
    "navigationTimeoutMs": 20000,
    "networkIdleTimeoutMs": 3000,
    "settleTimeMs": 2000
  },
  "warnings": [],
  "cookies": [{
    "name": "_ga",
    "domain": ".example.com",
    "path": "/",
    "category": "ANALYTICS",
    "provider": "Google Analytics",
    "matchedSignature": "_ga",
    "expiresAt": null,
    "secure": true,
    "httpOnly": false,
    "sameSite": "Lax"
  }]
}
```

Classifier version 1 uses exact signatures for `_ga`, `_gid`, and `_fbp`, plus
the anchored `_ga_` prefix. These are associations with Google Analytics or Meta
Pixel, not proof of a cookie's purpose or that data was transmitted. Similar
unmatched names such as `prefix_ga` and `_gaFake` stay Unclassified. The built-in
dictionary has no Essential signatures: a cookie name alone does not establish
that a cookie is necessary, so any future Essential rule needs an explicit,
documented justification.

The internal outcomes map to these user-facing headings:

| Internal outcome | Heading |
| --- | --- |
| FAIL | Configured cookie signatures matched |
| REVIEW | Observed cookies are unclassified |
| PASS | No configured signatures matched |

These headings describe only observed cookie evidence. A future scan is scoped
to the exact submitted page in one fresh visit before consent interaction; it
does not inspect a person's browser, account, history, or earlier consent
choices, and it does not interact with consent controls or crawl the domain.
It does not cover other pages, post-consent behavior, local storage,
fingerprinting, cookieless tracking, actual cookie reads or transmissions, or
cookies created later. A classification does not establish actual cookie
intent, guarantee a website is safe, or certify legal compliance.

FAIL takes precedence when any Analytics or Marketing signature is found.
Without those signatures, REVIEW applies when any cookie is Unclassified;
otherwise the outcome is PASS.

## Report retention and operational logging

The application does not persist reports. The audit handler marks success and
error responses `Cache-Control: no-store`; on executor failures it emits only a
JSON diagnostic containing a request ID and fixed error code. It does not log
request bodies, full target URLs or query strings, cookie values, or raw
browser exceptions.

That handler behavior does not control other logging layers. The default local
setup has no reverse proxy, but Vite, terminal/debug output, or a separately
configured local proxy can retain request metadata according to its settings.
The protected Vercel preview has been exercised, but provider access/function
log retention and redaction settings have not been verified. Review those
controls separately before release.

## Local browser feasibility experiment (task 1.2: fixture verification)

```sh
npm ci
npm run spike:browser
```

The command runs [the server-only spike](server/browser-spike.js) twice in one
process. Each run creates a short-lived HTTP server on an OS-assigned loopback
port with a unique fixture path, launches a fresh Chromium, visits that exact
fixture, and closes the browser and server. The fixture sets an HTTP-only cookie
by response header and another cookie in page JavaScript. A consent button is
left untouched. The command checks cookie values internally against a unique
per-run marker but never includes those values in its output.

There is **no URL input or private-network bypass switch**. Page request routing
allows only the owned fixture and blocks page WebSockets. This is a deliberately
local test exception, **not** the enforced egress boundary used by live scans.
The fixture code is separate from `/api/audit`; no production private-network
allowlist or fixture injection setting is exposed.

JSON output records the runtime and dependency versions, installed package sizes,
browser version, binary preparation/startup timing, cookie metadata, Node RSS,
browser-parent RSS on Linux, and serialized per-run result size. Failures produce
an explicit diagnostic and nonzero exit status; tests do not skip a failed launch.

### Observed local results

Measured on 2026-10-27, Linux x64, Node 22.23.4:

| Measurement | First in process | Repeat in process |
| --- | ---: | ---: |
| Packaged browser | Chromium 153.0.8010.0 | Chromium 153.0.8010.0 |
| Binary preparation | 757 ms | 0 ms |
| Browser launch/connect | 214 ms | 23 ms |
| Capture duration before teardown | 1053 ms | 95 ms |
| Node RSS at capture | 216,883,200 bytes | 217,145,344 bytes |
| Browser-parent RSS at capture | 186,396,672 bytes | 186,093,568 bytes |
| Serialized result, before its size field | 535 bytes | 531 bytes |
| Initial cookies / captured cookies | 0 / 2 | 0 / 2 |

Pinned `@sparticuz/chromium` **153.0.0** occupies **70,091,665 bytes** installed;
`playwright-core` **1.63.0** occupies **13,453,369 bytes** installed. The latter's
bundled browser metadata targets Chromium 153. Package-directory sizes exclude
other dependencies and are **not a Vercel function bundle measurement**.

These are observations, not performance guarantees. First/repeat runs are not
Vercel cold/warm invocations, and binary preparation can reuse OS temporary files
from an earlier process. RSS samples are not browser-tree peak memory or the
deployment's billed memory. The serialized result is not an API report or HTTP
response. Capture duration excludes teardown. The command labels all these limits.

**Isolation finding:** the packaged Chromium arguments used by the trusted
fixture spike include `--no-sandbox`. The production live-scan launcher removes
that flag and also removes sandbox-disabling flags; if the sandbox cannot start,
the API returns 503. The fixture spike does not demonstrate a sandboxed browser
or safe arbitrary-URL scanning. The egress policy and namespace tests pass, but
this host has not passed the real Chromium sandbox gate.

### Protected-preview readiness endpoint

The scanner's Vercel preview exposes `GET /api/readiness` behind Vercel
deployment protection. It reports booleans for Linux support, required
namespace tools, user/network namespace creation, and loopback setup. The API
bundle includes a static helper for those operations, so readiness tests the
runtime rather than relying on utilities installed in the Function image. The
endpoint does not return executable paths, environment values, or raw errors;
it exists only when both `VERCEL=1` and `VERCEL_ENV=preview`, accepts no audit
requests, and returns 503 when any required namespace check is unavailable.
This check does not prove Chromium sandbox support, egress isolation, or
deployment resource limits.

### Vercel deployment verification

Vercel is the selected deployment target, but live-audit readiness remains
unverified until the protected-preview browser, egress, and resource gates pass.

The protected preview is protected by Vercel Authentication; unauthenticated
requests are blocked. On 2026-12-04, the preview for commit `d7d862a`
([deployment](https://vercel.com/alessio-santoros-projects-a08c92da/cookie-jar/H1waVEbUFBC4TcYfyeUc2EUmh64U))
returned `available: true` from authenticated `GET /api/readiness`, with Linux,
the bundled namespace helper, user/network namespace creation, and loopback
setup all reported available. This also verifies that the probe found no
external interface or route in the isolated namespace.

The protected preview UI was then used to audit the configured fixture; it
displayed both expected cookie names (`cookiejar_fixture_http` and
`cookiejar_fixture_js`), with metadata but no cookie values. The reported
requested and final URLs both matched the fixture URL. Its response included
`Cache-Control: no-store`. The request returned `REVIEW` for two unclassified
fixture cookies; this is expected because the fixture is not a classification
test. Submitting `https://example.com/` and `http://127.0.0.1/` each returned
HTTP 400 with `UNSAFE_TARGET`, without echoing either URL.

Adding `#redaction-check` to the fixture URL also produced a successful report
whose `requestedUrl` and `finalUrl` were both the canonical fixture URL.
Adding `?redaction-check` instead returned HTTP 400 `UNSAFE_TARGET` without
echoing the query or submitted URL. Successful-report query redaction remains
verified by the local API test; the preview rejects query-bearing URLs before
they can produce reports under its exact-fixture restriction.

Together, the deployed readiness result and successful fixture audit verify
loopback-only browser networking, no external route, and egress through the
destination-policy proxy. The deployed API rejected the non-fixture and
private-IP targets before browser startup. Proxy integration tests verify
off-origin and non-default-port CONNECT rejection, private DNS rejection,
redirect DNS revalidation, and pinned connections. Those CONNECT and DNS
policy checks run as tests of the same proxy implementation, not as direct
requests against a deployed proxy.

### Protected-preview resource measurements

On 2026-12-29, the protected preview was redeployed with a preview-only
`X-CookieJar-Preview-Metrics` response header. It reports handler/executor
duration, report duration, serialized response-body size, Node RSS and
process-peak RSS, and a per-process invocation sequence. The header is present
only when `VERCEL=1` and `VERCEL_ENV=preview`; responses remain `no-store`, and
the metrics contain no URL or cookie data. Vercel's invocation records provide
the authoritative function start type, cold-start duration, total duration,
and aggregate peak memory.

Vercel build analysis for the protected [measurement deployment](https://vercel.com/alessio-santoros-projects-a08c92da/cookie-jar/5wXxqVpBtAGURMAKv4UwH4FG46dA)
reports `/api/audit` at 74.16 MB uncompressed, including
`@sparticuz/chromium` (66.82 MB), `playwright-core` (6.23 MB), and
`server/namespace-helper` (0.94 MB). The `/api/readiness` Function is 0.97 MB.
The deployed audit Function is configured for 2048 MB memory and a 300-second
maximum duration. The Vercel Hobby plan limits are 2 GB memory and 300 seconds;
the standard uncompressed Function bundle limit is 250 MB. The deployed
Function and bundle fit those limits.

Four successful exact-fixture audits produced these measurements:

| Invocation | Vercel start | Cold start | Function duration | Aggregate peak memory | Report duration | Body size |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Cold 1 | cold | 2460 ms | 9072 ms | 643 MB | 7980 ms | 836 bytes |
| Cold 2 | cold | 965 ms | 5730 ms | 629 MB | 4659 ms | 836 bytes |
| Cold 3 | cold | 798 ms | 5560 ms | 630 MB | 4504 ms | 836 bytes |
| Warm | hot | — | 3876 ms | 630 MB | 2839 ms | 836 bytes |

The preview-only metric header confirms the warm invocation reused a process;
its handler duration includes browser cleanup, while report duration is
captured before cleanup. The largest observed aggregate peak was 643 MB of
2048 MB, leaving 1405 MB. The slowest full invocation was 9.072 seconds,
including cold start and cleanup, within the API's 35-second deadline and the
plan's 300-second maximum. A fixture-policy rejection returned a 150-byte,
`no-store` error in 3 ms without starting Chromium. These measurements leave
substantial headroom for the bounded fixture workload, but do not establish
worst-case behavior for arbitrary websites.

The successful fixture request also confirms that the deployed Function
launched the packaged browser under the isolated network boundary. The
launcher removes sandbox-disabling Chromium flags; local tests confirm the
browser command line has no `--no-sandbox`, and the API's unavailable response
on launch failure is covered by tests. A direct deployed command-line
inspection is still outstanding. Proxy CONNECT/DNS-policy edge cases are
verified by integration tests of the same implementation, not direct requests
against a deployed proxy. The measurement deployment also logged `write EPIPE`
runtime errors after successful audit responses; the requests completed with
HTTP 200, but the log condition remains unexplained and should be investigated
before production promotion. Until all remaining gates pass, the audit API must
remain unavailable for live audits.

**Decision: NO-GO for Vercel live audits pending remaining gate verification.**
Keep live checks unavailable and the preview protected. Do not promote
production or enable public destinations. The measured bundle, cold/warm
invocations, peak memory, response sizes, duration, and configured resource
headroom fit the selected plan for the fixture workload.

Remaining blockers are direct deployed inspection of Chromium's sandbox flags,
deployed proxy-policy verification, and investigation of the runtime `EPIPE`
logs. Keep all deployed tests restricted to the exact fixture URL.

Any deployed testing must remain fixture-only until the deployment's network and
isolation gates pass. These deployment checks are separate from local fixture
verification and do not enable an unrestricted scan endpoint.

## Scope and next steps

- The confirmed audience is privacy-conscious people without technical
  expertise. The approved visual direction is a friendly utility: bright,
  approachable colors, simple cards, and restrained rounding. The UI should
  prioritize clear observed evidence and explanations, without invented trust
  claims or scores.
- One root npm project: React source in [src/](src/), server-only function in
  [api/](api/), and scaffold tests in [test/](test/).
- Plain JavaScript/JSX, ESLint, and Node's built-in test runner.
- The website-address form, plain-language result dashboard, and responsive
  cookie evidence view are implemented in the approved friendly-utility
  direction. The API runs live checks only when the local browser sandbox and
  public-only network boundary are available; this host currently fails the
  Chromium sandbox gate and returns 503.
- Shared report validation and cookie classification have fixture-backed tests.
  Reports are not persisted, and there are no public deployment scans or mock
  findings.
- Tailwind and Vitest/Testing Library component-test tooling are configured;
  client, form, result, and evidence component tests are in place.
- Protected-preview fixture audits and resource measurements have passed, but
  direct deployed Chromium-flag and proxy-policy verification remain
  outstanding. Public scanning must stay disabled until all feasibility and
  release gates pass.

See the current change
[proposal](openspec/changes/pre-consent-cookie-audit/proposal.md),
[design](openspec/changes/pre-consent-cookie-audit/design.md),
[spec](openspec/changes/pre-consent-cookie-audit/specs/cookie-audit/spec.md), and
[tasks](openspec/changes/pre-consent-cookie-audit/tasks.md).
