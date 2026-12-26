---
"@agentaos/checkout": minor
---

Open an upgrade in your own page: `checkout.open({ link })` also takes the `paymentUrl` that `subscriptions.changePlan` answers with. The new event `upgrade.completed` says that the subscriber has paid and the new plan is on.
