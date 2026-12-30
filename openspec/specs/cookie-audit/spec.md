# cookie-audit Specification

## Purpose

Lets users inspect cookie metadata observed during one isolated, pre-consent visit to a page they submit, with clear distinctions between observed facts and heuristic interpretation.

## Requirements

### Requirement: Audit one submitted page in a fresh pre-consent visit
The system SHALL inspect only the submitted public page URL in a fresh browser context, without using the user's browser state or interacting with consent controls.

#### Scenario: Submit a public page
- **WHEN** a user submits a valid public HTTP or HTTPS page URL
- **THEN** the system visits that page in a fresh context and observes cookies during a bounded visit before any consent choice

#### Scenario: Reject an unsafe destination
- **WHEN** a submitted URL is invalid or resolves to a non-public destination
- **THEN** the system rejects the request before browsing that destination

### Requirement: Report observed cookie metadata without values
The system SHALL report cookie names, scope and settings observed in the audit context, but SHALL NOT include cookie values.

#### Scenario: Display observed cookie evidence
- **WHEN** cookies are present in the browser context at capture time
- **THEN** the report shows each cookie's name, domain, path, expiration, Secure, HTTP-only, and SameSite attributes without its value

#### Scenario: No cookies are observed
- **WHEN** no cookies are present at capture time
- **THEN** the report says none were observed during this visit and does not imply the page has no other tracking

### Requirement: Distinguish cookie evidence from heuristic interpretation
The system SHALL identify category and provider matches as heuristic associations, leave unmatched cookies unclassified, and SHALL NOT claim to have established cookie purpose or actual reads or transmission.

#### Scenario: A cookie matches a known signature
- **WHEN** a cookie name matches a configured signature
- **THEN** the report identifies the associated category or provider and explains that the match is not proof of purpose or data transmission

#### Scenario: A cookie has no known signature
- **WHEN** a cookie name matches no configured signature
- **THEN** the report marks it unclassified rather than inferring that it is essential, safe, or non-tracking

### Requirement: Explain the scope and limits of an audit
The system SHALL explain that each report covers one fresh, pre-consent visit to the submitted page and does not certify site safety or legal compliance.

#### Scenario: User reviews an audit result
- **WHEN** an audit report is displayed
- **THEN** the report makes clear that other pages, later behavior, post-consent activity, local storage, fingerprinting, and cookieless tracking are not covered

### Requirement: Keep the audit read-only and reports ephemeral
The system SHALL NOT modify the user's browser or persist audit reports, and SHALL prevent cached audit responses from being reused as later findings.

#### Scenario: Audit completes
- **WHEN** an audit report is returned
- **THEN** it is returned as a non-cached response and is not retained as user history

### Requirement: Gate live checks on browser and network protections
The system SHALL perform a live audit only when Chromium's own sandbox and an isolated, public-only network boundary are available, and SHALL NOT disable either protection as a fallback.

#### Scenario: Required protections are available
- **WHEN** a valid public page is submitted and the browser sandbox and isolated network boundary start successfully
- **THEN** the system may perform the bounded audit within that protected environment

#### Scenario: A required protection cannot start
- **WHEN** a valid public page is submitted but either required protection is unavailable
- **THEN** the system returns a structured unavailable error without browsing the target or falling back to direct networking or an unsandboxed browser

### Requirement: Restrict Vercel readiness previews to the exact fixture URL
The system SHALL, in a protected Vercel readiness preview, accept only the configured canonical fixture URL for an audit and SHALL block every browser-originated network request whose full URL differs from that fixture URL. This preview restriction SHALL NOT change production destination policy or enable public scans.

#### Scenario: Audit the configured fixture
- **WHEN** the configured fixture URL is submitted in the protected readiness preview
- **THEN** the system performs the bounded audit only if browser request routing permits no other URL and the egress proxy permits connections only to the fixture host and default port after public-address validation

#### Scenario: Submit another URL or follow an off-fixture request
- **WHEN** another URL is submitted, or the fixture attempts a redirect, subresource, WebSocket, or other request to a different URL
- **THEN** the submitted URL is rejected before browser startup or the off-fixture request is blocked before it leaves the protected network

#### Scenario: Preview gates pass
- **WHEN** all protected-preview runtime, isolation, packaging, and resource checks pass
- **THEN** the system records a readiness result without promoting production or enabling public destinations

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
