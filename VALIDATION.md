# Robot Arena V6 release checks

The checks below used Node.js 24 and headless Chromium on Linux. All participants, provider events and gifts were simulated.

| Check | Result |
| --- | --- |
| TypeScript and production build | Passed |
| Automated tests | 22 passed, including 30 simulated days with 1 million mixed events |
| Dashboard | Passed at 320, 390, 768 and 1440 CSS pixels |
| Gameplay | All four modes, simultaneous gift rows, duplicate streak handling, connection loss, restart recovery and scheduled intermission passed |
| HTTP to visible scene | 10,000 comments and 1,000 finalized gift events at 1080 × 1920. 1,000 acknowledgements, zero expired and zero combat activations in visual-only mode |
| Local acknowledgement times | Median 70 ms, p95 150 ms. Target below 500 ms at p95 |
| Storage | V5 migration preserved the test payout. Offline V6 backup and restore passed SQLite integrity checks and retained the test quantity of four |
| Endurance | A development run reached 64 minutes, 56 battles and 296 gift units with zero recorded errors or expirations. Median sampled frame rate was 29 FPS. The environment stopped before the two-hour target |

The gift test measures the time from local server receipt to the first browser scene reporting an individual or grouped presentation. It excludes upstream provider delay, encoding, distribution and playback. The aggregate count does not mean each sender appeared individually. Repeated chat commands are subject to cooldowns.

Run the commands in [README.md](README.md) to reproduce these checks. A supervised OBS capture with the creator's authorized TikTok LIVE source is still required. Verify device performance, account eligibility, actual gift IDs and reconnect behavior before using real gifts. No revenue was generated or estimated by these tests.
