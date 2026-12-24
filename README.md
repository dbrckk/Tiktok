# Robot Arena V6

Robot Arena is a vertical audience-controlled fighting game for a browser source. Volt, Inferno, Venom and Titan compete in Neon City, Volcano Core and Space Station. The team commands stay `blue` and `orange` as the fighters rotate.

## Run locally

Use Node.js 24 or later from the repository root.

```sh
npm ci
npm test
npm run build
npm run dev
```

Open `http://127.0.0.1:3000/dashboard`. Choose **Begin broadcast**, **Open scene**, **Start simulated audience**, then **Auto Play**. The simulator is opt-in. The scene marks demo and test activity as simulated. For a manual rehearsal use `ARENA_MODE=test npm run dev`. For production, build first and use `NODE_ENV=production npm start`.

For a persistent configuration, copy `.env.example` to `.env` and launch with `node --env-file=.env src/server.ts` after building. Keep credentials outside Git. Set a nonempty `OPERATOR_TOKEN` before binding to a network interface. Never expose the development server.

## Broadcast setup

Add `http://127.0.0.1:3000/scene` as an OBS browser source on the broadcast computer. Set width to 1080 and height to 1920. TikTok LIVE Studio can capture the scene window, cropped to 9:16. The game is silent. Check the preview and adjust the bottom margin to suit the broadcast overlay. Use the 30 FPS option for lower-powered machines.

The server binds to loopback by default. For remote use, set `HOST`, `PORT` and a private `OPERATOR_TOKEN`. Use HTTPS with WebSocket support, preserve the public Host header and enter the operator key on the dashboard. Keep keys on the server or in the operator dashboard. Only the scene URL belongs in OBS.

## Match formats

Choose a preset or format in **Game Modes** and save before starting the broadcast. Changes to a running series can take until the next series to apply. With rotation enabled, each champion advances the format in the order below.

| Format | Objective |
| --- | --- |
| Classic Duel | Choose a side. Win three rounds to take the series. |
| Boss Battle | Type `join` to fight OMEGA together. Knock out the 5,000 HP boss in 90 seconds. Its attack power increases across three phases. A team ultimate deals four times normal damage. |
| Survival | Type `join` to clear five increasingly difficult 30-second waves. Each wave restores team health. A loss or timeout ends the run. |
| Tournament | The winners of two semifinals fight for the title. Choose a color again each round. A draw replays that matchup. |

Cooperative formats direct all viewers and gifts to blue. Type `help` for current instructions. The daily leaderboard uses UTC and grants one XP for joining a round and one per accepted combat command. Every 25 XP earns a level. Veteran and Legend titles unlock at levels 4 and 10. Titles are cosmetic and use retained history.

## Community play

Every third completed matchup in the rotation offers a challenge. The goals cycle through five participants, surviving 20 seconds and dealing 500 total damage. In cooperative modes only player-side damage counts. Toggle these challenges in **Game Modes**.

Each accepted free combat move adds one point to the crowd meter. Every 100 points activates five seconds of 50% bonus damage for both competitive teams or just the players in cooperative modes. Joins, gifts, cooldown attempts and invalid commands add nothing. Unspent points carry across rounds within the same broadcast. Pausing freezes the active timer.

## Play

| Chat command | Result |
| --- | --- |
| `blue` or `orange` | Join or switch teams each round. The first five players each add one point to automatic punch damage. |
| `attack` | Deal 18 base damage. |
| `shield` | Block incoming strikes for 1.6 seconds. |
| `heal` | Restore up to 12 HP. |
| `charge` | Add 25 team energy. |
| `ultimate` | Spend 100 team energy on a 100-damage signature attack. |
| `dance` | Celebrate between fights. |

Combat commands share a five-second player cooldown. Automatic attacks alternate, with the opening team changing each round. Seeded critical hits and dodges vary the fight. In Classic and Tournament, each fighter starts with 1,000 HP. The final ten seconds boost punch damage. A knockout ends combat immediately. The higher remaining HP wins at timeout. A tie opens up to 15 seconds of audience-controlled sudden death, ending on the first HP difference or a draw.

The scene announces one midpoint event three seconds in advance. Double Damage doubles strikes for five seconds. Meteor Shower deals 45 damage to both sides. Energy Rush doubles energy gain for five seconds. Shield Overload gives both fighters four seconds of protection.

## Operator controls

