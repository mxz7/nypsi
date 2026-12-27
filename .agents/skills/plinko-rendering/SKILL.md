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
This makes a 10 ball GIF about 19% smaller, so the palette is limited to 255 colors. Other formats were
measured against it on 1 and 10 balls. Animated WebP is 9-24% smaller at quality 80 for 4-15x the CPU, and
APNG is larger. Animated AVIF is 45-70% smaller for 6-30x the CPU, but sharp cannot write it and Discord's
proxy converts AVIF to WebP. Discord does not autoplay MP4.
Each risk's board and palette are prepared once per process and reused.

Several balls share one GIF, staggered by a few frames. A playing GIF cannot be added to, as editing the
message restarts it, so all balls are chosen before rendering. Drops of more
than 10 balls release them twice as fast, so 20 take about as long to watch as 10. Render time grows with
the count: on the production server, about 40ms and 130 KB for 1 ball, 340ms and 1 MB for 10, and 560ms and
1.7 MB for 20. An M-series Mac is about 2.5x faster. The worker renders one job at a time.

Balls cycle through `BALL_COLORS`, and `createPalette` must sample every color, as all frames share one
palette. The ball count under each slot replaces the list of payouts in the result embed.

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
