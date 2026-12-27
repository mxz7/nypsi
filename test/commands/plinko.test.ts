import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Command } from "../../src/models/Command";

const mocks = vi.hoisted(() => ({
  commands: [] as Command[],
  addBalance: vi.fn(),
  removeBalance: vi.fn(),
  getBalance: vi.fn(),
  getGambleMulti: vi.fn(),
  onCooldown: vi.fn(),
  createGame: vi.fn(),
  addXp: vi.fn(),
  dropPlinkoBall: vi.fn(),
  renderPlinkoDrop: vi.fn(),
  renderPlinkoBoard: vi.fn(),
}));

vi.mock("../../src/models/Command.js", () => ({
  Command: class {
    slashData = { addStringOption: () => this.slashData };
    run: unknown;

    constructor(public name: string) {
      mocks.commands.push(this as unknown as Command);
    }

    setRun(run: unknown) {
      this.run = run;
    }
  },
}));
vi.mock("../../src/models/EmbedBuilders.js", async () => {
  const { EmbedBuilder } = await import("discord.js");

  class CustomEmbed extends EmbedBuilder {
    constructor(_member?: unknown, text?: string) {
      super();
      if (text) this.setDescription(text);
    }

    setHeader() {
      return this;
    }

    addField(name: string, value: string) {
      return this.addFields({ name, value });
    }
  }

  class ErrorEmbed extends CustomEmbed {
    constructor(text: string) {
      super(undefined, text);
    }
  }

  return { CustomEmbed, ErrorEmbed };
});
vi.mock("../../src/init/redis.js", () => ({
  default: {
    sismember: vi.fn(async () => 0),
    get: vi.fn(async (): Promise<string> => null),
    incr: vi.fn(),
    expire: vi.fn(),
  },
}));
vi.mock("../../src/utils/discord-logs.js", () => ({ gamble: vi.fn() }));
vi.mock("../../src/utils/functions/anticheat.js", () => ({ a: vi.fn() }));
vi.mock("../../src/utils/functions/captcha.js", () => ({
  giveCaptcha: vi.fn(),
  isLockedOut: vi.fn(async () => false),
  verifyUser: vi.fn(),
}));
vi.mock("../../src/utils/functions/economy/balance.js", () => ({
  addBalance: mocks.addBalance,
  removeBalance: mocks.removeBalance,
  getBalance: mocks.getBalance,
  getGambleMulti: mocks.getGambleMulti,
  calcMaxBet: vi.fn(async () => 100_000),
  getDefaultBet: vi.fn(async () => 0),
}));
vi.mock("../../src/utils/functions/economy/events.js", () => ({ addEventProgress: vi.fn() }));
vi.mock("../../src/utils/functions/economy/guilds.js", () => ({
  addToGuildXP: vi.fn(),
  getGuildName: vi.fn(),
}));
vi.mock("../../src/utils/functions/economy/stats.js", () => ({ createGame: mocks.createGame }));
vi.mock("../../src/utils/functions/economy/utils.js", () => ({
  createUser: vi.fn(),
  userExists: vi.fn(async () => true),
  formatBet: vi.fn(async (bet: string) => parseInt(bet) || null),
}));
vi.mock("../../src/utils/functions/economy/xp.js", () => ({
  addXp: mocks.addXp,
  calcEarnedGambleXp: vi.fn(async () => 5),
}));
vi.mock("../../src/utils/functions/guilds/utils.js", () => ({ getPrefix: async () => ["$"] }));
vi.mock("../../src/utils/functions/plinko/render.js", () => ({
  renderPlinkoDrop: mocks.renderPlinkoDrop,
  renderPlinkoBoard: mocks.renderPlinkoBoard,
}));
vi.mock("../../src/utils/functions/plinko/game.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/utils/functions/plinko/game")>()),
  dropPlinkoBall: mocks.dropPlinkoBall,
}));
vi.mock("../../src/utils/functions/sleep.js", () => ({ default: vi.fn(async () => {}) }));
vi.mock("../../src/utils/functions/users/admin.js", () => ({ hasAdminPermission: vi.fn() }));
vi.mock("../../src/utils/functions/users/commands.js", () => ({ recentCommands: new Map() }));
vi.mock("../../src/utils/handlers/commandhandler.js", () => ({ addHourlyCommand: vi.fn() }));
vi.mock("../../src/utils/handlers/cooldownhandler.js", () => ({
  addCooldown: vi.fn(),
  onCooldown: mocks.onCooldown,
  getResponse: vi.fn(async () => ({ respond: true, embed: {} })),
}));
vi.mock("../../src/utils/logger.js", () => ({
  getTimestamp: vi.fn(),
  logger: { info: vi.fn(), error: vi.fn() },
}));

