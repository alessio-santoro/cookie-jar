# Vercel audit fixture

This directory is deployed as the root of a separate Vercel project using the
Vercel CLI. The project is not connected to a Git repository. To redeploy it,
run `npx vercel --prod` from this directory after authenticating the CLI. Keep
the project static-only and do not configure environment variables or secrets.

The root page is self-contained and does not redirect or load external assets.
Its response sets one deterministic HTTP-only cookie; inline JavaScript sets a
second deterministic cookie. Both use the fixed value `fixture-v1`.

The fixture must be publicly reachable without a Vercel protection-bypass
credential so the protected audit preview can visit its canonical HTTPS root
URL. Keep the fixture project separate from the protected audit preview.

Canonical URL: <https://cookiejar-audit-fixture.vercel.app/>
