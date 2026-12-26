import { Worker } from "bullmq";
import Redis from "ioredis";
import "dotenv/config";
import { PlinkoJobData, PlinkoJobResult } from "../types/workers/plinko";
import Constants from "../utils/Constants";
import { renderPlinko, renderPlinkoPreview } from "../utils/functions/plinko/board";
import { PLINKO_PAYOUTS } from "../utils/functions/plinko/payouts";
import { logger, setClusterId } from "../utils/logger";

process.title = "nypsi: worker-plinko";

setClusterId("worker-plinko");

const connection = new Redis({ maxRetriesPerRequest: null });

const worker = new Worker<PlinkoJobData, PlinkoJobResult>(
  "plinko",
  async (job) => {
    const { data } = job;

    let images: Record<string, Buffer>;
    let duration = 0;

    if (data.type === "preview") {
      images = { still: await renderPlinkoPreview(data.payouts) };
    } else {
      const render = await renderPlinko(data.paths, data.payouts);

      images = { still: render.still, animation: render.animation };
      duration = render.duration;
    }

    // Returned values are copied into the queue's event history, so images are stored separately
    const key = `${Constants.redis.nypsi.PLINKO_RENDER}:${job.id}`;

    await connection.multi().hset(key, images).expire(key, 60).exec();

    return { duration };
  },
  {
    connection,
    concurrency: 1,
  },
);

worker.on("paused", () => {
  logger.info("queue paused");
});

worker.on("resumed", () => {
  logger.info("queue resumed");
});

worker.on("error", (err) => {
  logger.error("queue error", {
    name: err.name,
    message: err.message,
    stack: err.stack,
  });
});

worker.on("stalled", (jobId) => {
  logger.warn(`job stalled: ${jobId}`);
});

worker.on("completed", (job) => {
  logger.debug(`plinko: job completed: ${job.id} in ${job.finishedOn - job.processedOn}ms`);
});

worker.on("failed", (job, err) => {
  logger.error(`plinko: job failed: ${job?.id}`, {
    name: err.name,
    message: err.message,
    stack: err.stack,
  });
});

// Prepares the boards now so the first games don't have to wait for them
Promise.all(Object.values(PLINKO_PAYOUTS).map(renderPlinkoPreview))
  .then(() => logger.info("online"))
  .catch((error: unknown) => logger.error("plinko: failed to prepare boards", { error }));