await import("../../src/commands/plinko");

const message = {
  author: { id: "1", username: "max", avatarURL: (): string => undefined },
  member: { id: "1" },
  guild: { id: "2" },
  guildId: "2",
  channelId: "3",
  client: { cluster: { id: 0 } },
};

function createResponse(clicks: string[]) {
  const interactions = clicks.map((customId) => {
    const interaction = {
      customId,
      deferred: false,
      replied: false,
      update: vi.fn(async (_data: Record<string, any>) => {
        interaction.replied = true;
      }),
      deferUpdate: vi.fn(async () => {
        interaction.deferred = true;
      }),
      editReply: vi.fn(async (_data: Record<string, any>) => {}),
    };

    return interaction;
  });
  const queue = [...interactions];

  const response = {
    edit: vi.fn(async (_data: Record<string, any>): Promise<unknown> => response),
    awaitMessageComponent: vi.fn(async () => {
      if (queue.length === 0) throw new Error("time");
      return queue.shift();
    }),
  };

  return { response, interactions };
}

function run(args: string[], send: unknown) {
  return (mocks.commands[0].run as unknown as (...args: unknown[]) => Promise<void>)(
    message,
    send,
    args,
  );
}

async function play(args: string[], clicks: string[] = []) {
  const { response, interactions } = createResponse(clicks);
  const send = vi.fn(async (_data: Record<string, any>) => response);

  await run(args, send);

  return { send, response, interactions };
}

function getDisabled(components: any[]) {
  return components.flatMap((row) =>
    row.toJSON().components.map((button: { disabled: boolean }) => button.disabled),
  );
}

function getLabels(components: any[]) {
  return components.flatMap((row) =>
    row.toJSON().components.map((button: { label: string }) => button.label),
  );
}

