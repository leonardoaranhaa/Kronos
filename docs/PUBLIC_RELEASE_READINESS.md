# KRONOS — Public Release Readiness

## Decision

The first public release is a **read-only research and monitoring dashboard**. It is not an exchange terminal and must not place, prepare, or route real orders.

The existing single-container design is retained for this release because the Express API, WebSocket feed, React panel, collectors, and local model bridge are coupled in the current runtime. A static-only frontend deployment would not provide the complete product.

## Existing runtime

- React/Vite panel served by the Node/Express process.
- WebSocket endpoint for live public market-data updates.
- Aranha research/analysis subsystem.
- Crawler data-collection subsystem.
- Public market-data collectors.
- Persistent data directory at `/data`.
- Public read-only middleware controlled by `PUBLIC_READONLY=1`.

## Agent responsibilities

| Role | Current implementation | Responsibility |
|---|---|---|
| Research analyst | Aranha | Produce research observations from available market data. |
| Data collector | Crawler and public feed collectors | Collect and persist public information. |
| Data-integrity reviewer | M1 candle validation, reconciliation and snapshot verification | Detect gaps, duplicates, invalid ranges and source disagreement. |
| Release/quality gate | Automated test suite and manual preflight workflow | Verify tests and build before a release. |
| Operations monitor | Existing health endpoint and supervisor | Report process health and restart an unhealthy process. |

Do not describe these as autonomous AI agents unless an actual model-backed agent is configured and its behavior is verified. The integrity and release roles are deterministic software controls.

## Security and exposure requirements

1. Keep `PUBLIC_READONLY=1` in every public environment.
2. Never configure exchange API keys, secrets, wallet credentials, or order permissions.
3. Keep order/execution/admin routes denied and write HTTP methods blocked.
4. Expose only public market data and research outputs. Review every endpoint before public launch.
5. Do not publish personal data, local files, debug traces, stack traces, or internal environment values.
6. Treat WebSocket messages and all collected external content as untrusted input.
7. Add rate limiting, request-size limits, dependency scanning, and security headers before a broad public launch.
8. Do not expose paper/simulation endpoints as if they were real performance or financial advice. Clearly label any simulation as hypothetical.

## Hosting decision and cost gate

The current Fly.io configuration uses an always-on machine, persistent volume, and a CPU model runtime. The existing configuration is **not a zero-cost guarantee**. A usage allowance is not a hard spending cap.

Therefore:
- No machine, volume, paid service, billing method, or hosting resource is created by this repository workflow.
- No deployment token is stored in source control.
- No automatic deployment runs on push.
- Public deployment requires the account owner (an adult) to configure hosting and billing limits directly with the provider and explicitly approve the resulting cost.
- If a genuinely enforced spending cap cannot be established, do not launch the public service on that provider.

## Release procedure

1. Run the manual GitHub Actions workflow `KRONOS public release preflight`.
2. Require all tests and the production build to pass.
3. Review the public routes and verify read-only behavior in a staging environment.
4. Confirm the provider's actual machine, memory, storage, bandwidth, and model-download costs with the account owner.
5. Configure a hard spend limit or choose a provider that enforces one.
6. Deploy only after the account owner completes provider-side authorization. Keep production secrets out of chat and source files.
7. Verify health, WebSocket connectivity, data freshness, persistence after restart, and rejection of write requests.
8. Roll back to the previous image if any release gate fails.

## Known operational risks

- The Kronos model and Python dependencies make the image comparatively large and first-start model downloads may be slow.
- The current Fly machine profile is 2 GB RAM; model inference may exceed this. Do not increase memory automatically because that increases cost.
- A single local volume is not a replicated database and can become a single point of failure.
- The watchdog restarts the Node server but does not replace backups, alerting, or multi-region recovery.
- The current deployment config is a starting point, not proof of production readiness.

## Current status

This branch adds release governance and a manual preflight workflow only. It does not deploy, create hosting resources, change `main`, or enable real trading.
