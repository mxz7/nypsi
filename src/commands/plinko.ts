import { flavors } from "@catppuccin/palette";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ColorResolvable,
  CommandInteraction,
  Interaction,
  InteractionUpdateOptions,
  Message,
  MessageActionRowComponentBuilder,
  MessageEditOptions,
  MessageFlags,
  WebhookClient,
} from "discord.js";
import redis from "../init/redis.js";
import { NypsiClient } from "../models/Client.js";
import { Command, NypsiCommandInteraction, NypsiMessage, SendMessage } from "../models/Command.js";
import { CustomEmbed, ErrorEmbed } from "../models/EmbedBuilders.js";
import Constants from "../utils/Constants.js";
import { gamble } from "../utils/discord-logs.js";
import { a } from "../utils/functions/anticheat.js";
import { giveCaptcha, isLockedOut, verifyUser } from "../utils/functions/captcha.js";
import {
  addBalance,
  calcMaxBet,
  getBalance,
  getDefaultBet,
  getGambleMulti,
  removeBalance,
} from "../utils/functions/economy/balance.js";
import { addEventProgress } from "../utils/functions/economy/events.js";
import { addToGuildXP, getGuildName } from "../utils/functions/economy/guilds.js";
import { createGame } from "../utils/functions/economy/stats.js";
import {
  createUser,
  formatBet,
  renderGambleScreen,
  userExists,
} from "../utils/functions/economy/utils.js";
import { addXp, calcEarnedGambleXp } from "../utils/functions/economy/xp.js";
import { getPrefix } from "../utils/functions/guilds/utils.js";
import {
  calculatePlinkoReturn,
  dropPlinkoBall,
  getNextPlinkoBalls,
  getNextPlinkoRisk,
  parsePlinkoBalls,
  parsePlinkoRisk,
  PLINKO_BALLS,
  PLINKO_RISKS,
} from "../utils/functions/plinko/game.js";
import { PLINKO_PAYOUTS, PlinkoRisk } from "../utils/functions/plinko/payouts.js";
import { renderPlinkoBoard, renderPlinkoDrop } from "../utils/functions/plinko/render.js";
import { percentChance } from "../utils/functions/random.js";
import sleep from "../utils/functions/sleep.js";
import { escapeFormattingCharacters, pluralize } from "../utils/functions/string.js";
import { hasAdminPermission } from "../utils/functions/users/admin.js";
import { recentCommands } from "../utils/functions/users/commands.js";
import { addHourlyCommand } from "../utils/handlers/commandhandler.js";
import { addCooldown, getResponse, onCooldown } from "../utils/handlers/cooldownhandler.js";
import { getTimestamp, logger } from "../utils/logger.js";

type PlinkoMessage = NypsiMessage | (NypsiCommandInteraction & CommandInteraction);

const LOAD_DELAY = 500;
const BUTTON_TIME = 30_000;
const DEFER_DELAY = 2000;
const REPLAY_XP_MULTIPLIER = 0.5;

const RESULT_COLORS = {
  win: Constants.EMBED_SUCCESS_COLOR,
  lose: Constants.EMBED_FAIL_COLOR,
  draw: flavors.macchiato.colors.yellow.hex as ColorResolvable,
};

interface PlinkoOptions {
  risk: PlinkoRisk;
  balls: number;
}

type Reply = (data: InteractionUpdateOptions & MessageEditOptions) => Promise<unknown>;

const cmd = new Command("plinko", "drop balls and see where they land", "money");

cmd.slashEnabled = true;
cmd.slashData
  .addStringOption((option) =>
    option.setName("bet").setDescription("how much would you like to bet").setRequired(false),
  )
  .addStringOption((option) =>
    option
      .setName("risk")
      .setDescription("higher risk has bigger wins and bigger losses")
      .setRequired(false)
      .setChoices(...PLINKO_RISKS.map((risk) => ({ name: risk, value: risk }))),
  )
  .addStringOption((option) =>
    option
      .setName("balls")
      .setDescription("your bet is split between the balls")
      .setRequired(false)
      .setChoices(
        ...PLINKO_BALLS.map((balls) => ({
          name: `${balls} ${pluralize("ball", balls)}`,
          value: `x${balls}`,
        })),
      ),
  );

