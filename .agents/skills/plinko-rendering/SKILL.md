---
name: plinko-rendering
description: How Plinko animations are drawn, encoded and passed between processes. Use when changing the Plinko board, its animation, the plinko worker queue, or adding another queue that returns results or files to the bot.
---

# Plinko Rendering

`src/worker-queues/plinko.ts` renders in its own process, so the bot never blocks on a drop.
`src/utils/functions/plinko/render.ts` is the bot's side. Do not import `board.ts` from bot code.

## Encoding

`board.ts` draws each frame as layers over a static board. Only the areas that changed are redrawn, and
each frame is one rectangle around them, with unchanged pixels sent as the reserved `TRANSPARENT_INDEX`.
This makes a 10 ball GIF about 19% smaller, so the palette is limited to 255 colors. Animated WebP was measured at 9-14x the CPU for a similar or larger file, with no visible gain.
Each risk's board and palette are prepared once per process and reused.

Several balls share one GIF, staggered by a few frames. A playing GIF cannot be added to, as editing the
message restarts it, so all balls are chosen before rendering. Cost grows with the count: on an M-series
Mac, about 15ms and 140 KB for 1 ball, 65ms and 500 KB for 5, and 135ms and 940 KB for 10. The production
server was about 2.5-3x slower when last measured. The worker renders one job at a time.

Glows that change every frame are the largest cost in file size, as gradients compress badly. The peg
flash fades every 3 frames for this reason, which looks the same and saves a further 20-25%.

## Returning results through BullMQ

- BullMQ copies return values into the queue's event stream. Store files under a separate Redis key with
  an expiry, and return only small values.
- `QueueEvents` misses events sent before its first read, so set `lastEventId` to the current timestamp
  and create it before adding the job.
- Keep finished jobs briefly instead of using `removeOnComplete: true`, otherwise `waitUntilFinished()`
  can fail on a fast job.
- Give `QueueEvents` its own connection. The shared client's `commandTimeout` interrupts blocking reads.
