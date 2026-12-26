---
name: plinko-rendering
description: How Plinko animations are drawn, encoded and passed between processes. Use when changing the Plinko board, its animation, the plinko worker queue, or adding another queue that returns results or files to the bot.
---

# Plinko Rendering

`src/worker-queues/plinko.ts` renders in its own process, so the bot never blocks on a drop.
`src/utils/functions/plinko/render.ts` is the bot's side. Do not import `board.ts` from bot code.

## Encoding

`board.ts` draws each frame as layers over a static board, and `gif.ts` encodes only the rectangle that
changed. Animated WebP was measured at 9-14x the CPU for a similar or larger file, with no visible gain.
Each risk's board and palette are prepared once per process and reused.

Several balls share one GIF, staggered by a few frames. A playing GIF cannot be added to, as editing the
message restarts it, so all balls are chosen before rendering. The changed rectangle covers every moving
ball, so cost grows with the count: on the production server, about 45ms and 180 KB for 1 ball,
195ms and 750 KB for 5, and 400ms and 1.5 MB for 10. An M-series Mac is about 2.5-3x faster. The worker
renders one job at a time.

## Returning results through BullMQ

- BullMQ copies return values into the queue's event stream. Store files under a separate Redis key with
  an expiry, and return only small values.
- `QueueEvents` misses events sent before its first read, so set `lastEventId` to the current timestamp
  and create it before adding the job.
- Keep finished jobs briefly instead of using `removeOnComplete: true`, otherwise `waitUntilFinished()`
  can fail on a fast job.
- Give `QueueEvents` its own connection. The shared client's `commandTimeout` interrupts blocking reads.
