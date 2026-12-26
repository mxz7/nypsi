import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  CommandInteraction,
  Interaction,
  Message,
  MessageActionRowComponentBuilder,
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
  getNextPlinkoRisk,
  parsePlinkoRisk,
  PLINKO_RISKS,
} from "../utils/functions/plinko/game.js";
import { PLINKO_PAYOUTS, PlinkoRisk } from "../utils/functions/plinko/payouts.js";
import { renderPlinkoBoard, renderPlinkoDrop } from "../utils/functions/plinko/render.js";
import { percentChance } from "../utils/functions/random.js";
import sleep from "../utils/functions/sleep.js";
import { escapeFormattingCharacters } from "../utils/functions/string.js";
import { hasAdminPermission } from "../utils/functions/users/admin.js";
import { recentCommands } from "../utils/functions/users/commands.js";
import { addHourlyCommand } from "../utils/handlers/commandhandler.js";
import { addCooldown, getResponse, onCooldown } from "../utils/handlers/cooldownhandler.js";
import { getTimestamp, logger } from "../utils/logger.js";

type PlinkoMessage = NypsiMessage | (NypsiCommandInteraction & CommandInteraction);

const LOAD_DELAY = 500;
const BUTTON_TIME = 30_000;
const REPLAY_XP_MULTIPLIER = 0.5;

const cmd = new Command("plinko", "drop a ball and see where it lands", "money");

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
  );

