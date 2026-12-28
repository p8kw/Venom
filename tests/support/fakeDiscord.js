// A Discord server that only exists in memory. The real discord.js client is used, only its REST
// layer is replaced, so the tests see exactly the requests Discord would receive.

import { ChannelType, ClientApplication, ClientUser, DiscordAPIError, PermissionFlagsBits, REST } from 'discord.js';
import { createClient } from '../../src/core/client.js';

let counter = 0n;
/** New snowflake whose timestamp is now. */
export const snowflake = () => String(((BigInt(Date.now()) - 1420070400000n) << 22n) | (++counter & 0x3fffffn));

export const IDS = Object.freeze({
  application: '100000000000000001', guild: '100000000000000002', guildOwner: '100000000000000003',
  mainOwner: '100000000000000004', secondOwner: '100000000000000005', member: '100000000000000006', other: '100000000000000007',
  admin: '100000000000000008', bot: '100000000000000009',
  general: '200000000000000001', news: '200000000000000002', forum: '200000000000000003', voice: '200000000000000004', hidden: '200000000000000005',
  category: '200000000000000006', thread: '200000000000000007',
  botRole: '300000000000000001', highRole: '300000000000000002', trustedRole: '300000000000000003'
});

const rawUser = (id, bot = false) => ({ id, username: `user${id.slice(-2)}`, discriminator: '0', global_name: null, avatar: null, bot });
const rawMember = (id, roles = [], bot = false) => ({ user: rawUser(id, bot), roles, joined_at: '2026-01-01T00:00:00.000Z', deaf: false, mute: false, flags: 0 });
const rawRole = (id, name, position, permissions) =>
  ({ id, name, position, permissions: String(permissions), color: 0, colors: {}, hoist: false, managed: false, mentionable: false, flags: 0 });
const rawChannel = (id, name, type, extra = {}) => ({ id, name, type, guild_id: IDS.guild, position: 0, permission_overwrites: [], ...extra });

const P = PermissionFlagsBits;
export const BOT_PERMISSIONS = P.ViewChannel | P.SendMessages | P.ReadMessageHistory | P.ManageMessages | P.ManageChannels | P.ManageRoles |
  P.BanMembers | P.KickMembers | P.ModerateMembers | P.Connect;

class FakeRest extends REST {
  requests = [];
  active = 0;
  #failures = [];

  constructor(world, latencyMs) {
    super();
    this.world = world;
    this.latencyMs = latencyMs;
  }

  /** Makes matching requests fail like Discord would. */
  fail(method, pattern, code, status = 403) {
    this.#failures.push({ method, pattern, code, status });
  }

  /** Recorded requests, for example find('PUT', /bans/). */
  find(method, pattern) {
    return this.requests.filter(request => request.method === method && pattern.test(request.route));
  }

  /** Every method of the REST client ends up here. */
  async request({ method, fullRoute: route, body: data, reason }) {
    // Serialised like the real client does, which drops undefined values.
    const body = data && JSON.parse(JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? String(value) : value)));
    this.requests.push({ method, route, reason, body });
    this.active++;
    await new Promise(resolve => setTimeout(resolve, this.latencyMs));
    this.active--;
    const failure = this.#failures.find(item => item.method === method && item.pattern.test(route));
    if (failure) throw new DiscordAPIError({ code: failure.code, message: 'Simulated failure' }, failure.code, failure.status, method, route, {});
    return this.world.answer(method, route, body ?? {});
  }
}

export class FakeWorld {
  constructor({ permissions = BOT_PERMISSIONS, latencyMs = 0 } = {}) {
    this.members = new Map([
      [IDS.application, rawMember(IDS.application, [IDS.botRole], true)],
      [IDS.mainOwner, rawMember(IDS.mainOwner)], [IDS.secondOwner, rawMember(IDS.secondOwner)],
      [IDS.member, rawMember(IDS.member)], [IDS.other, rawMember(IDS.other, [IDS.trustedRole])],
      [IDS.admin, rawMember(IDS.admin, [IDS.highRole])], [IDS.guildOwner, rawMember(IDS.guildOwner)], [IDS.bot, rawMember(IDS.bot, [], true)]
    ]);
    this.channels = new Map([
      rawChannel(IDS.category, 'Lounge', ChannelType.GuildCategory),
      rawChannel(IDS.general, 'general', ChannelType.GuildText, { parent_id: IDS.category }),
      rawChannel(IDS.news, 'news', ChannelType.GuildAnnouncement),
      rawChannel(IDS.forum, 'forum', ChannelType.GuildForum, { available_tags: [] }),
      rawChannel(IDS.voice, 'voice', ChannelType.GuildVoice, { bitrate: 64_000, user_limit: 0 }),
      rawChannel(IDS.hidden, 'hidden', ChannelType.GuildText, {
        permission_overwrites: [{ id: IDS.application, type: 1, allow: '0', deny: String(P.ViewChannel) }]
      })
    ].map(channel => [channel.id, channel]));
    this.emojis = [];

    this.client = createClient();
    this.rest = new FakeRest(this, latencyMs);
    this.client.rest = this.rest;
    this.client.user = new ClientUser(this.client, rawUser(IDS.application, true));
    this.client.users.cache.set(IDS.application, this.client.user);
    this.client.application = new ClientApplication(this.client, { id: IDS.application, name: 'Venom' });
    this.guild = this.client.guilds._add({
      id: IDS.guild, name: 'Test Server', icon: 'a'.repeat(32), owner_id: IDS.guildOwner, features: [], emojis: [], stickers: [],
      roles: [
        rawRole(IDS.guild, '@everyone', 0, P.ViewChannel | P.SendMessages | P.ReadMessageHistory),
        rawRole(IDS.trustedRole, 'Trusted', 1, 0n),
        rawRole(IDS.botRole, 'Venom', 5, permissions),
        rawRole(IDS.highRole, 'Admin', 9, P.Administrator)
      ],
      channels: [...this.channels.values()], threads: [rawChannel(IDS.thread, 'post', ChannelType.PublicThread, { parent_id: IDS.forum, thread_metadata: {} })],
      members: [this.members.get(IDS.application)], member_count: this.members.size
    });
  }

