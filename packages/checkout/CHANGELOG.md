# @agentaos/checkout

## 0.2.0

### Minor Changes

- [#84](https://github.com/AgentaOS/agentaos/pull/84) [`569b66e`](https://github.com/AgentaOS/agentaos/commit/569b66ed13ad55b9afac563317cc33c7b77f1823) Thanks [@PancheI](https://github.com/PancheI)! - Billing periods: a subscription plan can bill every N weeks, N months or 1 year.

  - `@agentaos/pay`: `billingInterval` takes `'week'`; new `billingIntervalCount` on payment link create, and on payment links and subscriptions as returned ("every 3 months" is `'month'` and `3`). `billingPeriodLocked` on `paymentLinks.retrieve()` says the plan has subscribers and its period cannot change. New exported type `BillingInterval`.
  - `@agentaos/checkout`: `checkout.loaded` carries `product.billingIntervalCount`, and `product.billingInterval` can be `'week'`.
  - `agentaos` (CLI and MCP): `agenta products create --interval week|month|year --interval-count <n>`. Prices of plans that bill every several units read "€49.00 every 3 months", where they read "/month" before.

- [#109](https://github.com/AgentaOS/agentaos/pull/109) [`7ff907f`](https://github.com/AgentaOS/agentaos/commit/7ff907fef9d8de5ec9a2af17442712c3adc6e184) Thanks [@PancheI](https://github.com/PancheI)! - Open an upgrade in your own page: `checkout.open({ link })` also takes the `paymentUrl` that `subscriptions.changePlan` answers with. The new event `upgrade.completed` says that the subscriber has paid and the new plan is on.

## 0.1.1

### Patch Changes

- [#64](https://github.com/AgentaOS/agentaos/pull/64) [`94de2d2`](https://github.com/AgentaOS/agentaos/commit/94de2d21d48377e1e1828527f21e276ea929f95b) Thanks [@PancheI](https://github.com/PancheI)! - The npm pages now link to agentaos.ai (the CLI to the Claude Code setup page, the SDK to the docs, the checkout to the embedded checkout guide) instead of the GitHub repo.

## 0.1.0

### Minor Changes

- [#48](https://github.com/AgentaOS/agentaos/pull/48) [`32afd60`](https://github.com/AgentaOS/agentaos/commit/32afd601a85d2b26927784883450c366ee8fa7f9) Thanks [@PancheI](https://github.com/PancheI)! - New package: the AgentaOS checkout on your own page — inline or overlay. `loadAgentaOS()` loads the checkout script once (SSR-safe), typed options and events (`checkout.loaded`, `checkout.completed`, `checkout.closed`, `checkout.error`), and `@agentaos/checkout/react` with `<AgentaOSCheckout>` and `useAgentaOSCheckout()`.
