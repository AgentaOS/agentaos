# @agentaos/pay

## 2.9.0

### Minor Changes

- [#112](https://github.com/AgentaOS/agentaos/pull/112) [`ddd4144`](https://github.com/AgentaOS/agentaos/commit/ddd4144e4d57d4e33c708e5d81e76ceb46efc1c9) Thanks [@PancheI](https://github.com/PancheI)! - `shield.capture` takes two new fields. `purchaseId` names the purchase with one field: send the id of the checkout or the id of the subscription. `properties` adds a few named details to an event, such as the plan or the format of a file. `checkoutId` and `subscriptionId` still work.

## 2.8.0

### Minor Changes

- [#84](https://github.com/AgentaOS/agentaos/pull/84) [`569b66e`](https://github.com/AgentaOS/agentaos/commit/569b66ed13ad55b9afac563317cc33c7b77f1823) Thanks [@PancheI](https://github.com/PancheI)! - Billing periods: a subscription plan can bill every N weeks, N months or 1 year.

  - `@agentaos/pay`: `billingInterval` takes `'week'`; new `billingIntervalCount` on payment link create, and on payment links and subscriptions as returned ("every 3 months" is `'month'` and `3`). `billingPeriodLocked` on `paymentLinks.retrieve()` says the plan has subscribers and its period cannot change. New exported type `BillingInterval`.
  - `@agentaos/checkout`: `checkout.loaded` carries `product.billingIntervalCount`, and `product.billingInterval` can be `'week'`.
  - `agentaos` (CLI and MCP): `agenta products create --interval week|month|year --interval-count <n>`. Prices of plans that bill every several units read "€49.00 every 3 months", where they read "/month" before.

- [#84](https://github.com/AgentaOS/agentaos/pull/84) [`569b66e`](https://github.com/AgentaOS/agentaos/commit/569b66ed13ad55b9afac563317cc33c7b77f1823) Thanks [@PancheI](https://github.com/PancheI)! - Verification from the CLI now follows the dashboard: a test payment, what you sell, then your ID check.

  - `agentaos` (CLI and MCP): `agenta verify submit` files what you sell and the four statements, and returns your ID check link. Only you can do the ID check; run the command again to get the link back. Your legal name and address come from the ID check, so the flags `--legal-name`, `--display-name`, `--registration-number`, `--street`, `--city`, `--postal`, `--address-country`, `--delivery`, `--volume`, `--customers` and `--usage-claims` are gone. New flags: `--business-name`, `--tax-number`, `--no-website`. `--entity` has no default any more: say who gets paid.
  - `agentaos`: through the MCP server, `agenta_verify_submit` files the same answers and returns the dashboard's Go live page for the ID check, because the server opens an ID check for a signed-in person only.
  - `agentaos`: `agenta status` and `agenta verify status` print the server's own next step and sentences: the three things with the state of each, what we asked you to change, and one next command. The free audit is no longer offered as the first step.
  - `agentaos`: the `--json` answers of the verify commands changed with it, so a script that read the old fields needs a change. `verify status` gives the next step as `next: { command, why }`, where `verification.next` was a command. `verify submit` no longer returns `verification.reviewedBy`; when it sends nothing, `reason` reads `nothing_to_send`, `ask_an_owner` or `test_payment_first`, where it read `already_submitted`. `verify resubmit` no longer returns `verification.note`, and `resubmitted` is `false` when it sent nothing.
  - `agentaos`: `agenta verify declaration` lists the four statements the dashboard shows, and the seller terms link.
  - `agentaos`: `agenta verify resubmit` sends only while we are waiting on you for something no filing answers. At any other time it sends nothing, so a review that is running is not put back in the queue, and an ask about what you filed is not closed unanswered.
  - `agentaos`: filing for a business you manage (`--business`) ends with the command for the link your client uses for their ID check: only they can do it.
  - `@agentaos/pay`: `accountReview.details()`, `accountReview.saveEntity()`, `accountReview.submitVerification()`, `identity.start()`, `identity.get()`, `orgs.update()`. `goLive.get()` returns `verify.next`, `things`, `profileDone`, `canNameBusiness`, `legalEntity` and `resubmitLine`. `client.authMode` says whether the client signs in with an API key or a session token, and `client.business` the managed business it acts for. Every error carries the server's own code as `serverCode` (for example `test_payment_first`). `accountReview.submit()` is deprecated: it is the older route.
  - `@agentaos/pay`: an error from the server's request validation now carries its sentences in `message`, where it read "Bad Request" before. A 429 the server worded itself keeps the server's sentence.

- [#83](https://github.com/AgentaOS/agentaos/pull/83) [`d454600`](https://github.com/AgentaOS/agentaos/commit/d454600f869a48a3497c7d9d3465dc5160d5161f) Thanks [@PancheI](https://github.com/PancheI)! - Webhooks: the `refund.created` event type, with `RefundCreatedData` (`transactionId`, `sessionId`, `amountMinor`, `currency`, `livemode`).

- [#109](https://github.com/AgentaOS/agentaos/pull/109) [`7ff907f`](https://github.com/AgentaOS/agentaos/commit/7ff907fef9d8de5ec9a2af17442712c3adc6e184) Thanks [@PancheI](https://github.com/PancheI)! - `shield.capture`: shield your sales from friendly fraud and other disputes. Report what a buyer did with a purchase, and AgentaOS sends the record to their bank if they dispute the payment. The types `ShieldEvent`, `CaptureShieldParams` and `ShieldRecorded`.

- [#109](https://github.com/AgentaOS/agentaos/pull/109) [`7ff907f`](https://github.com/AgentaOS/agentaos/commit/7ff907fef9d8de5ec9a2af17442712c3adc6e184) Thanks [@PancheI](https://github.com/PancheI)! - Upgrades are paid by the subscriber. `subscriptions.changePlan` answers an upgrade with `applied: false`, a `paymentUrl` and `expiresAt`: send the subscriber to that page, and the plan changes when they pay. Accounts that AgentaOS allowed to charge the saved card still get `applied: true`. New: `returnUrl` on `changePlan`, `prorationDate` is now optional there, `requiresBuyerConfirmation` on `previewPlanChange`. Check `applied` before reading `status` on an upgrade. `agenta subscriptions change-plan` and the `agenta_subscriptions_change_plan` tool show the link.

## 2.7.0

### Minor Changes

- [#78](https://github.com/AgentaOS/agentaos/pull/78) [`e7776d6`](https://github.com/AgentaOS/agentaos/commit/e7776d6da44c2e9f765fbde09ae12969c964e7e9) Thanks [@PancheI](https://github.com/PancheI)! - Checkouts: `paymentMethods` on create (`['card']` makes a checkout card-only), and the `checkout.session.bank_transfer_pending` webhook event type.

## 2.6.0

### Minor Changes

- [#79](https://github.com/AgentaOS/agentaos/pull/79) [`a82b50f`](https://github.com/AgentaOS/agentaos/commit/a82b50f859480172495cf19c36ab59ffb665d395) Thanks [@PancheI](https://github.com/PancheI)! - New `@agentaos/nextjs`: a `Checkout` route that redirects to a checkout for one of your products (ignores HEAD requests and router prefetches, accepts your own client), and a `Webhooks` route that verifies deliveries, refuses to start without a secret and calls one handler per event. `@agentaos/pay` exports `WebhooksResource`, so webhooks can be verified without an API key.

## 2.5.1

### Patch Changes

- [#64](https://github.com/AgentaOS/agentaos/pull/64) [`94de2d2`](https://github.com/AgentaOS/agentaos/commit/94de2d21d48377e1e1828527f21e276ea929f95b) Thanks [@PancheI](https://github.com/PancheI)! - The npm pages now link to agentaos.ai (the CLI to the Claude Code setup page, the SDK to the docs, the checkout to the embedded checkout guide) instead of the GitHub repo.

## 2.5.0

### Minor Changes

- [#53](https://github.com/AgentaOS/agentaos/pull/53) [`3d0e102`](https://github.com/AgentaOS/agentaos/commit/3d0e102164c9f90086dc7e0a421401b5f057dacd) Thanks [@PancheI](https://github.com/PancheI)! - `bankAccounts`: a platform saves bank accounts for the businesses it manages, from its own app, once we have opened bank accounts by API for it. `requirements(currency)`, `refreshRequirements(params)`, `create(params)`, `list()`, `deactivate(id)`, each taking `{ business }`. Adding and retiring need the switch and a live key; the other calls do not.

  `platformFee.fixedDisplay` on a business's share: the fixed part of the platform fee, printed as money.

### Patch Changes

- [#53](https://github.com/AgentaOS/agentaos/pull/53) [`3d0e102`](https://github.com/AgentaOS/agentaos/commit/3d0e102164c9f90086dc7e0a421401b5f057dacd) Thanks [@PancheI](https://github.com/PancheI)! - `agenta status` no longer says live money waits on a payout account. A verified business can take live payments; the bank account we pay into is needed before the first payout. The next step now reads "add a bank account in the dashboard (Balances → Payout accounts) before your first payout".

## 2.4.0

### Minor Changes

- [#48](https://github.com/AgentaOS/agentaos/pull/48) [`32afd60`](https://github.com/AgentaOS/agentaos/commit/32afd601a85d2b26927784883450c366ee8fa7f9) Thanks [@PancheI](https://github.com/PancheI)! - Connect — manage your clients' businesses and act for them, the way Stripe Connect does.
  Add `businesses.list/retrieve/create/resendInvitation/revokeInvitation/createVerificationLink()`. `create` invites your client as admin and returns `inviteUrl`; pass `sendInvitationEmail: false` to send it yourself (white-label). `createVerificationLink` is the identity check link only your client can complete (Stripe's Account Links).
  Act for a business with `new AgentaOS(key, { business })` or `{ business }` as the last argument of any call — sent as `AgentaOS-Account` (Stripe's `Stripe-Account`).
  `WebhookEvent` now lists every event we send — adds `dispute.created`, `dispute.closed`, `account.updated` and `webhook.test` — and each carries `business`: the business it happened in.
  Fix: a call answered with 204 No Content resolves instead of failing.

- [#48](https://github.com/AgentaOS/agentaos/pull/48) [`32afd60`](https://github.com/AgentaOS/agentaos/commit/32afd601a85d2b26927784883450c366ee8fa7f9) Thanks [@PancheI](https://github.com/PancheI)! - Add `discountCodes.create/list/get/archive()`: codes a buyer types at checkout on a subscription plan, including tracking-only codes that change no price and exist to record who a referral brought in. `subscriptions.list({ discountCode })` filters by one, and every `Subscription` now carries the `discount` it was bought with.
  Add `subscriptions.credit(id, params)` and `subscriptions.credits(id)`: credit against a subscriber's next invoice. `idempotencyKey` is a required parameter, not an optional one — there is no local record of a credit for the server to recognise a repeat by, so a retry without the caller's own key credits twice.
  Add `trialAmount` to `paymentLinks.create()` and to `PaymentLink`, so a plan can sell a paid trial ("9 for the first 30 days, then 29 a month") instead of only a free one.

## 2.3.0

### Minor Changes

- [#45](https://github.com/AgentaOS/agentaos/pull/45) [`967b34f`](https://github.com/AgentaOS/agentaos/commit/967b34f2a90e20e096ececf2379c980aa562eb8f) Thanks [@PancheI](https://github.com/PancheI)! - Add `goLive.get()` and `accountReview.get/submit/resubmit/requestAudit()` so the CLI and the MCP tools share one client for onboarding.
  Add the `orgId` client option: a session-token user who belongs to several organizations names the one to act for, and it goes on every request as `?orgId=`.
  Export the plan-change types (`PlanChangePreview`, `ChangePlanParams`, `ChangePlanResult`, `PlanChangeDirection`, `PendingPlanChange`) that `subscriptions.previewPlanChange/changePlan` already return.

## 2.2.0

### Minor Changes

- [#35](https://github.com/AgentaOS/agentaos/pull/35) [`5f52799`](https://github.com/AgentaOS/agentaos/commit/5f52799cbb3dea15de80aaf720c5fccb8a08e15b) Thanks [@PancheI](https://github.com/PancheI)! - Add `subscriptions.invoices(id)` and expose `linkId` / cancel fields on `Subscription` so a logged-in SaaS can match a product, list billing history, and cancel.

- [#37](https://github.com/AgentaOS/agentaos/pull/37) [`0b3489a`](https://github.com/AgentaOS/agentaos/commit/0b3489af518ea41a5453949707dc5ddb72a80288) Thanks [@PancheI](https://github.com/PancheI)! - Add `livemode` to webhook payloads and type the subscription webhook events.

  - Every `WebhookEvent` `data` now carries `livemode: boolean` (`true` = live mode, `false` = test mode) — the account-mode signal. This replaces the previous chain-specific `testnet` field, which was meaningless for card/bank rails; use `network` for the chain/rail.
  - New `SubscriptionData` type and five `subscription.*` events on the `WebhookEvent` union: `subscription.created`, `subscription.renewed`, `subscription.payment_failed`, `subscription.updated`, `subscription.canceled`.

### Patch Changes

- [#36](https://github.com/AgentaOS/agentaos/pull/36) [`0d4ab68`](https://github.com/AgentaOS/agentaos/commit/0d4ab68fb7c28fa6002ee96729cef8951ffb78e2) Thanks [@PancheI](https://github.com/PancheI)! - Make `webhooks.verify()` errors self-explaining for the most common integration mistake — passing a parsed body instead of the raw request bytes. A non-string/Buffer payload (e.g. `req.body` after `express.json()`) now throws an actionable message pointing at `express.raw()`, and a genuine signature mismatch asks whether the raw body was used, mirroring Stripe's hint. No change to the verification algorithm.

## 2.1.0

### Minor Changes

- [#33](https://github.com/AgentaOS/agentaos/pull/33) [`defbc16`](https://github.com/AgentaOS/agentaos/commit/defbc16c51e8c8258c6f2f15561ae49026b9a640) Thanks [@PancheI](https://github.com/PancheI)! - Add optional `name` (and `imageUrl`) to `paymentLinks.create`, and expose `name`/`imageUrl` on the `PaymentLink` type.

## 2.0.0

### Major Changes

- [#32](https://github.com/AgentaOS/agentaos/pull/32)
  [`a161935`](https://github.com/AgentaOS/agentaos/commit/a16193567d0a9223f5463394149d1d07bea93b83)
  Thanks [@PancheI](https://github.com/PancheI)! - 2.0.0 — target the new
  server-owned gateway API.

  This release targets the new AgentaOS API generation and requires it. Seller
  mode is now DERIVED AND OWNED BY THE SERVER — never a client input: the SDK
  sends no seller mode and reads the resolved value off responses for display.

  **BREAKING (for raw-HTTP integrations — existing SDK callers upgrade
  cleanly).** `POST /payment-links` no longer accepts `acceptsWallet` /
  `acceptsSepa` (or a client-supplied seller mode) — it returns a 400. Seller
  mode is derived from the account (Merchant of Record once the business is
  verified, otherwise on-chain to the wallet on file). The published SDK never
  sent those fields, so SDK/CLI callers are unaffected on the wire; the major
  bump reflects that 2.x targets the new API.

  **New surface**

  - Subscription payment links: `type: 'one_time' | 'subscription'` +
    `billingInterval` on `paymentLinks.create` (subscriptions require a
    verified/MoR account).
  - `dueDate` on `checkouts.create` for invoice-authored sessions.
  - Response fields: `sellerMode`, `type`, `billingInterval` on `PaymentLink`;
    `sellerMode`, `invoiceId`, `invoiceNumber` on `Checkout`.

  **Management / read surface** (mirrors the dashboard — subscriptions are
  created by buyers on the hosted checkout, never by the SDK):

  - `subscriptions.list()` and `subscriptions.cancel(id, { atPeriodEnd })`
    (defaults to cancel-at-period-end; no refund).
  - `customers.list()`.
  - `invoices.getReceipt(id)` (receipt PDF) and `invoices.sendReceipt(id)`.
  - CLI parity: `agenta subscriptions list|cancel`, `agenta customers list`.

  **Pagination:** every `list()` returns a `{ items, total, hasMore }` envelope
  (uniform across payment links, checkouts, transactions, invoices, customers,
  and subscriptions) — read results off `.items`.

## 1.0.1

### Patch Changes

- [#16](https://github.com/AgentaOS/agentaos/pull/16)
  [`beb6eea`](https://github.com/AgentaOS/agentaos/commit/beb6eeaa1d0a0cfa8df5d42b511b305913e0ec1c)
  Thanks [@PancheI](https://github.com/PancheI)! - Add supportedNetworks to
  CreateCheckoutParams, dual auth (JWT + API key) support

## 1.0.0

### Major Changes

- [#9](https://github.com/AgentaOS/agentaos/pull/9)
  [`cb90955`](https://github.com/AgentaOS/agentaos/commit/cb90955c60192b6bd3ed7c1f70563f3c6baafcb9)
  Thanks [@PancheI](https://github.com/PancheI)! - Accept regulated stablecoin
  payments programmatically