  rawMessage({ id = snowflake(), channelId = IDS.general, userId = IDS.member, content = '', attachments = [], embeds = [], components = [], flags = 0, ...extra }) {
    const { user = rawUser(userId), ...member } = this.members.get(userId) ?? {};
    return {
      id, channel_id: channelId, guild_id: IDS.guild, author: user, member: member.roles && member, content,
      timestamp: new Date().toISOString(), edited_timestamp: null, tts: false, mention_everyone: false, mentions: [], mention_roles: [],
      attachments, embeds, components, pinned: false, type: 0, flags, ...extra
    };
  }

  /** Delivers a message like the gateway does. */
  receive(options) {
    return this.client.actions.MessageCreate.handle(this.rawMessage(options)).message;
  }

  answer(method, route, body) {
    const parts = route.split('/').slice(1);
    const key = `${method} ${parts.map(part => (/^\d{17,}$/.test(part) ? ':id' : part)).join('/')}`;
    const [, first, , second] = parts;
    const message = () => this.rawMessage({
      id: parts[4] ?? snowflake(), channelId: parts[0] === 'channels' ? first : IDS.general, userId: IDS.application,
      components: body.components ?? [], flags: body.flags ?? 0
    });
    const missing = code => { throw new DiscordAPIError({ code, message: 'Unknown' }, code, 404, method, route, {}); };
    switch (key) {
      case 'POST channels/:id/messages':
      case 'PATCH channels/:id/messages/:id':
        return message();
      case 'GET guilds/:id/members/:id':
        return this.members.get(parts[3]) ?? missing(10_007);
      case 'PATCH guilds/:id/members/:id':
        return { ...this.members.get(parts[3]), communication_disabled_until: body.communication_disabled_until };
      case 'GET users/:id':
        return this.members.get(first)?.user ?? missing(10_013);
      case 'GET guilds/:id/channels':
        return [...this.channels.values()];
      case 'GET channels/:id':
        return this.channels.get(first) ?? missing(10_003);
      case 'POST guilds/:id/channels': {
        const channel = rawChannel(snowflake(), body.name, body.type, { parent_id: body.parent_id, permission_overwrites: body.permission_overwrites });
        this.channels.set(channel.id, channel);
        return channel;
      }
      case 'PATCH channels/:id': {
        const channel = { ...this.channels.get(first), ...body };
        this.channels.set(first, channel);
        return channel;
      }
      case 'GET applications/:id/emojis':
        return { items: this.emojis };
      case 'POST applications/:id/emojis': {
        const emoji = { id: snowflake(), name: body.name, animated: false, available: true, managed: false, require_colons: true, roles: [], user: rawUser(IDS.application, true) };
        this.emojis.push(emoji);
        return emoji;
      }
      case 'PATCH applications/:id/emojis/:id':
        return Object.assign(this.emojis.find(({ id }) => id === second), body);
      case 'DELETE applications/:id/emojis/:id':
        this.emojis = this.emojis.filter(({ id }) => id !== second);
        return undefined;
      default:
        if (method === 'DELETE' || method === 'PUT' || parts[0] === 'interactions') return undefined;
        if (parts[0] === 'webhooks') return message();
        throw new Error(`Unexpected request ${key}`);
    }
  }

  #interact(type, { userId, message, data }) {
    const member = this.members.get(userId);
    return new Promise(resolve => {
      this.client.once('interactionCreate', resolve);
      this.client.actions.InteractionCreate.handle({
        id: snowflake(), application_id: IDS.application, type, token: `token-${snowflake()}`, version: 1, guild_id: IDS.guild,
        channel_id: IDS.general, channel: this.channels.get(IDS.general), member: { ...member, permissions: '0' }, message, data,
        entitlements: [], authorizing_integration_owners: {}, locale: 'ar', guild_locale: 'ar', app_permissions: '0', attachment_size_limit: 1
      });
    });
  }

  /** A click on a button or a choice in a select menu, as a real interaction object. */
  component({ userId, message, customId, values, type = values ? 3 : 2, resolved }) {
    return this.#interact(3, { userId, message, data: { custom_id: customId, component_type: type, values, resolved } });
  }

  /** fields: { customId: value } */
  modal({ userId, message, customId, fields }) {
    const components = Object.entries(fields).map(([id, value], index) =>
      ({ type: 18, id: index * 2 + 1, component: { type: 4, id: index * 2 + 2, custom_id: id, value } }));
    return this.#interact(5, { userId, message, data: { custom_id: customId, components } });
  }
}

let attachmentCounter = 0;
/** An uploaded picture. name selects the scripted analysis in the tests. */
export function picture(name, extra = {}) {
  const id = String(400000000000000000n + BigInt(++attachmentCounter));
  return {
    id, filename: `${name}.png`, content_type: 'image/png', size: 1_000, width: 800, height: 600,
    url: `https://cdn.discordapp.com/attachments/1/${id}/${name}.png`, proxy_url: `https://media.discordapp.net/attachments/1/${id}/${name}.png`, ...extra
  };
}
