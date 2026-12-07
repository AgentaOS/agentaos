---
"@agentaos/pay": minor
"@agentaos/checkout": minor
"agentaos": minor
---

Billing periods: a subscription plan can bill every N weeks, N months or 1 year.

- `@agentaos/pay`: `billingInterval` takes `'week'`; new `billingIntervalCount` on payment link create, and on payment links and subscriptions as returned ("every 3 months" is `'month'` and `3`). `billingPeriodLocked` on `paymentLinks.retrieve()` says the plan has subscribers and its period cannot change. New exported type `BillingInterval`.
- `@agentaos/checkout`: `checkout.loaded` carries `product.billingIntervalCount`, and `product.billingInterval` can be `'week'`.
- `agentaos` (CLI and MCP): `agenta products create --interval week|month|year --interval-count <n>`. Prices of plans that bill every several units read "€49.00 every 3 months", where they read "/month" before.