async function run(message: PlinkoMessage, send: SendMessage, args: string[]) {
  if (await onCooldown(cmd.name, message.member)) {
    const res = await getResponse(cmd.name, message.member);

    if (res.respond) send({ embeds: [res.embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (!(await userExists(message.member))) await createUser(message.member);

  const risk = args.map(parsePlinkoRisk).find(Boolean) ?? "medium";
  const balls = args.map(parsePlinkoBalls).find(Boolean) ?? 1;
  const betArgument =
    args.find((arg) => arg && !parsePlinkoRisk(arg) && !parsePlinkoBalls(arg)) ?? "";

  if (
    betArgument.toLowerCase() === "odds" ||
    (!betArgument && !(await getDefaultBet(message.member)))
  ) {
    const prefix = (await getPrefix(message.guild))[0];

    const embed = new CustomEmbed(message.member)
      .setHeader("plinko help")
      .addField(
        "usage",
        `${prefix}plinko <bet> (low/medium/high) (${PLINKO_BALLS.map((i) => `x${i}`).join("/")})\n${prefix}plinko odds`,
      )
      .addField(
        "payouts",
        PLINKO_RISKS.map((i) => `**${i}** ${formatPayouts(PLINKO_PAYOUTS[i])}`).join("\n"),
      )
      .addField(
        "help",
        "the ball has an even chance of going left or right at every peg, risk only changes the payouts\n\nwhen dropping multiple balls, your bet is split evenly between them",
      );

    return send({ embeds: [embed] });
  }

  return openGame(message, send, betArgument, { risk, balls }).catch((error: unknown) => {
    logger.error(`plinko: ${message.author.id} game failed`, { error });

    return send({
      embeds: [new ErrorEmbed("an error occurred while running - join support server")],
    });
  });
}

cmd.setRun(run);

module.exports = cmd;

async function openGame(
  message: PlinkoMessage,
  send: SendMessage,
  betArgument: string,
  options: PlinkoOptions,
) {
  recentCommands.set(message.author.id, Date.now());

  const initial = await getBet(message, betArgument);

  if (initial.error) return send({ embeds: [new ErrorEmbed(initial.error)] });

  await addCooldown(cmd.name, message.member, 10);

  const msg = await send(await createPreview(message, initial.bet, options));

  let { bet } = initial;
  let isReplay = false;

  while (true) {
    const interaction = (await msg
      .awaitMessageComponent({
        filter: (i: Interaction) => i.user.id === message.author.id,
        time: BUTTON_TIME,
      })
      .catch((): null => null)) as ButtonInteraction | null;

    if (!interaction) {
      return msg.edit({ components: [createButtons(options, true)] }).catch(() => {});
    }

    const reply = createReply(interaction, msg);

    if (interaction.customId !== "plinko-drop") {
      options =
        interaction.customId === "plinko-risk"
          ? { ...options, risk: getNextPlinkoRisk(options.risk) }
          : { ...options, balls: getNextPlinkoBalls(options.balls) };

      await reply({ ...(await createPreview(message, bet, options)), attachments: [] });
      continue;
    }

    if (isReplay && !(await trackReplay(message))) {
      return reply({ components: [createButtons(options, true)] });
    }

    if (await isUnavailable(message, reply, options)) return;

    bet = await drop(message, reply, bet, betArgument, options, isReplay);

    if (!bet) return;

    isReplay = true;
  }
}

/** Responds with an update, deferring first if the response takes too long to prepare */
function createReply(interaction: ButtonInteraction, msg: Message): Reply {
  let deferral: Promise<unknown>;

  const timeout = setTimeout(() => {
    deferral = interaction.deferUpdate().catch(() => {});
  }, DEFER_DELAY);

  return async (data) => {
    clearTimeout(timeout);
    await deferral;

    const response =
      interaction.deferred || interaction.replied
        ? interaction.editReply(data)
        : interaction.update(data);

    return response.catch(() => msg.edit(data));
  };
}

async function getBet(
  message: PlinkoMessage,
  betArgument: string,
): Promise<{ bet?: number; error?: string }> {
  const [maxBet, balance, bet] = await Promise.all([
    calcMaxBet(message.member),
    getBalance(message.member),
    betArgument
      ? formatBet(betArgument, message.member).catch((): null => null)
      : getDefaultBet(message.member),
  ]);

  if (!bet || bet <= 0) return { error: "invalid bet" };
  if (bet > balance) return { error: "you cannot afford this bet" };

  if (bet > maxBet) {
    return {
      error: `your max bet is $**${maxBet.toLocaleString()}**\nyou can upgrade this by prestiging and voting`,
    };
  }

  return { bet };
}

async function createPreview(message: PlinkoMessage, bet: number, options: PlinkoOptions) {
  const image = await renderPlinkoBoard(options.risk);

  const embed = new CustomEmbed(
    message.member,
    `**bet** $${bet.toLocaleString()}\n${formatOptions(options)}`,
  )
    .setHeader("plinko", message.author.avatarURL())
    .setImage("attachment://plinko.png");

  return {
    embeds: [embed],
    files: [{ attachment: image, name: "plinko.png" }],
    components: [createButtons(options)],
  };
}

function formatOptions({ risk, balls }: PlinkoOptions) {
  return `**risk** ${risk}${balls > 1 ? `\n**balls** ${balls}` : ""}`;
}

function formatPayouts(payouts: number[]) {
  return payouts.map((payout) => `\`${payout}x\``).join(" ");
}

/** Plays a round and returns the next bet, or undefined if the player cannot continue */
async function drop(
  message: PlinkoMessage,
  reply: Reply,
  bet: number,
  betArgument: string,
  options: PlinkoOptions,
  isReplay: boolean,
): Promise<number | undefined> {
  recentCommands.set(message.author.id, Date.now());

  const forceLose = await redis.sismember(Constants.redis.nypsi.FORCE_LOSE, message.author.id);

  const drops = Array.from({ length: options.balls }, () =>
    dropPlinkoBall(options.risk, Boolean(forceLose)),
  );
  const payouts = drops.map((i) => i.payout);

  const { animation, still, duration } = await renderPlinkoDrop(
    drops.map((i) => i.path),
    options.risk,
  );

  if (bet > (await getBalance(message.member))) {
    await reply({
      embeds: [new ErrorEmbed("you cannot afford this bet")],
      components: [createButtons(options, true)],
      attachments: [],
    });
    return;
  }

  await addCooldown(cmd.name, message.member, 10);

  const multi = payouts.some((payout) => payout > 1)
    ? (await getGambleMulti(message.member, message.client as NypsiClient, message.guildId)).multi
    : 0;
  const returned = calculatePlinkoReturn(bet, payouts, multi);

  if (returned > bet) await addBalance(message.member, returned - bet);
  else if (returned < bet) await removeBalance(message.member, bet - returned);

  const embed = new CustomEmbed(
    message.member,
    `**bet** $${bet.toLocaleString()}\n${formatOptions(options)}\n\n*dropping..*`,
  )
    .setHeader("plinko", message.author.avatarURL())
    .setImage("attachment://plinko.gif");

  const [, resultEmbed] = await Promise.all([
    reply({
      embeds: [embed],
      files: [{ attachment: animation, name: "plinko.gif" }],
      attachments: [],
      components: [createButtons(options, true)],
    }),
    finish(message, { bet, options, payouts, returned, multi, isReplay }),
  ]);

  await sleep(duration + LOAD_DELAY);

  const next = await getBet(message, betArgument);

  await reply({
    embeds: [resultEmbed],
    files: [{ attachment: still, name: "plinko.png" }],
    attachments: [],
    components: [createButtons(options, Boolean(next.error))],
  });

  return next.bet;
}

async function finish(
  message: PlinkoMessage,
  result: {
    bet: number;
    options: PlinkoOptions;
    payouts: number[];
    returned: number;
    multi: number;
    isReplay: boolean;
  },
) {
  const { bet, options, payouts, returned, multi, isReplay } = result;
  const client = message.client as NypsiClient;

  const state = returned > bet ? "win" : returned < bet ? "lose" : "draw";
  const averagePayout = payouts.reduce((total, payout) => total + payout, 0) / payouts.length;

  const outcome = `${formatOptions(options)}\n**landed on** ${formatPayouts(payouts)}`;

  let earnedXp = 0;
  let eventProgress: number;

  if (state === "win") {
    [earnedXp, eventProgress] = await Promise.all([
      calcEarnedGambleXp(message.member, client, bet, averagePayout, message.guildId),
      addEventProgress(client, message.member, "plinko", 1),
    ]);

    if (isReplay) earnedXp = Math.floor(earnedXp * REPLAY_XP_MULTIPLIER);

    if (earnedXp > 0) {
      await addXp(message.member, earnedXp);

      const guild = await getGuildName(message.member);

      if (guild) await addToGuildXP(guild, earnedXp, message.member);
    }
  }

  const id = await createGame({
    userId: message.author.id,
    bet,
    game: "plinko",
    outcome,
    result: state,
    earned: returned,
    xp: earnedXp,
  });

  gamble(message.author, "plinko", bet, state, id, returned);

  const screen = {
    bet,
    insert: outcome,
    userId: message.author.id,
  };

  let description: string;

  if (state === "win") {
    description = await renderGambleScreen({
      ...screen,
      state,
      winnings: returned,
      multiplier: multi,
      eventProgress,
    });
  } else {
    description = await renderGambleScreen({ ...screen, state });

    if (state === "lose") description += `\n**you got back** $${returned.toLocaleString()}`;
  }

  return new CustomEmbed(message.member, description)
    .setHeader("plinko", message.author.avatarURL())
    .setImage("attachment://plinko.png")
    .setColor(RESULT_COLORS[state])
    .setFooter({ text: earnedXp > 0 ? `+${earnedXp}xp | id: ${id}` : `id: ${id}` });
}

function createButtons({ risk, balls }: PlinkoOptions, disabled = false) {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("plinko-drop")
      .setLabel("drop")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("plinko-balls")
      .setLabel(`balls: ${balls}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId("plinko-risk")
      .setLabel(`risk: ${risk}`)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(disabled),
  );
}

/** Runs the checks a new command would, as replays skip the command handler */
async function trackReplay(message: PlinkoMessage): Promise<boolean> {
  logger.info(
    `::cmd ${message.guild.id} ${message.channelId} ${message.author.username}: replaying plinko`,
    { userId: message.author.id, guildId: message.guildId, channelId: message.channelId },
  );

  const countKey = `anticheat:interactivegame:count:${message.author.id}`;

  if (percentChance(0.05) && parseInt(await redis.get(countKey)) > 100) {
    if (await giveCaptcha(message.member)) {
      const content = `${message.author.username} (${message.author.id}) given captcha randomly in plinko`;
      logger.info(`plinko: ${content}`);

      const hook = new WebhookClient({ url: process.env.ANTICHEAT_HOOK });
      await hook.send({ content: `[${getTimestamp()}] ${escapeFormattingCharacters(content)}` });
      hook.destroy();
    }
  }

  await redis.incr(countKey);
  await redis.expire(countKey, 86400);

  if (await isLockedOut(message.member)) {
    await verifyUser(message);
    return false;
  }

  addHourlyCommand(message.member);
  a(message.author.id, message.author.username, message.content, "plinko");

  return true;
}

async function isUnavailable(
  message: PlinkoMessage,
  reply: Reply,
  options: PlinkoOptions,
): Promise<boolean> {
  const [restarting, maintenance] = await Promise.all([
    redis.get(`${Constants.redis.nypsi.RESTART}:${(message.client as NypsiClient).cluster.id}`),
    redis.get("nypsi:maintenance"),
  ]);

  if (restarting === "t" && message.author.id !== Constants.OWNER_ID) {
    await reply({
      embeds: [new CustomEmbed(message.member, "nypsi is rebooting, try again in a few minutes")],
      components: [createButtons(options, true)],
      attachments: [],
    });
    return true;
  }

  if (maintenance && !(await hasAdminPermission(message.member, "bypass-maintenance"))) {
    await reply({
      embeds: [
        new CustomEmbed(
          message.member,
          "fun & moderation commands are still available to you. maintenance mode only prevents certain commands to prevent loss of progress",
        ).setTitle("⚠️ nypsi is under maintenance"),
      ],
      components: [createButtons(options, true)],
      attachments: [],
    });
    return true;
  }

  return false;
}
