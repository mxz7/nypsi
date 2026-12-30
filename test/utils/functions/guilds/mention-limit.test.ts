import ms from "ms";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { loggerWarn } = vi.hoisted(() => ({ loggerWarn: vi.fn() }));

vi.mock("../../../../src/utils/logger", () => ({ logger: { warn: loggerWarn } }));

type MentionLimit = typeof import("../../../../src/utils/functions/guilds/mention-limit");

let limit: MentionLimit;

function consume(count: number, guildId = "guild") {
  let accepted = 0;

  for (let i = 0; i < count; i++) {
    if (limit.consumeBroadcastMention(guildId)) accepted++;
  }

  return accepted;
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  limit = await import("../../../../src/utils/functions/guilds/mention-limit");
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("consumeBroadcastMention", () => {
  test("drops mentions over the minute limit until the next minute", () => {
    expect(consume(500)).toBe(limit.MENTION_MINUTE_LIMIT);

    vi.advanceTimersByTime(ms("1 minute") - 1);
    expect(consume(1)).toBe(0);

    vi.advanceTimersByTime(1);
    expect(consume(500)).toBe(limit.MENTION_MINUTE_LIMIT);
  });

  test("drops mentions over the hour limit until the next hour", () => {
    let accepted = 0;

    for (let minute = 0; minute < 60; minute++) {
      accepted += consume(limit.MENTION_MINUTE_LIMIT);
      vi.advanceTimersByTime(ms("1 minute"));
    }

    expect(accepted).toBe(limit.MENTION_HOUR_LIMIT);
    expect(consume(1)).toBe(1);
  });

  test("limits each guild separately", () => {
    consume(500, "raided");

    expect(consume(1, "raided")).toBe(0);
    expect(consume(1, "other")).toBe(1);
  });

  test("warns once per guild each hour", () => {
    consume(500);
    vi.advanceTimersByTime(ms("1 minute"));
    consume(500);
    expect(loggerWarn).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(ms("1 hour"));
    consume(500);
    expect(loggerWarn).toHaveBeenCalledTimes(2);
  });
});
