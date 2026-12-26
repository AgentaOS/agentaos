---
"@agentaos/pay": minor
"agentaos": minor
---

Verification from the CLI now follows the dashboard: a test payment, what you sell, then your ID check.

- `agentaos` (CLI and MCP): `agenta verify submit` files what you sell and the four statements, and returns your ID check link. Only you can do the ID check; run the command again to get the link back. Your legal name and address come from the ID check, so the flags `--legal-name`, `--display-name`, `--registration-number`, `--street`, `--city`, `--postal`, `--address-country`, `--delivery`, `--volume`, `--customers` and `--usage-claims` are gone. New flags: `--business-name`, `--tax-number`, `--no-website`. `--entity` has no default any more: say who gets paid.
- `agentaos`: through the MCP server, `agenta_verify_submit` files the same answers and returns the dashboard's Go live page for the ID check, because the server opens an ID check for a signed-in person only.
- `agentaos`: `agenta status` and `agenta verify status` print the server's own next step and sentences: the three things with the state of each, what we asked you to change, and one next command. The free audit is no longer offered as the first step.
- `agentaos`: the `--json` answers of the verify commands changed with it, so a script that read the old fields needs a change. `verify status` gives the next step as `next: { command, why }`, where `verification.next` was a command. `verify submit` no longer returns `verification.reviewedBy`; when it sends nothing, `reason` reads `nothing_to_send`, `ask_an_owner` or `test_payment_first`, where it read `already_submitted`. `verify resubmit` no longer returns `verification.note`, and `resubmitted` is `false` when it sent nothing.
- `agentaos`: `agenta verify declaration` lists the four statements the dashboard shows, and the seller terms link.
- `agentaos`: `agenta verify resubmit` sends only while we are waiting on you for something no filing answers. At any other time it sends nothing, so a review that is running is not put back in the queue, and an ask about what you filed is not closed unanswered.
- `agentaos`: filing for a business you manage (`--business`) ends with the command for the link your client uses for their ID check: only they can do it.
- `@agentaos/pay`: `accountReview.details()`, `accountReview.saveEntity()`, `accountReview.submitVerification()`, `identity.start()`, `identity.get()`, `orgs.update()`. `goLive.get()` returns `verify.next`, `things`, `profileDone`, `canNameBusiness`, `legalEntity` and `resubmitLine`. `client.authMode` says whether the client signs in with an API key or a session token, and `client.business` the managed business it acts for. Every error carries the server's own code as `serverCode` (for example `test_payment_first`). `accountReview.submit()` is deprecated: it is the older route.
- `@agentaos/pay`: an error from the server's request validation now carries its sentences in `message`, where it read "Bad Request" before. A 429 the server worded itself keeps the server's sentence.
