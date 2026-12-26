import { QueueEvents } from "bullmq";
import Redis from "ioredis";
import redis from "../../../init/redis";
import { PlinkoJobData } from "../../../types/workers/plinko";
import Constants from "../../Constants";
import { plinkoQueue } from "../../queues/queues";
import type { PlinkoRender } from "./board";
import { PLINKO_PAYOUTS, PlinkoRisk } from "./payouts";

const RENDER_TIMEOUT = 10_000;

const previews = new Map<PlinkoRisk, Buffer>();
let events: QueueEvents;

function getEvents() {
  // The shared connection's command timeout would interrupt the blocking reads used for events
  events ??= new QueueEvents("plinko", {
    connection: new Redis({
      host: process.env.REDIS_HOST || "127.0.0.1",
      maxRetriesPerRequest: null,
    }),
    // event ids are timestamps, and by default events sent before the first read are missed
    lastEventId: `${Date.now()}-0`,
  });

  return events;
}

async function runJob(data: PlinkoJobData): Promise<PlinkoRender> {
  const queueEvents = getEvents();

  const job = await plinkoQueue.add(data.type, data);
  const { duration } = await job.waitUntilFinished(queueEvents, RENDER_TIMEOUT);

  const key = `${Constants.redis.nypsi.PLINKO_RENDER}:${job.id}`;
  const { animation, still } = await redis.hgetallBuffer(key);

  if (!still) throw new Error(`plinko render ${job.id} has expired`);

  redis.del(key).catch(() => {});

  return { animation, still, duration };
}

/** Renders a drop of one or more balls in the plinko worker */
export function renderPlinkoDrop(paths: boolean[][], risk: PlinkoRisk): Promise<PlinkoRender> {
  return runJob({ type: "drop", paths, payouts: PLINKO_PAYOUTS[risk] });
}

/** Returns the board before a ball is dropped, rendering each risk once */
export async function renderPlinkoBoard(risk: PlinkoRisk): Promise<Buffer> {
  if (!previews.has(risk)) {
    const { still } = await runJob({ type: "preview", payouts: PLINKO_PAYOUTS[risk] });

    previews.set(risk, still);
  }

  return previews.get(risk);
}
