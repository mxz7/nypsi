import { beforeEach, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  waitUntilFinished: vi.fn(),
  hgetallBuffer: vi.fn(),
  del: vi.fn(async () => 1),
}));

vi.mock("bullmq", () => ({ QueueEvents: class {} }));
vi.mock("ioredis", () => ({ default: class {} }));
vi.mock("../../../../src/init/redis", () => ({
  default: { hgetallBuffer: mocks.hgetallBuffer, del: mocks.del },
}));
vi.mock("../../../../src/utils/queues/queues", () => ({ plinkoQueue: { add: mocks.add } }));

import { renderPlinkoBoard, renderPlinkoDrop } from "../../../../src/utils/functions/plinko/render";

const still = Buffer.from("still");
const animation = Buffer.from("animation");

beforeEach(() => {
  vi.clearAllMocks();

  mocks.add.mockResolvedValue({ id: "5", waitUntilFinished: mocks.waitUntilFinished });
  mocks.waitUntilFinished.mockResolvedValue({ duration: 2520 });
  mocks.hgetallBuffer.mockResolvedValue({ still, animation });
});

test("collects a drop's images and removes them from redis", async () => {
  await expect(renderPlinkoDrop([[true]], "low")).resolves.toEqual({
    animation,
    still,
    duration: 2520,
  });

  expect(mocks.hgetallBuffer).toHaveBeenCalledWith("nypsi:plinko:render:5");
  expect(mocks.del).toHaveBeenCalledWith("nypsi:plinko:render:5");
});

test("rejects when the images have expired", async () => {
  mocks.hgetallBuffer.mockResolvedValue({});

  await expect(renderPlinkoDrop([[true]], "low")).rejects.toThrow("expired");
});

test("renders each preview once", async () => {
  await renderPlinkoBoard("low");
  await renderPlinkoBoard("low");
  await renderPlinkoBoard("high");

  expect(mocks.add).toHaveBeenCalledTimes(2);
});
