# MoLink server integrations

`molink-rpc.ts` registers the account RPC handlers with the server's RPC
registry. `@molink/oem/account` controls login, credentials and groups through
the host adapter. `molink:checkin` accepts the action, displayed account ID
and optional verification proof. Never log these inputs or expose the PAT.
`molink-image-source.ts` configures the built-in image source.
`molink-announcements.ts` fetches the public announcement feed. Offline, use the
last cached feed or an empty MoLink feed. Never import bundled upstream notes.

Keep registration, protocol channels, routing, Electron bridge and renderer
in sync when adding actions. Run `bun test ./packages/server-core/src/oem
./packages/molink-oem/src ./packages/shared/src/protocol/__tests__/routing.test.ts`.
