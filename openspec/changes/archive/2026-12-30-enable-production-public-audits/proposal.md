# Proposal

## Why

CookieJar can audit the protected Vercel fixture, but arbitrary public-page audits are not approved for production until the release gates pass. Historical `write EPIPE` logs could not be recovered after provider retention expired, so their exact source cannot be established. The release process will disposition this residual uncertainty using controlled peer-close and proxy-cleanup evidence without claiming the historical event was harmless, while retaining the existing fail-closed browser and network protections.

## What Changes

- Verify deployed Chromium sandboxing and proxy enforcement against the protected fixture; investigate `EPIPE` logs and document an evidence-based disposition when historical records are no longer retained.
- Keep production public audits disabled by default until the release gates pass; enable them only through an explicit production setting after a recorded go decision.
- Preserve the exact-fixture restriction in protected previews; allow arbitrary valid public HTTP(S) targets only in explicitly enabled production.
- Configure conservative Vercel-native per-client rate limiting and verify it before launch; retain the existing per-instance browser admission limit without claiming a service-wide concurrency cap.
- Validate production resource limits; review log retention and diagnostic redaction; document available manual log checks, visibility limits, and the rollback procedure. Automated alerts and drains are deferred, not launch prerequisites.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `cookie-audit`: Define explicit production enablement gates, public-target behavior after enablement, rate/concurrency protection, and fail-closed behavior while disabled or when required protections are unavailable.

## Impact

The change affects `/api/audit`, browser launch and proxy enforcement in `server/`, Vercel production configuration and rate limiting, deployment verification, and release documentation. It does not add accounts, a shared coordination service, persist reports, relax destination protections, or enable public targets in previews.