- **Live Control** runs manual or automatic rounds. Auto Play provides a 10-second lobby, a 3-second countdown, 5 seconds for results and 10 seconds for a champion. Space pauses or resumes when focus is outside a control. Escape triggers emergency stop. Reset clears the current fight and keeps previous wins. Emergency stop cancels automatic progression and the simulator.
- **Game Modes** controls session duration, scheduled breaks, rotation, damage, next round length, contrast, frame limit, bottom margin, scheduled stop, name masking and data retention. Set session minutes to zero for no duration limit. When both limits apply, the first one ends the session. The stop time uses the operator browser's local time. Hidden names are comma-separated, case-insensitive exact matches. The scene substitutes Player for these names and for handles outside the supported character set.
- **Fighters** selects the lineup and stage. **Community** shows today’s leaderboard.
- **Gifts** maps provider gift IDs to actions. Enter one ID and one move per line. Supported moves are `special` (45 base damage), `shield` (4 seconds), `ultimate` (100 base damage), `transform`, `legendary` and `celebrate`. The latter three are cosmetic. Gift actions share a three-second team cooldown. The independent Gift effects toggle controls decorative bursts. During cooldowns and outside combat gifts receive visual acknowledgements. Use the preview button to test an effect on the dashboard without affecting the scene or statistics. Map the IDs available in the provider's catalog before broadcasting.
- **Analytics** compares the latest 50 server sessions, shows the latest 20 battles and exports session totals to CSV. Use **Begin broadcast** and **End broadcast** to delimit a session. Starting play also opens a session if needed. These controls manage local recording and gameplay only. Start and stop the actual stream in your broadcast software. Rates use elapsed session time. The payout field records an operator-verified USD total for a LIVE session. Editing the total replaces the previous entry. Provider values use the provider's own units. USD per hour uses only the manually recorded payout. Import verified LIVE totals with a CSV headed `id,payoutUSD`, one session ID and nonnegative USD amount per row, up to 100 rows within 8 KiB. Any invalid ID rolls back the batch. Daily, weekly and monthly reports group sessions by UTC start time.
- **Connection** checks the event source, heartbeat, test comment, mapped gift and open scene. It shows the last processing latency, event rate, reconnects and duplicates. Confirm the scene visually on the broadcast machine.

## Connect an authorized TikTok LIVE source

Use a provider authorized for the creator account. Confirm LIVE and Gift eligibility and applicable rules before enabling gift combat. The provider or bridge must normalize its events to the schema below. Select a single input and restart the server.

- Set `LIVE_INGEST_TOKEN` to accept JSON via `POST /api/live`. Send `Authorization: Bearer <LIVE_INGEST_TOKEN>` and `Content-Type: application/json`. Retry HTTP 429 responses after a second with the same event ID.
- Set `LIVE_FEED_URL` to subscribe to a WebSocket bridge. Use WSS remotely or WS on loopback. Set `FEED_TOKEN` if the bridge requires bearer authentication. Reconnection backs off from 1 to 30 seconds.

Both options disable simulated events. LIVE gifts default to visual effects. Set `LIVE_GIFT_COMBAT=enabled` only after confirming the account is allowed to use interactive gift moves.

Send one JSON object per request or WebSocket message. Use stable public handles or pseudonyms, unique event IDs across sessions and a single stable ID per gift streak. The bridge assigns each gift to a team. Quantity and provider-reported total value are optional. A finalized streak produces at most one move.

```json
{"type":"connection","online":true}
{"type":"comment","id":"c1","user":"Nova","text":"blue"}
{"type":"comment","id":"c2","user":"Nova","text":"charge"}
{"type":"like","id":"l1","user":"Nova"}
{"type":"gift","id":"streak-1","user":"Nova","team":"blue","giftId":"small","quantity":3,"value":3,"final":true}
```

Send a positive connection event every five seconds while the upstream room is healthy. Send an offline event immediately on disconnect. The server pauses after 15 seconds without a heartbeat and resumes when the feed returns. Manual pauses and restored games require manual resumption.

### Optional provider envelope

The default `LIVE_PROVIDER=bridge` uses the objects above. With `LIVE_PROVIDER=envelope`, use the same normalized connection heartbeat and send messages like these via either transport. This is an adapter contract for your authorized bridge. It does not sign in to TikTok.

