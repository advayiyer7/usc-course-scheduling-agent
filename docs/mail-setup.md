# Live email setup for the local pilot

Status update from the September 14 setup attempt: receiver and queue are implemented, and the developer prepared a Resend account and managed receiving domain. Live delivery remains unverified because HTTPS ingress was not established. No domain purchase is required. Resend's [official receiving guide](https://resend.com/docs/dashboard/receiving/introduction) supports the account's managed `<id>.resend.app` subdomain. No successful public tunnel, configured live webhook, or end-to-end forwarded alert was established during that setup attempt.

## Account setup needed from the developer

1. Sign in to your own Resend account. In **Emails → Receiving**, use the three-dot menu's **Receiving address** to find your receiving domain. Share only that domain with the implementation agent; keep passwords, API keys and signing secrets out of chat.
2. Create a backend API key that permits retrieving received emails. Place it in `RESEND_API_KEY` in the repository's ignored `.env` or your local secret environment. Do not place it in extension configuration or a `VITE_` variable.
3. Set `ALERTS_INBOUND_DOMAIN` to the receiving domain, with no username or URL. A custom domain can be used later; do not change the MX records of your existing student/personal mailbox.
4. The prepared public route is **POST `/webhooks/resend`**, pointing only at **127.0.0.1:3001**. Choose and approve an HTTPS ingress before enabling it. This step can expose a local service externally and has not been performed. Do not tunnel port 3000: it contains the local planner and pairing endpoints.
5. Create a Resend webhook for **email.received** at that approved HTTPS URL. Put its signing secret in `RESEND_WEBHOOK_SECRET` locally. Follow [Resend's verification instructions](https://resend.com/docs/webhooks/verify-webhooks-requests).

Once all three variables are present, run `npm run mail:check`. It checks configuration only: it does not read your inbox, contact Resend, print secrets, start listeners or send mail. An exit code of 1 means setup is missing or invalid. A passing check does not prove API permissions, webhook reachability or delivery. The runtime uses the same validation before opening its database and will not advertise a forwarding address with only partial mail configuration.

Restart `npm run dev` after configuring it. Stop any previous API first because the embedded database permits only one owning process. Open the extension's **Opening alerts** view to obtain the opaque per-profile address. Each address belongs to that local pairing; keep the local database and pairing while testing.

## Consented delivery test

The next live test requires the developer's chosen mailbox and permission to configure forwarding/send a test email. None is implied by checking local configuration. Complete any mailbox forwarding confirmation through the Resend dashboard yourself. Verification messages are not course alerts and the application deliberately does not follow their links. Some managed USC accounts may restrict forwarding.

Forward a consented USC Schedule Helper notification to the exact address shown in the extension. In Resend, verify successful webhook delivery. Then verify the app shows a single matching event and a processed delivery count, without preserving message bodies or Helper account links. Duplicate delivery must not duplicate the event. Check the real delivery's envelope-recipient behavior before claiming Gmail or Outlook compatibility.

Confirm its source and semester in the extension, request the USC availability check, and use **Review with Codex**. No mailbox connection is granted to Codex. Full, cancelled, expired or uncertain openings remain blocked from being treated as open. Checkout has a separate browser review and authorization boundary; an email does not authorize enrollment.

This local receiver stops when the computer/backend is unavailable. Hosted receiving, production student identity and self-service forwarding confirmation are separate unfinished deployment work.

## Quick-tunnel failure and recovery

The September 14 attempt failed while requesting a tunnel from `api.trycloudflare.com`, with `connection reset by peer`. No public URL was issued. Selecting HTTP/2 did not resolve that attempt. This does not establish a particular firewall, VPN, or USC-network cause, and it does not indicate that the local webhook rejected a request.

To resume setup:

1. Establish a reachable HTTPS ingress to the isolated receiver on port 3001. If retrying a quick tunnel, distinguish failure to obtain a URL from failure to reach the local receiver after a URL exists. Do not expose the planner API on port 3000.
2. Configure the exact public `/webhooks/resend` URL for `email.received` and store the webhook signing secret in the ignored local environment.
3. Run `npm run mail:check`, restart the local service, and perform the consented delivery test above. Configuration success alone is not delivery evidence.
4. If a temporary tunnel URL changes, update the provider webhook before retesting. Record successful receipt, watch matching, and deduplication without retaining private email contents.

Polling Resend's receiving API was proposed as an alternative that avoids inbound connectivity. It is not implemented. Such an adapter would need durable checkpoints, bounded retries, deduplication through the existing pipeline, and a documented polling delay. It would not remove the local device's uptime requirement or authorize automatic checkout.

A receiving address routes email into the alert pipeline; it is not a USC authentication link. USC reauthentication, when needed, occurs through the student's normal WebReg sign-in. The current handoff prepares **Review with Codex** for the student rather than automatically waking an agent to register.
