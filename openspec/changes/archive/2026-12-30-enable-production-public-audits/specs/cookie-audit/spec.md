# Spec Delta

## ADDED Requirements

### Requirement: Keep production public audits disabled until explicitly released
The system SHALL reject production audit requests unless an operator explicitly enables public audits after the required release evidence has been accepted.

#### Scenario: Production public audits are disabled
- **WHEN** a request reaches the production audit API while public audits are disabled
- **THEN** the API returns a structured unavailable response without starting a browser or contacting the submitted destination

#### Scenario: Production public audits are enabled
- **WHEN** an operator enables public audits after the release gates pass and a user submits a valid public HTTP(S) URL
- **THEN** the system performs the bounded audit through the existing destination validation, isolated network boundary, and sandboxed browser

### Requirement: Limit unauthenticated public audit request rates
The system SHALL enforce configured per-client request-rate limits before starting browser work and return a retryable rate-limit response when a limit is exceeded.

#### Scenario: A client exceeds its configured rate
- **WHEN** a client submits an audit request above its configured rate limit
- **THEN** the request receives a retryable HTTP 429 response and no browser is started

### Requirement: Require production release evidence before enabling public audits
The production release SHALL remain disabled until deployed evidence confirms browser sandboxing, proxy enforcement, resource headroom, diagnostic privacy and retention review, rollback readiness, and effective public-client rate limiting. Proactive alerts and log drains are not launch prerequisites when their absence and the available manual review procedure are documented.

#### Scenario: A production gate is missing or unresolved
- **WHEN** any required safety or functional production gate is unverified or fails, a current runtime error has unexplained impact, or an expired historical runtime event has not received an explicit risk disposition
- **THEN** the release is recorded as no-go and public audits remain disabled

#### Scenario: Automated monitoring is unavailable on the launch plan
- **WHEN** the launch plan has short log retention and no proactive alert or drain, but the visibility limit and manual log-review and rollback procedure are documented
- **THEN** the absence of automated monitoring alone does not block release, while all browser-isolation, rate-limit, resource, and kill-switch gates remain required

#### Scenario: Historical runtime logs are no longer retained
- **WHEN** provider retention prevents attribution of a historical runtime event, but the limitation is documented, the relevant peer-close behavior and cleanup pass controlled tests, and a protected-Preview fixture audit completes without unexplained runtime errors
- **THEN** the historical event may be recorded as an accepted residual uncertainty rather than a release blocker, without claiming its exact source or proving that specific event harmless

#### Scenario: All production gates pass
- **WHEN** deployed verification passes for sandbox and egress protections, resource limits, per-client rate limiting, and rollback readiness; diagnostic privacy and retention limits are reviewed and documented; current runtime errors are resolved or explained; and any unavailable historical event has an accepted documented risk disposition
- **THEN** the release decision may enable public audits while retaining preview fixture restrictions and all destination protections