```json
{"event":"chat","data":{"msgId":"c1","uniqueId":"Nova","comment":"join"}}
{"event":"like","data":{"msgId":"l1","uniqueId":"Nova"}}
{"event":"gift","data":{"msgId":"g1","uniqueId":"Nova","team":"blue","giftId":"premium","giftType":1,"groupId":"room1-series1","repeatCount":3,"repeatEnd":true}}
```

Use string IDs. Streak gifts require numeric `giftType` 1, a stable group ID and a boolean `repeatEnd`. Only the final message counts. HTTP 503 means the feed is offline. Restore the heartbeat before retrying. Optional top-level `sentAt` in Unix milliseconds measures source delay with synchronized clocks. The dashboard also shows receipt-to-scene acknowledgement latency after two browser animation frames and the 95th percentile of up to 1,000 recent acknowledgements. This excludes upstream and streaming delay.

In test mode, **Connection** accepts 1–100 normalized JSON lines in a single request up to 8 KiB. Start a round before replay. Check the gift banner, team commands, duplicate count and scene connection. Keep a human operator present during LIVE sessions.

## Storage and recovery

Use one server process per arena. LIVE uses `arena.sqlite`, demo uses `arena-demo.sqlite` and test uses `arena-test.sqlite`. On first use, default rehearsal databases copy their own previous records from the shared file. An explicit `ARENA_DB` overrides file selection and skips this migration. Use different paths per environment. The server checkpoints combat every five seconds and at phase changes. After restart the dashboard offers to resume a recovered fight. Up to five seconds of combat since the last checkpoint can be lost. Crowd progress and gameplay totals recover from the last checkpoint. Live connection counters restart with the process. The session report survives restarts. LIVE gift IDs remain recorded across restarts for deduplication.

Session retention defaults to 90 days. Cleanup runs on startup and daily for the current mode. Session participants are counted using hashed handles. Recovery snapshots include current participant handles, so keep the database private. Session reports require operator authorization. The public scene receives display names, combat and visible gift settings. Combat and notice queues keep the latest 32 entries. Gift delivery uses separate legendary and standard rows. Each row accumulates quantities over a 1.8-second interval. Acknowledgements count individual finalized events represented in a visible row, including grouped events. They do not prove that a viewer saw a particular name or that OBS captured the frame. The first reporting scene counts once. The server retries pending items when a scene reconnects within ten seconds, capped at 4,096 pending items. Expired items remain in session accounting. Start the broadcast session before accepting gifts to record its metrics.

## Rehearsal and troubleshooting

1. Put the scene in OBS, verify the safe zones and watch the rendering check. If the scene stops updating, keep it visible and check browser-source hardware acceleration. A stalled scene attempts a reload after 15 seconds, limited to once per minute.
2. With the authorized bridge online, send `blue` followed by `attack` during a running duel. A rejected command cannot satisfy the checklist. Verify a mapped gift using the provider's authorized testing tools. Confirm the rehearsal after checking the actual capture.
3. Interrupt the source and verify the clock pauses. Reconnect and verify new commands. Recheck the checklist after a disconnect. If the server watchdog reports a stall, investigate the source and storage before pressing Start to resume.
4. End the session, download the CSV and reconcile verified totals separately. Gift quantities, finalized events, presented events and combat activations are distinct columns. Historic sessions without V6 delivery records leave those fields blank.

See [validation results](VALIDATION.md) for checks and limitations.

Use the same database environment variables as the server. Keep backups outside the web root and stop the server before restoring. Restore checks database integrity and saves a copy of the previous database alongside the target.

```sh
npm run backup -- ../arena-backup.sqlite
npm run restore -- ../arena-backup.sqlite
```

Run `npm test` for 30 accelerated days of rotation, 1,000,000 mixed events, recovery, sudden death, session accounting and local HTTP-to-WebSocket delivery. Before a public broadcast, check the scene in OBS and validate real comments, team changes, gifts and reconnection during a supervised LIVE.

For a local 1080 × 1920 burst test, build first and run `npm run test:burst`. Set `CHROMIUM` to your browser executable if it differs from `/usr/bin/chromium`. This opens an isolated in-memory server, submits 10,000 chat messages and 1,000 visual gifts, and checks for 1,000 scene acknowledgements with a p95 below 500 ms. No TikTok credentials or real gifts are involved.


Run `npm run test:browser` to check the four modes, responsive controls, interruption, recovery and scheduled intermission. Run `npm run test:endurance` for two real hours of simulated traffic with a browser at broadcast resolution. Set `SOAK_SECONDS` to shorten a smoke test. Both commands use isolated storage.
