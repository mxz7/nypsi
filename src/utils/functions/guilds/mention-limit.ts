import ms from "ms";
import { logger } from "../../logger";

export const MENTION_MINUTE_LIMIT = 60;
export const MENTION_HOUR_LIMIT = 200;

interface MentionWindow {
  minuteStart: number;
  minuteCount: number;
  hourStart: number;
  hourCount: number;
  warned: boolean;
}

const windows = new Map<string, MentionWindow>();

setInterval(() => {
  const now = Date.now();

  for (const [guildId, window] of windows) {
    if (now - window.hourStart >= ms("1 hour")) windows.delete(guildId);
  }
}, ms("1 hour"));

/**
 * counts an @everyone, @here or role mention towards the guild's limits
 *
 * @returns false if the guild has reached a limit and the mention should not be tracked
 */
export function consumeBroadcastMention(guildId: string): boolean {
  const now = Date.now();

  let window = windows.get(guildId);

  if (!window || now - window.hourStart >= ms("1 hour")) {
    window = { minuteStart: now, minuteCount: 0, hourStart: now, hourCount: 0, warned: false };
    windows.set(guildId, window);
  }

  if (now - window.minuteStart >= ms("1 minute")) {
    window.minuteStart = now;
    window.minuteCount = 0;
  }

  if (window.minuteCount >= MENTION_MINUTE_LIMIT || window.hourCount >= MENTION_HOUR_LIMIT) {
    if (!window.warned) {
      window.warned = true;

      logger.warn(`mentions: broadcast mention limit reached in ${guildId}`, {
        guildId,
        minuteCount: window.minuteCount,
        hourCount: window.hourCount,
      });
    }

    return false;
  }

  window.minuteCount++;
  window.hourCount++;

  return true;
}
