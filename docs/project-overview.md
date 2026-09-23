# Project workflow and implementation boundaries

This is a local course-planning pilot. The model proposes schedules, shared domain code validates them, and a separate browser adapter performs explicitly confirmed coursebin actions. Automatic registration is not implemented.

## Student workflow

1. Install the extension and local companion using [local setup](local-setup.md) and [companion setup](companion-setup.md). Sign in through the official Codex flow with an eligible account. ChatGPT membership alone does not establish Codex access.
2. Describe courses and preferences in extension chat. Manual section selection is optional. Authoritative GE-category discovery remains incomplete; the assistant must not infer eligibility from a course title.
3. The assistant retrieves course records and presents at most two validated alternatives. These are AI proposals, not schedules proven optimal by a solver.
4. Open a proposal with **Edit in planner**. Inspect compatibility, required components, availability, and eligibility separately. Missing evidence stays unknown. Changing the selection invalidates outdated proposals.
5. Sign in to USC WebReg normally and select the matching semester. Use **Add to coursebin** in My planner, review the exact selection, and confirm. The adapter is implemented and fixture-tested; live mutation coverage remains incomplete. See [coursebin release gates](coursebin.md).
6. Use **Read pending checkout** to compare recognized pending registrations with the plan. The student submits registration directly in WebReg. See [checkout review](checkout-review.md).

## Where MCP fits

The backend exposes six tools: `list_terms`, `search_courses`, `get_courses`, `get_sections`, `validate_schedule`, and `request_refresh`. MCP and REST call the same domain functions. The companion connects as an MCP client and exposes allowlisted course tools to Codex. Its additional `present_schedule` dynamic tool validates a proposal before displaying it; it is not a backend MCP endpoint.

The extension uses REST for direct backend requests. Coursebin and checkout messages stay in the browser integration and are not MCP tools. Neither the model nor the public course service receives USC passwords or session cookies. See [tool contracts](tool-contracts.md).

## Data and scaling

A shared worker ingests USC public APIs into versioned PostgreSQL snapshots. Normal user queries read stored data rather than fetching the catalog from USC. Refresh requests coalesce through a shared upstream budget. Publication is atomic: an incomplete refresh preserves the previous valid snapshot. Pagination and validation pin versions; responses report freshness and completeness.

PostgreSQL also supports durable jobs. PGlite is a single-process development option, not a horizontally scalable deployment. Production hosting, service authorization, operational monitoring, and deployment load testing remain unfinished. Historical local measurements are recorded in [progress](progress.md); they do not establish production capacity.

## Opening alerts and future registration

The [forwarding pilot](opening-alert-pilot.md) receives Schedule Helper emails through a provider, matches saved watches, and prepares a student-initiated Codex review after source/semester confirmation and a public-data recheck. It does not give Codex access to the student's mailbox or authorize enrollment. Live receiving still needs end-to-end activation; see [mail setup](mail-setup.md).

Temporary authenticated cloud browsers were discussed as a future option. Session lifetime, unattended operation, and cloud authentication feasibility have not been established. The implemented account boundary remains the student's local browser. Checkout submission would additionally require complete-transaction confirmation and authoritative result reconciliation.
