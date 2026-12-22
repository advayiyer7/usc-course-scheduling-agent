# Local pilot release readiness

Production audit: **78/100 for an invited local pilot**, launchable with caveats. This is an engineering judgment about the evidence below, not a guarantee of correctness. Public hosting, live email delivery and WebReg additions have separate release gates that are not satisfied by this package.

Reviewed December 3, 2026. The supported installation is a source checkout, Node.js 24 or 26, Google Chrome on macOS/Linux, a loopback course backend and a per-user Codex companion. The extension ZIP is for Chrome's **Load unpacked** workflow. It is not a store release or a standalone installer.

## What this release establishes

- Saved planner choices survive failed startup, ordered asynchronous saves and snapshot replacement without silently substituting sections. Missing saved sections remain visible as unresolved choices.
- Refresh errors preserve the previous dataset. Semester interval configuration changes take effect without erasing failure backoff. Checked opening availability expires after five minutes and must be explicitly checked again.
- HTTP errors retain useful status/retry semantics; upstream response streams are released; normal shutdown drains active requests before closing storage.
- Companion profiles, startup locks, request queues, process shutdown and MCP tool connections have bounded recovery behavior. Concurrent browser connections cannot steal a newly acquired profile lock.
- Coursebin confirmations are checked against the exact protected preview. Missing acknowledgments trigger bounded read-only reconciliation, never an automatic repeat of the addition.
- Local diagnostics and revision-specific packages expose what has actually been checked. CI exercises both PGlite and a separate PostgreSQL database before publishing artifacts.

## Evidence and limits

| Area | Evidence | Limit |
| --- | --- | --- |
| TypeScript, unit and integration tests | `npm run check`, including database, scheduler, alert, planner, companion and coursebin fixtures | A passing fixture is not live WebReg evidence |
| Built product transport | `npm run smoke:pilot`: actual built assets, real REST/MCP discovery/retrieval/validation and origin rejection against an in-memory catalog | Fictional courses; no USC fetch or account request |
| Pinned AI runtime | `npm run smoke:companion`: real Codex 0.153.4 initialization, restricted features, ephemeral dynamic-tool thread | Signed out; no model inference or entitlement verification |
| Startup diagnostic | `npm run doctor` passed against the fixture server, with an explicit manual-AI warning | Does not test live provider credentials or source freshness |
| Browser interaction | In-app browser: search, two course selections, calendar, persisted selection after reload, explicit weekly-overlap finding, disabled native-only controls, keyboard traversal | Chrome native messaging and authenticated WebReg were not exercised in this pass |
| Responsive layout | Actual DOM widths 375/375, 768/768 and 1440/1440 after the tab-wrapping fix; mobile and desktop views inspected | No saved visual baseline: visual regression remains inconclusive |
| Browser diagnostics | No warning/error console entries in the synthetic planner session | Manual keyboard/label observations are not a full accessibility audit; no axe or performance score claimed |
| GitHub CI | Workflow runs on every push/PR with Node 24 and PostgreSQL 18.3; inspect the successful run for the exact revision being installed | Do not infer success from the presence of a workflow file |

The release archive's `release.json` identifies its source revision. Check that revision's GitHub result rather than applying an earlier run's status to a later build. Packaging rebuilds from a clean committed tree and includes SHA-256 checksums. Archives exclude the runtime database, private companion profile and ignored local environment.

## Gates before wider release

1. **Authenticated Chrome workflow:** install this revision, connect the companion, complete official sign-in if needed, request a real schedule, open a draft in the planner, edit preferences and regenerate. Confirm entitlement, cancellation/reconnection and the selected section IDs. Earlier user testing of sign-in/chat does not certify this revision.
2. **WebReg additions:** verify the current signed-in page's empty/populated coursebin markup and each addition/rejection/uncertain-result outcome using an explicitly reviewed real selection. Until then, treat the adapter as a guarded pilot. Register directly in WebReg; automated checkout submission is not enabled.
3. **Live opening email:** configure an approved HTTPS ingress for the isolated receiver, provider retrieval credentials and webhook signing secret, then perform a consented forwarded-message test. Check matching and duplicate delivery. Follow [mail setup](mail-setup.md); synthetic alerts cannot establish live delivery.
4. **Public hosting:** add production authentication, user isolation, HTTPS, shared quotas and cursor design, backup/restore, monitoring and a hosted worker before exposing the planner API. The current process deliberately rejects non-loopback binding. Render deployment is deferred until the local pilot is accepted.

These gates require real accounts, external infrastructure or a consequential browser action. The audit did not send email, change forwarding, expose a service publicly, use personal AI credentials or modify registration.

Source-backed GE-category discovery, general component/linking coverage, deterministic optimization, automatic semester discovery, retention/pruning and professor ratings are not promised by this pilot. Unknown dates, component rules and personal enrollment eligibility remain explicit instead of being marked valid.

## Install and accept a release

Use [local setup](local-setup.md) for the backend and [companion setup](companion-setup.md) for Chrome/native messaging. Keep the source checkout at its installed path. Run `npm run doctor` after starting the real backend; check the semester and observation time in the planner before testing a schedule.

For a fresh local review with no user data or external calls:

```sh
npm ci
npm run check
npm run smoke:pilot
npm run smoke:companion
npm run preview:fixture
```

Open `http://localhost:3000/app/` and use fictional TEST100/TEST200. This separate origin avoids the normal `127.0.0.1` browser-preview preferences. Stop the fixture server before starting the real backend. The fixture server never opens the real database. It cannot connect a native companion or perform WebReg actions.

For the release bundle, run `npm run package:pilot` from a clean committed checkout. Extract the extension ZIP before selecting **Load unpacked**. After updating, reload the extension and any WebReg tab, then reconnect the companion. Do not run multiple embedded-database processes against `data/local`.

## Rollback and support

Before upgrading a real pilot, stop the backend and companion, export the planner JSON and make a private backup of the course database and companion profile. These contain local state and must not be attached to GitHub issues. For PostgreSQL, use a database backup; for embedded storage, copy the stopped database directory. Verify the backup can be restored in an isolated location before relying on it.

To roll back, stop the new processes, restore the previous source revision or source archive at the installed path, run `npm ci` and `npm run build`, reinstall the native-host launcher if its path changed, and reload the extension. This release's scheduler migration only adds an `interval_ms` column; it does not drop existing data. Do not attempt destructive reverse migrations. Restore a private database backup only if the prior version cannot read the upgraded database, accepting loss of changes since that backup.

For a failed or uncertain WebReg action, inspect the actual coursebin before attempting anything again. A rollback cannot undo an external registration action. For local failures, collect the source revision, Node/OS/Chrome versions, sanitized `npm run doctor` output and reproduction steps. Exclude email bodies, forwarding addresses, tokens, cookies and the private companion directory.

The next acceptance step is the authenticated Chrome chat-to-draft flow on this exact revision. Wider release waits for the relevant gates above.
