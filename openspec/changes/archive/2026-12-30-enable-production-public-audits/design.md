# Design

## Context

See proposal.md for the motivation and specs/cookie-audit/spec.md for the behavior contract. Today, preview requests are restricted to the canonical fixture, while non-preview execution has no explicit production enable switch. Browser admission is process-local, so it does not provide a service-wide limit across Vercel instances. The protected preview has demonstrated successful fixture audits and resource headroom, but its deployed sandbox flags and proxy edge behavior still need direct evidence. Historical `write EPIPE` records expired before they could be correlated to a request or source; the exact historical cause remains unknown.

## Goals / Non-Goals

**Goals:**
- Make production public-audit availability an explicit, default-off release setting.
- Enforce per-client request rate through verified Vercel-native controls.
- Close the outstanding sandbox, proxy, resource, and rate-limit gates before public enablement; review diagnostic privacy and document short retention and manual response limits. Explicitly disposition runtime events whose historical records are no longer available.
- Preserve existing destination validation, DNS pinning, isolated networking, browser sandbox, response privacy, and preview fixture restrictions.

**Non-Goals:**
- Add accounts, API keys, a database, a shared coordination service, or persistent audit history.
- Enable arbitrary targets in previews or weaken any destination or browser protection.
- Provide a hard service-wide concurrency cap; Vercel may run multiple independent function instances concurrently.
- Commit to a numeric rate limit before verifying the plan's native control capabilities and selecting a threshold.

## Decisions

1. **Use an explicit production kill switch, defaulting off.** Require a production-only setting such as `COOKIEJAR_PUBLIC_AUDITS_ENABLED=true` before the production API invokes the browser executor. Missing, false, malformed, or non-production configuration fails closed with the existing structured unavailable response and no browser startup. Local development behavior remains unchanged. Preview continues to require the exact configured fixture URL regardless of the production setting. This is safer than treating deployment to production as implicit approval.

2. **Use a Vercel Firewall per-client rule and accept the absence of a global cap.** Configure a production-only fixed-window limit for `POST /api/audit`, keyed by Vercel's client IP, with a retryable 429 denial. Do not trust caller-supplied forwarding headers. Retain process-local browser admission as a per-instance safety cap, but explicitly accept that multiple instances can process audits simultaneously; do not describe this as a service-wide concurrency limit. Vercel counters are regional, so a client may exceed the nominal threshold across regions. Do not add an external coordination store under this change.

3. **Make deployed evidence a promotion prerequisite.** In the protected preview, verify Chromium's effective sandbox state and confirm no sandbox-disabling flags are present, using sanitized test evidence rather than exposing raw process or environment details. Exercise the packaged proxy and browser boundary with fixed, non-user-controlled cases for allowed fixture traffic, redirects, off-fixture requests, WebSockets, private DNS answers, CONNECT, and non-default ports. Denied cases must be rejected before any prohibited connection leaves the isolated boundary. Keep every preview audit target fixed to the fixture; do not add a caller-controlled diagnostic target.

4. **Investigate runtime errors and remeasure before release.** Trace `write EPIPE` using request IDs and provider invocation records when they are retained. If historical records have expired, do not claim the original event was identified or harmless. Instead, document that limit, verify the expected peer-close EPIPE mechanism and current proxy cleanup under controlled tests, and verify a protected-Preview fixture audit completes without unexplained runtime errors. Treat that explicit residual-risk disposition as sufficient for this historical event only; any new unexplained runtime error, incomplete response, or cleanup failure remains a no-go. Measure cold/warm duration, aggregate memory, response size, and cleanup with the production package and selected limits. Review provider log retention/redaction; diagnostics must not include cookie values, full submitted URLs, or query strings. Document Hobby's one-hour retention, manual log-review steps, and kill-switch rollback. Accept the lack of proactive alerts and drains for initial launch; do not imply prompt incident detection or retained historical evidence.

5. **Promote in two steps and retain a kill path.** Deploy production with the switch off, verify it returns unavailable without starting Chromium, then publish and verify the staged Vercel Firewall rate-limit rule. Record a go decision only after every gate passes, then enable the switch and audit operator-controlled public fixture pages as smoke tests. If a gate regresses or production behavior is unsafe, turn the switch off first and verify requests fail closed; preserve the protected fixture preview for diagnosis.

## Risks / Trade-offs

- [Per-client rate limiting does not cap aggregate audits from different clients, and counters may be regional] -> Keep the concurrency guarantee explicitly per instance, select a conservative IP threshold, inspect available runtime and usage logs during launch checks, and disable audits if observed scale exceeds safe budgets.
- [Vercel WAF counters are regional and do not cap aggregate requests across regions or clients] -> Document the per-region limit, retain bounded per-request work, inspect available runtime and usage logs during launch checks, and disable audits if observed scale exceeds safe budgets.
- [The selected plan or project configuration may not support the required retryable Vercel-native rate-limit response] -> Verify its behavior before enabling production; do not substitute caller-controlled identity or a local-only rate counter.
- [Sandbox or proxy probes could create an unintended egress path] -> Keep probes preview-only, fixed-input, protected, and fail-closed; never accept caller-supplied targets or connect to denied destinations.
- [A successful fixture visit may not represent arbitrary sites' resource use] -> Keep bounded navigation and execution limits, select concurrency from observed headroom, inspect available runtime and usage logs during the controlled launch, and use the immediate disable switch if unsafe behavior is observed.
- [Hobby retains logs for only one hour and has no configured proactive alert or drain, so failures may be noticed late and historical evidence may expire] -> Document the visibility limit, manually inspect available logs during launch checks, and use the kill switch when unsafe behavior is observed.
- [Enabling the production switch may expose the API to abusive request volume] -> Require Vercel-native rate limiting and per-instance browser admission controls to be active and verified before setting the switch.
- [Expired `EPIPE` records leave the historical source uncertain, and a future EPIPE could indicate an incomplete response or cleanup] -> Record the historical uncertainty without claiming harmlessness; verify peer-close handling and cleanup in controlled tests, and treat any new unexplained event, lost response, or cleanup failure as a no-go.

## Migration Plan

1. Keep the production enable switch absent or false and all previews protected and fixture-only.
2. Verify Vercel-native per-client rate limiting is available on the selected plan; stage a conservative rule and record its key, window, response, and regional behavior.
3. Complete protected-preview sandbox and proxy tests; investigate runtime events and, when historical logs have expired, document the residual uncertainty and controlled evidence-based disposition. Measure the production package against memory, duration, response, and cleanup budgets. Review diagnostic privacy and retention; document Hobby's one-hour log window, manual review/rollback steps, and the accepted absence of proactive alerts and drains.
4. Deploy production with the switch off. Verify the off-state response, no browser startup, and rollback procedure; then publish and verify the staged rate-limit rule.
5. Record a go/no-go. Only on go, enable public audits and smoke-test with operator-controlled public pages. On any regression, turn the switch off and verify fail-closed behavior.

## Open Questions

None. Numeric limit values are deployment configuration selected and documented from the verified Vercel plan and measured production resource budget; the required provider-native enforcement and no-go fallback are fixed by this design.
