# Tasks

## 1. Add an explicit production enable gate

- [x] 1.1 Add a production-only, default-off public-audit setting checked before browser startup; verify missing, false, malformed, and non-production values fail closed with the documented structured response, and an enabled production request reaches the existing secure executor.
- [x] 1.2 Add focused API and browser-executor tests proving preview audits still accept only the canonical fixture, local development behavior is unchanged, and disabled production requests never invoke the executor; run the targeted Node tests and document the production setting.

## 2. Configure native per-client rate limiting

- [x] 2.1 Verify the selected Vercel plan supports per-client rate limiting for `/api/audit`; stage a production-only IP-based rule at a conservative threshold and document its window, regional behavior, and retryable response. Do not publish the rule until the production kill switch is deployed off.

## 3. Close deployed isolation and runtime gates

- [x] 3.1 Add or run a protected-preview verification that reports sanitized evidence of Chromium's effective sandbox state and absence of sandbox-disabling flags; verify the deployed packaged browser passes without exposing raw process arguments or environment data.
- [x] 3.2 Exercise the deployed boundary using only fixed, non-user-controlled cases for fixture success, redirects, off-fixture requests, WebSockets, private DNS answers, CONNECT, and non-default ports; verify prohibited connections are blocked before leaving the isolated boundary, existing proxy tests pass, and previews still reject non-fixture audit targets.
- [x] 3.3 Disposition the historical `write EPIPE`: provider logs expired before the event could be correlated, so its exact source remains unknown. A controlled Unix-socket stream probe reproduced EPIPE on peer close in 10/10 attempts; 10 current HTTP-proxy mid-response disconnect tests produced no proxy socket errors and destroyed every upstream response; a protected-Preview fixture audit returned HTTP 200 with no runtime logs. Record this as accepted uncertainty, not proof the original event was harmless. Any new unexplained runtime error, incomplete response, or skipped cleanup remains a no-go.

## 4. Verify production operations and document readiness

- [x] 4.1 Measure cold/warm production-package duration, aggregate memory, response size, and cleanup; verify per-instance headroom against Vercel limits and the existing browser deadline, characterize aggregate usage under concurrent instances, and record the absence of a hard global concurrency cap.
- [x] 4.2 Review Vercel log retention/redaction; verify diagnostics contain no cookie values, full submitted URLs, or query strings; document Hobby's one-hour retention, manual log-review steps, visibility limits, and kill-switch rollback. Automated alerts and drains are explicitly deferred and are not launch prerequisites.

## 5. Make and execute the production decision

- [x] 5.1 Deploy production with public audits disabled; verify the API returns the structured unavailable response without starting Chromium, and turning the setting off is an effective rollback.
- [x] 5.2 Publish the staged Vercel WAF rule only after task 5.1 passes; verify over-limit requests receive a retryable 429 before Chromium starts, client IP cannot be overridden by forwarding headers, and document that the limit is per-region rather than a global concurrency cap.
- [x] 5.3 Record a go/no-go against every required evidence gate; only on go enable public audits and smoke-test operator-controlled public pages, verifying observed metadata and retained protections. On no-go, leave the setting off and document the remaining blocker.