async function run(message: PlinkoMessage, send: SendMessage, args: string[]) {
  if (await onCooldown(cmd.name, message.member)) {
    const res = await getResponse(cmd.name, message.member);

    if (res.respond) send({ embeds: [res.embed], flags: MessageFlags.Ephemeral });
    return;
  }

  if (!(await userExists(message.member))) await createUser(message.member);

  const risk = args.map(parsePlinkoRisk).find(Boolean) ?? "medium";
  const betArgument = args.find((arg) => arg && !parsePlinkoRisk(arg)) ?? "";

  if (
    betArgument.toLowerCase() === "odds" ||
    (!betArgument && !(await getDefaultBet(message.member)))
  ) {
    const prefix = (await getPrefix(message.guild))[0];

    const embed = new CustomEmbed(message.member)
      .setHeader("plinko help")
      .addField("usage", `${prefix}plinko <bet> (low/medium/high)\n${prefix}plinko odds`)
      .addField(
        "payouts",
        PLINKO_RISKS.map(
          (i) => `**${i}** ${PLINKO_PAYOUTS[i].map((payout) => `${payout}x`).join(" ")}`,
        ).join("\n"),
      )
      .addField(
        "help",
        "the ball has an even chance of going left or right at every peg, risk only changes the payouts",
      );

    return send({ embeds: [embed] });
  }

  return openGame(message, send, betArgument, risk).catch((error: unknown) => {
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
  risk: PlinkoRisk,
) {
  recentCommands.set(message.author.id, Date.now());

  const initial = await getBet(message, betArgument);

  if (initial.error) return send({ embeds: [new ErrorEmbed(initial.error)] });

  await addCooldown(cmd.name, message.member, 10);

  const msg = await send(await createPreview(message, initial.bet, risk));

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
      return msg.edit({ components: [createButtons(risk, true)] }).catch(() => {});
    }

    if (interaction.customId === "plinko-risk") {
      risk = getNextPlinkoRisk(risk);
      const preview = { ...(await createPreview(message, bet, risk)), attachments: [] as [] };

      await interaction.update(preview).catch(() => msg.edit(preview));
      continue;
    }

    await interaction.deferUpdate();

    if (isReplay && !(await trackReplay(message))) {
      return msg.edit({ components: [createButtons(risk, true)] });
    }

    if (await isUnavailable(message, msg, risk)) return;

    bet = await drop(message, msg, bet, betArgument, risk, isReplay);

    if (!bet) return;

    isReplay = true;
  }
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

async function createPreview(message: PlinkoMessage, bet: number, risk: PlinkoRisk) {
  const image = await renderPlinkoBoard(risk);

  const embed = new CustomEmbed(
    message.member,
    `**bet** $${bet.toLocaleString()}\n**risk** ${risk}`,
  )
    .setHeader("plinko", message.author.avatarURL())
    .setImage("attachment://plinko.png");

  return {
    embeds: [embed],
    files: [{ attachment: image, name: "plinko.png" }],
    components: [createButtons(risk)],
  };
}

/** Plays a single ball and returns the next bet, or undefined if the player cannot continue */
async function drop(
  message: PlinkoMessage,
  msg: Message,
  bet: number,
  betArgument: string,
  risk: PlinkoRisk,
  isReplay: boolean,
): Promise<number | undefined> {
  recentCommands.set(message.author.id, Date.now());

  const forceLose = await redis.sismember(Constants.redis.nypsi.FORCE_LOSE, message.author.id);

  const { path, payout } = dropPlinkoBall(risk, Boolean(forceLose));
  const { animation, still, duration } = await renderPlinkoDrop(path, risk);

  if (bet > (await getBalance(message.member))) {
    await msg.edit({
      embeds: [new ErrorEmbed("you cannot afford this bet")],
      components: [createButtons(risk, true)],
      attachments: [],
    });
    return;
  }

  await addCooldown(cmd.name, message.member, 10);

  const win = payout > 1;
  const multi = win
    ? (await getGambleMulti(message.member, message.client as NypsiClient, message.guildId)).multi
    : 0;
  const returned = calculatePlinkoReturn(bet, payout, multi);

  if (win) await addBalance(message.member, returned - bet);
  else await removeBalance(message.member, bet - returned);

  const embed = new CustomEmbed(
    message.member,
    `**bet** $${bet.toLocaleString()}\n**risk** ${risk}\n\n*dropping..*`,
  )
    .setHeader("plinko", message.author.avatarURL())
    .setImage("attachment://plinko.gif");

  const [, resultEmbed] = await Promise.all([
    msg.edit({
      embeds: [embed],
      files: [{ attachment: animation, name: "plinko.gif" }],
      attachments: [],
      components: [createButtons(risk, true)],
    }),
    finish(message, { bet, risk, payout, returned, multi, win, isReplay }),
  ]);

  await sleep(duration + LOAD_DELAY);

  const next = await getBet(message, betArgument);

  await msg.edit({
    embeds: [resultEmbed],
    files: [{ attachment: still, name: "plinko.png" }],
    attachments: [],
    components: [createButtons(risk, Boolean(next.error))],
  });

  return next.bet;
}

async function finish(
  message: PlinkoMessage,
  result: {
    bet: number;
    risk: PlinkoRisk;
    payout: number;
    returned: number;
    multi: number;
    win: boolean;
    isReplay: boolean;
  },
) {
  const { bet, risk, payout, returned, multi, win, isReplay } = result;
  const client = message.client as NypsiClient;

  let earnedXp = 0;
  let eventProgress: number;

  if (win) {
    [earnedXp, eventProgress] = await Promise.all([
      calcEarnedGambleXp(message.member, client, bet, payout, message.guildId),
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
    outcome: `**risk** ${risk}\n**landed on** ${payout}x`,
    result: win ? "win" : "lose",
    earned: returned,
    xp: earnedXp,
  });

  gamble(message.author, "plinko", bet, win ? "win" : "lose", id, returned);

  const screen = {
    bet,
    insert: `**risk** ${risk}\n**landed on** ${payout}x`,
    userId: message.author.id,
  };

  const description = win
    ? await renderGambleScreen({
        ...screen,
        state: "win",
        winnings: returned,
        multiplier: multi,
        eventProgress,
      })
    : (await renderGambleScreen({ ...screen, state: "lose" })) +
      `\n**you got back** $${returned.toLocaleString()}`;

  return new CustomEmbed(message.member, description)
    .setHeader("plinko", message.author.avatarURL())
    .setImage("attachment://plinko.png")
    .setColor(win ? Constants.EMBED_SUCCESS_COLOR : Constants.EMBED_FAIL_COLOR)
    .setFooter({ text: earnedXp > 0 ? `+${earnedXp}xp | id: ${id}` : `id: ${id}` });
}

function createButtons(risk: PlinkoRisk, disabled = false) {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId("plinko-drop")
      .setLabel("drop")
      .setStyle(ButtonStyle.Success)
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
  msg: Message,
  risk: PlinkoRisk,
): Promise<boolean> {
  const [restarting, maintenance] = await Promise.all([
    redis.get(`${Constants.redis.nypsi.RESTART}:${(message.client as NypsiClient).cluster.id}`),
    redis.get("nypsi:maintenance"),
  ]);

  if (restarting === "t" && message.author.id !== Constants.OWNER_ID) {
    await msg.edit({
      embeds: [new CustomEmbed(message.member, "nypsi is rebooting, try again in a few minutes")],
      components: [createButtons(risk, true)],
      attachments: [],
    });
    return true;
  }

  if (maintenance && !(await hasAdminPermission(message.member, "bypass-maintenance"))) {
    await msg.edit({
      embeds: [
        new CustomEmbed(
          message.member,
          "fun & moderation commands are still available to you. maintenance mode only prevents certain commands to prevent loss of progress",
        ).setTitle("⚠️ nypsi is under maintenance"),
      ],
      components: [createButtons(risk, true)],
      attachments: [],
    });
    return true;
  }

  return false;
}
