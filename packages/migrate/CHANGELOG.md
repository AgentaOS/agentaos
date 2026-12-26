# @agentaos/migrate

## 0.2.1

### Patch Changes

- [#82](https://github.com/AgentaOS/agentaos/pull/82) [`cdc80b5`](https://github.com/AgentaOS/agentaos/commit/cdc80b51b38ba6f34165ca8901eff0e4eecd7279) Thanks [@PancheI](https://github.com/PancheI)! - README: Lemon Squeezy's shutdown dates, and the dry run described as an export that needs no AgentaOS account. No code change.

- Updated dependencies [[`569b66e`](https://github.com/AgentaOS/agentaos/commit/569b66ed13ad55b9afac563317cc33c7b77f1823), [`569b66e`](https://github.com/AgentaOS/agentaos/commit/569b66ed13ad55b9afac563317cc33c7b77f1823), [`d454600`](https://github.com/AgentaOS/agentaos/commit/d454600f869a48a3497c7d9d3465dc5160d5161f), [`7ff907f`](https://github.com/AgentaOS/agentaos/commit/7ff907fef9d8de5ec9a2af17442712c3adc6e184), [`7ff907f`](https://github.com/AgentaOS/agentaos/commit/7ff907fef9d8de5ec9a2af17442712c3adc6e184)]:
  - @agentaos/pay@2.8.0

## 0.2.0

### Minor Changes

- [#76](https://github.com/AgentaOS/agentaos/pull/76) [`74d44c0`](https://github.com/AgentaOS/agentaos/commit/74d44c08f1f29d01ba0dbe7bffd7a2a8ad17d5b7) Thanks [@PancheI](https://github.com/PancheI)! - New package: `npx @agentaos/migrate --from <paddle|lemonsqueezy|creem|gumroad>` moves products, plans, trials and discount codes to AgentaOS (dry run by default, `--apply` to create), lists active subscribers with their renewal date and new link, and writes a report with redirects and a subscriber email. The old account is only read. Plus an `agentaos-migrate` skill in the Claude plugin.
