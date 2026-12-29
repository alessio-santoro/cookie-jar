# Design

## Context

See proposal.md for the motivation and the cookie-audit delta for required behavior. The API currently validates public URLs, creates a Linux user/network namespace boundary with a destination-checking proxy, then starts packaged Chromium with sandbox-disabling flags removed. Local tests confirm the network boundary but skip the real-browser check because this host blocks Chromium's nested sandbox namespace. Vercel has been selected, but no deployment has been configured or verified.

## Goals / Non-Goals

**Goals:**
- Establish whether a Vercel Node.js Function can run the existing isolation and browser requirements without relaxing them.
- Keep any feasibility deployment protected and restrict every browser-originated network request to a single controlled fixture URL.
- Produce evidence for a later release decision without enabling public live checks in this change.

**Non-Goals:**
- Add an unsandboxed Chromium fallback, bypass the proxy, or permit direct browser egress.
- Scan arbitrary public destinations or promote a production deployment in this change.
- Introduce a separate scanner service or change hosting platforms in this change.
- Claim Vercel readiness based only on local tests or build success.

## Decisions

1. **Use a protected Vercel preview as the first runtime proof.** Local tests cannot establish the Function's kernel, executable availability, package layout, or limits. A protected preview exercises the actual deployed runtime; a local-only workaround would not resolve the selected deployment target.
2. **Constrain feasibility traffic to one exact fixture URL.** Create an owner-controlled, static-only, self-contained Vercel fixture with deterministic dummy cookies and no scanner API or secrets. The fixture page must not redirect or load external assets. The protected preview must reject any submitted URL other than the configured canonical fixture URL before browser startup, and browser request routing must block every network request whose full URL differs from that fixture URL. The egress proxy must permit connections only to the fixture host and default port, while retaining public-address validation and pinning; this host-level check complements, but does not replace, full-URL browser enforcement. Require Vercel preview protection and existing same-origin/API checks. Cookie values must not appear in reports or diagnostics.
3. **Keep the existing security boundary unchanged.** The preview must prove namespace creation, loopback-only browser networking, forced proxy use, public-address validation and pinning, and Chromium's native sandbox with no `--no-sandbox` or equivalent disabling flags. A failed gate leaves checks unavailable; it does not trigger a fallback.
4. **Treat deployed resource limits as release gates.** Measure the actual function bundle and dependency inclusion, cold and warm startup, memory, response size, and execution duration against the selected Vercel plan. The current bounded API operation must fit with room for cleanup and an error response.
5. **Treat the preview as a go/no-go only.** Record whether all runtime, isolation, packaging, and resource gates passed. Keep production and public destinations unchanged in this change; a passing result informs a separate release change, while a failed gate leaves checks unavailable. A different architecture requires a separate decision.

## Risks / Trade-offs

- [Vercel may prohibit nested namespaces or omit required system utilities] -> Test the actual Function before tuning packaging; preserve the unavailable response if the kernel or tools do not support the boundary.
- [A protected preview could still contact non-fixture URLs through redirects, subresources, or browser protocols] -> Enforce the full fixture URL in browser request routing, constrain proxy connections to its host and port, and test that all other requests are blocked.
- [The browser binary or execution time may exceed plan limits] -> Measure the deployed artifact and representative cold/warm fixture runs; do not infer limits from package-directory sizes or local timings.
- [A passing fixture visit may not prove every destination-policy edge case] -> Retain the existing unit and boundary tests, and require deployed checks for redirects, subresources, DNS pinning, and forbidden private destinations before production promotion.

## Migration Plan

1. Create the separate public fixture and configure the scanner to reject all other submitted URLs and browser requests before deploying its protected preview.
2. Deploy the API and packaged browser, then run the isolation, sandbox, fixture, and resource-limit checks.
3. Record a preview go/no-go. Do not promote production or enable public destinations in this change. If any check fails, keep scans unavailable and remove or disable the preview API; do not weaken the boundary. If all checks pass, use a separate release change to decide whether to promote.

## Open Questions

None. The selected scope is Vercel-only; inability to meet the gates is a deployment blocker, not permission to change the security model.
