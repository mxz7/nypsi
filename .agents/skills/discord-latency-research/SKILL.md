---
name: discord-latency-research
description: Compare Nypsi Discord response latency across temporary hosts, including the ping command, server timings, and perceived response time from recordings.
---

# Discord latency research

- `src/commands/ping.ts` measures five Redis operations, five PostgreSQL operations, and a Discord message send. It sends `pong` first, then edits the message to add diagnostics. Its displayed bot-message latency excludes the final edit, incoming gateway delivery, and Discord client rendering. Measure first visible reply and completed diagnostics separately.
- The development bot supports the `£` prefix in `src/events/message.ts`. Verify the authenticated bot identity before starting a deployment; run only one instance when comparing hosts with the same token.
- Use identical compiled files, dependency locks, runtime versions, channel, and command account across hosts. Hash instrumented output files to verify parity. Keep temporary instrumentation and results outside production source, such as ignored `out/` artifacts or remote test copies.
- Fresh local PostgreSQL and Redis are sufficient for ping diagnostics. Override the copied environment's database URLs and Redis host before running setup, and protect copied secrets. Use the existing Prisma schema on the disposable database without creating migrations.
- Nypsi's entrypoint uses two clusters by default. A small test bot can use one cluster and one shard on both hosts. Check memory pressure before sampling: full type-aware lint and compilation can exhaust small VMs. A build from the same source on a larger machine can be transferred as JavaScript while installing platform-native dependencies on each target.
- Background tasks start in both `src/index.ts` and `src/models/Client.ts`. `loadJobs(manager)` occurs in a reload handler and at boot; replacing only its first textual occurrence does not disable boot scheduling. If isolating jobs, verify runtime logs and apply the same configuration to every host.
- Verify direct API and gateway connectivity before testing an IPv6-only host. Check actual DNS answers and IPv4 routing; an IPv6 SSH connection alone does not establish Discord connectivity. A relay changes the measured network path and should be reported separately.
- Keep a cold run separate, warm the gateway enough to obtain heartbeat latency, record multiple paced commands, and retain outliers and rate-limit events. Use monotonic clocks for elapsed server timings; synchronize wall clocks before comparing incoming Discord timestamps.
- Record the Discord window and verify it contains the actual channel, including when other apps overlap. Measure the input clearing or optimistic command appearing through first reply and full diagnostics. If using OCR, caret blinking can cause false input-text disappearances; identify the newly appended pending command and distinguish its reply from older embeds.
- Preserve raw timings, event timestamps, recordings, clock status, hardware details, and code hashes. Report sample counts, video timing resolution, medians, tails, and limitations such as sequential regions or different VM sizes. Stop test processes when measurements are complete and download evidence before a disposable host is destroyed.