describe("plinko", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getBalance.mockResolvedValue(100_000);
    mocks.getGambleMulti.mockResolvedValue({ multi: 0.4 });
    mocks.onCooldown.mockResolvedValue(false);
    mocks.createGame.mockResolvedValue("abc");
    mocks.renderPlinkoBoard.mockResolvedValue(Buffer.from("preview"));
    mocks.dropPlinkoBall.mockReturnValue({ path: [], payout: 2.5 });
    mocks.renderPlinkoDrop.mockResolvedValue({
      animation: Buffer.from("gif"),
      still: Buffer.from("png"),
      duration: 1,
    });
  });

  test("shows a preview without playing until drop is pressed", async () => {
    const { send, response } = await play(["1000", "low"]);

    const preview = send.mock.calls[0][0];

    expect(preview.files).toEqual([{ attachment: Buffer.from("preview"), name: "plinko.png" }]);
    expect(getLabels(preview.components)).toEqual(["drop", "balls: 1", "risk: low"]);

    expect(mocks.dropPlinkoBall).not.toHaveBeenCalled();
    expect(mocks.addBalance).not.toHaveBeenCalled();
    expect(mocks.removeBalance).not.toHaveBeenCalled();

    expect(response.edit).toHaveBeenCalledOnce();
    expect(getDisabled(response.edit.mock.calls[0][0].components)).toEqual([true, true, true]);
  });

  test("pays wins with the gamble multiplier on the whole payout", async () => {
    await play(["1000", "high"], ["plinko-drop"]);

    expect(mocks.dropPlinkoBall).toHaveBeenCalledWith("high", false);
    expect(mocks.addBalance).toHaveBeenCalledExactlyOnceWith(message.member, 2500);
    expect(mocks.removeBalance).not.toHaveBeenCalled();
    expect(mocks.createGame).toHaveBeenCalledWith(
      expect.objectContaining({ result: "win", earned: 3500, xp: 5 }),
    );
  });

  test("swaps the animation for a still when the result shows", async () => {
    const { interactions } = await play(["1000"], ["plinko-drop"]);

    const playing = interactions[0].update.mock.calls[0][0];
    const result = interactions[0].editReply.mock.calls[0][0];

    expect(interactions[0].deferUpdate).not.toHaveBeenCalled();

    expect(playing.attachments).toEqual([]);
    expect(getLabels(playing.components)).toEqual(["drop", "balls: 1", "risk: medium"]);
    expect(getDisabled(playing.components)).toEqual([true, true, true]);
    expect(playing.files[0].name).toBe("plinko.gif");
    expect(result.files).toEqual([{ attachment: Buffer.from("png"), name: "plinko.png" }]);
    expect(result.attachments).toEqual([]);
    expect(result.embeds[0].data.image.url).toBe("attachment://plinko.png");
    expect(getLabels(result.components)).toEqual(["drop", "balls: 1", "risk: medium"]);
    expect(getDisabled(result.components)).toEqual([false, false, false]);
  });

  test("defers when preparing the drop is slow", async () => {
    vi.useFakeTimers();

    try {
      mocks.renderPlinkoDrop.mockImplementation(async () => {
        await vi.advanceTimersByTimeAsync(2000);
        return { animation: Buffer.from("gif"), still: Buffer.from("png"), duration: 1 };
      });

      const { interactions } = await play(["1000"], ["plinko-drop"]);

      expect(interactions[0].deferUpdate).toHaveBeenCalledOnce();
      expect(interactions[0].update).not.toHaveBeenCalled();
      expect(interactions[0].editReply.mock.calls.map(([data]) => data.files[0].name)).toEqual([
        "plinko.gif",
        "plinko.png",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("edits the message when the interaction cannot be answered", async () => {
    const { response, interactions } = createResponse(["plinko-drop"]);
    interactions[0].update.mockRejectedValue(new Error("unknown interaction"));

    await run(
      ["1000"],
      vi.fn(async () => response),
    );

    expect(response.edit.mock.calls[0][0].files[0].name).toBe("plinko.gif");
  });

  test("splits the bet between the balls and records one game", async () => {
    mocks.dropPlinkoBall
      .mockReturnValueOnce({ path: [true], payout: 1.5 })
      .mockReturnValueOnce({ path: [false], payout: 0.5 })
      .mockReturnValueOnce({ path: [true], payout: 3 });

    const { send, interactions } = await play(["x3", "3000"], ["plinko-drop"]);

    expect(getLabels(send.mock.calls[0][0].components)).toContain("balls: 3");
    expect(mocks.renderPlinkoDrop).toHaveBeenCalledWith([[true], [false], [true]], "medium");
    expect(mocks.addBalance).toHaveBeenCalledExactlyOnceWith(message.member, 3800);
    expect(mocks.createGame).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        bet: 3000,
        result: "win",
        earned: 6800,
        outcome: "**risk** medium\n**balls** 3\n**landed on** `1.5x` `0.5x` `3x`",
      }),
    );
    expect(interactions[0].editReply.mock.calls[0][0].embeds[0].data.description).toBe(
      "**bet** $3,000\n**risk** medium\n**balls** 3\n\n**returned** $6,800\n+**40%** bonus",
    );
  });

  test("loses when winning balls do not cover the bet", async () => {
    mocks.dropPlinkoBall
      .mockReturnValueOnce({ path: [], payout: 1.5 })
      .mockReturnValue({ path: [], payout: 0.3 });

    await play(["3000", "x3"], ["plinko-drop"]);

    expect(mocks.removeBalance).toHaveBeenCalledExactlyOnceWith(message.member, 300);
    expect(mocks.createGame).toHaveBeenCalledWith(
      expect.objectContaining({ result: "lose", earned: 2700, xp: 0 }),
    );
  });

  test("draws when the bet is returned exactly", async () => {
    mocks.getGambleMulti.mockResolvedValue({ multi: 0 });
    mocks.dropPlinkoBall
      .mockReturnValueOnce({ path: [], payout: 3 })
      .mockReturnValue({ path: [], payout: 0.5 });

    await play(["1000", "x5"], ["plinko-drop"]);

    expect(mocks.addBalance).not.toHaveBeenCalled();
    expect(mocks.removeBalance).not.toHaveBeenCalled();
    expect(mocks.createGame).toHaveBeenCalledWith(
      expect.objectContaining({ result: "draw", earned: 1000, xp: 0 }),
    );
  });

  test("changes the ball count for the next drop", async () => {
    const { interactions } = await play(["1000"], ["plinko-balls", "plinko-drop"]);

    expect(getLabels(interactions[0].update.mock.calls[0][0].components)).toContain("balls: 3");
    expect(mocks.dropPlinkoBall).toHaveBeenCalledTimes(3);
  });

  test("only takes the unreturned part of a losing bet", async () => {
    mocks.dropPlinkoBall.mockReturnValue({ path: [], payout: 0.7 });

    await play(["1000"], ["plinko-drop"]);

    expect(mocks.removeBalance).toHaveBeenCalledExactlyOnceWith(message.member, 300);
    expect(mocks.addBalance).not.toHaveBeenCalled();
    expect(mocks.getGambleMulti).not.toHaveBeenCalled();
    expect(mocks.createGame).toHaveBeenCalledWith(
      expect.objectContaining({ result: "lose", earned: 700, xp: 0 }),
    );
  });

  test.each([
    [0.7, "**returned** $700"],
    [2.5, "**returned** $3,500\n+**40%** bonus"],
  ])("shows the amount returned at %fx without a result colour", async (payout, expected) => {
    mocks.dropPlinkoBall.mockReturnValue({ path: [], payout });

    const { interactions } = await play(["1000"], ["plinko-drop"]);

    const embed = interactions[0].editReply.mock.calls[0][0].embeds[0].data;

    expect(embed.description.endsWith(`\n\n${expected}`)).toBe(true);
    expect(embed.color).toBeUndefined();
  });

  test("previews a risk change and uses it for the next drop", async () => {
    const { interactions } = await play(["1000"], ["plinko-risk", "plinko-drop"]);

    const preview = interactions[0].update.mock.calls[0][0];

    expect(getLabels(preview.components)).toEqual(["drop", "balls: 1", "risk: high"]);
    expect(preview.embeds[0].data.description).toContain("**risk** high");
    expect(mocks.renderPlinkoBoard.mock.calls).toEqual([["medium"], ["high"]]);
    expect(mocks.dropPlinkoBall.mock.calls).toEqual([["high", false]]);
  });

  test("drops again during the cooldown for half the xp", async () => {
    mocks.onCooldown.mockResolvedValueOnce(false).mockResolvedValue(true);

    await play(["1000"], ["plinko-drop", "plinko-drop"]);

    expect(mocks.createGame.mock.calls.map(([game]) => game.xp)).toEqual([5, 2]);
    expect(mocks.addXp.mock.calls.map(([, xp]) => xp)).toEqual([5, 2]);
  });

  test("disables the buttons when the next bet is unaffordable", async () => {
    mocks.getBalance.mockResolvedValueOnce(1000).mockResolvedValueOnce(1000).mockResolvedValue(300);

    const { interactions } = await play(["1000"], ["plinko-drop", "plinko-drop"]);

    expect(mocks.dropPlinkoBall).toHaveBeenCalledOnce();
    expect(getDisabled(interactions[0].editReply.mock.calls.at(-1)[0].components)).toEqual([
      true,
      true,
      true,
    ]);
  });

  test("takes nothing when the balance was spent before dropping", async () => {
    mocks.getBalance.mockResolvedValueOnce(1000).mockResolvedValue(500);

    const { interactions } = await play(["1000"], ["plinko-drop"]);

    expect(interactions[0].update.mock.calls.at(-1)[0].embeds[0].data.description).toContain(
      "cannot afford",
    );
    expect(mocks.addBalance).not.toHaveBeenCalled();
    expect(mocks.removeBalance).not.toHaveBeenCalled();
  });

  test("takes nothing when rendering fails", async () => {
    mocks.renderPlinkoDrop.mockRejectedValue(new Error("worker stopped"));

    const { send } = await play(["1000"], ["plinko-drop"]);

    expect(send.mock.calls.at(-1)[0].embeds[0].data.description).toContain("an error occurred");
    expect(mocks.addBalance).not.toHaveBeenCalled();
    expect(mocks.removeBalance).not.toHaveBeenCalled();
  });

  test.each([
    ["150000", "max bet"],
    ["nonsense", "invalid bet"],
    ["300000", "cannot afford"],
  ])("rejects a bet of %s", async (bet, error) => {
    mocks.getBalance.mockResolvedValue(200_000);

    const { send } = await play([bet]);

    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0].embeds[0].data.description).toContain(error);
  });
});
