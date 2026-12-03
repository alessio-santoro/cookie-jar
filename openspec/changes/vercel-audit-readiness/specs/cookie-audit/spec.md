# Spec Delta

## ADDED Requirements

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
