# Realtime client

`@pizzaos/realtime` owns browser connection lifecycle, expiring subscription renewal and revision deduplication. Applications supply their authenticated authorization endpoint and choose which consumers to invalidate. The package contains no persistence or operational rules.

Use `createUpdatesController` for a transport-independent subscription, `connectNeonUpdates` for the Neon browser transport, and `useUpdates` to bind a subscription to a React component. One Neon client per URL multiplexes active subscriptions; disposing the last subscriber closes its socket.

Only scope identifiers and revision signals cross this boundary. Credentials remain in memory and are never stored in browser storage. Renewal and reconnection do not poll operational data.

With explicit polling enabled, the hook skips provider subscriptions and invokes only the optional onPoll callback every ten seconds while visible, on focus, on visibility recovery and when back online. Applications own the specific authoritative reads.

Verify with `pnpm --filter @pizzaos/realtime test`, `typecheck`, `lint` and `build`.
