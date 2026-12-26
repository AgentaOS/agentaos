---
"@agentaos/pay": minor
"agentaos": minor
---

Upgrades are paid by the subscriber. `subscriptions.changePlan` answers an upgrade with `applied: false`, a `paymentUrl` and `expiresAt`: send the subscriber to that page, and the plan changes when they pay. Accounts that AgentaOS allowed to charge the saved card still get `applied: true`. New: `returnUrl` on `changePlan`, `prorationDate` is now optional there, `requiresBuyerConfirmation` on `previewPlanChange`. Check `applied` before reading `status` on an upgrade. `agenta subscriptions change-plan` and the `agenta_subscriptions_change_plan` tool show the link.
