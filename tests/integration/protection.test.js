import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PermissionFlagsBits } from 'discord.js';
import { BOT_PERMISSIONS, IDS, picture, snowflake } from '../support/fakeDiscord.js';
import { createTestBot } from '../support/testBot.js';

const bans = bot => bot.rest.find('PUT', /\/bans\//);
const kicks = bot => bot.rest.find('DELETE', /\/members\//);
const deletions = bot => bot.rest.find('DELETE', /\/messages\//);
const timeouts = bot => bot.rest.find('PATCH', /\/members\//);

async function botWithLogs(options) {
  const bot = await createTestBot(options);
  await bot.logSetup.setup(bot.guild);
  bot.rest.requests.length = 0;
  return bot;
}

const upload = (...names) => ({ attachments: names.map(name => picture(name)) });

describe('enforcement', () => {
  test('a scam picture is deleted and its author banned once, without touching older messages', async () => {
    const bot = await botWithLogs();
    const message = await bot.post(upload('scam'));
    assert.deepEqual(deletions(bot).map(({ route }) => route), [`/channels/${IDS.general}/messages/${message.id}`]);
    assert.equal(bans(bot).length, 1);
    assert.match(bans(bot)[0].route, new RegExp(`/bans/${IDS.member}$`));
    assert.equal(bans(bot)[0].body.delete_message_seconds, 0);
    assert.deepEqual(bot.logTexts('punishment-logs'), [
      `# **@Ban**\n**User : <@${IDS.member}>**\n**iD : ${IDS.member}**\n**Channel : <#${IDS.general}>**\n**Reason : MrBeast Scam**\n**Limit : 1/1**`
    ]);
    const [deleted] = bot.logTexts('image-logs');
    assert.ok(deleted.startsWith(`# **@Image Deleted**\n**User : <@${IDS.member}>**\n**iD : ${IDS.member}**\n**Channel : <#${IDS.general}>**\n**Type : MrBeast Scam**\n**Limit : 1/1**`));
  });

  test('harmless pictures and messages without pictures lead to nothing', async () => {
    const bot = await botWithLogs();
    await bot.post(upload('clean'));
    await bot.post({ content: 'MrBeast crypto casino promo code' });
    assert.equal(bot.rest.requests.length, 0);
  });

  test('several prohibited pictures in one message lead to one deletion and one ban', async () => {
    const bot = await botWithLogs();
    await bot.post(upload('scam', 'chart', 'promotion', 'scam'));
    assert.equal(deletions(bot).length, 1);
    assert.equal(bans(bot).length, 1);
    assert.equal(bot.logTexts('punishment-logs').length, 1);
  });

  test('simultaneous messages of one member are all deleted but punished once', async () => {
    const bot = await botWithLogs({ world: { latencyMs: 20 } });
    bot.discord.receive({ ...upload('scam'), channelId: IDS.general });
    bot.discord.receive({ ...upload('promotion'), channelId: IDS.news });
    await bot.post({ ...upload('chart'), channelId: IDS.voice });
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(deletions(bot).length, 3);
    assert.equal(bans(bot).length, 1);
    assert.equal(bot.logTexts('punishment-logs').length, 1);
  });

  test('the same message is never handled twice', async () => {
    const bot = await botWithLogs();
    const id = snowflake();
    await bot.post({ id, ...upload('scam') });
    await bot.post({ id, ...upload('scam') });
    assert.equal(bans(bot).length, 1);
    assert.equal(bot.logTexts('image-logs').length, 1);
  });

  test('the limit counts violations and starts again after the punishment', async () => {
    const bot = await botWithLogs({ settings: { limit: 3 } });
    for (let index = 0; index < 3; index++) {
      assert.equal(bans(bot).length, 0);
      await bot.post(upload('scam'));
    }
    assert.equal(bans(bot).length, 1);
    assert.deepEqual(bot.logTexts('image-logs').map(text => /Limit : (\S+)\*\*/.exec(text)[1]), ['1/3', '2/3', '3/3']);
    assert.equal(bot.database.prepare('SELECT COUNT(*) FROM violations WHERE settled = 0').pluck().get(), 0);
  });

  test('delete only never punishes', async () => {
    const bot = await botWithLogs({ settings: { punishment: 'delete' } });
    await bot.post(upload('scam'));
    assert.equal(deletions(bot).length, 1);
    assert.equal(bans(bot).length + kicks(bot).length + timeouts(bot).length, 0);
  });

  test('timeout and kick are carried out and logged', async () => {
    const timeout = await botWithLogs({ settings: { punishment: 'timeout' } });
    await timeout.post(upload('scam'));
    const until = new Date(timeouts(timeout)[0].body.communication_disabled_until).getTime();
    assert.ok(Math.abs(until - Date.now() - 3_600_000) < 5_000);
    assert.deepEqual(timeout.logTexts('punishment-logs'), [
      `# **@Timeout**\n**User : <@${IDS.member}>**\n**iD : ${IDS.member}**\n**Channel : <#${IDS.general}>**\n**Duration : 1 Hour**\n**Reason : Scam Images**`
    ]);
    const kick = await botWithLogs({ settings: { punishment: 'kick' } });
    await kick.post(upload('scam'));
    assert.equal(kicks(kick).length, 1);
    assert.deepEqual(kick.logTexts('punishment-logs'), [
      `# **@Kick**\n**User : <@${IDS.member}>**\n**iD : ${IDS.member}**\n**Channel : <#${IDS.general}>**\n**Reason : Scam Images**`
    ]);
  });

  test('a policy violation is never described as a scam', async () => {
    const bot = await botWithLogs({ settings: { punishment: 'kick' } });
    await bot.post(upload('chart'));
    const text = [...bot.logTexts('image-logs'), ...bot.logTexts('punishment-logs')].join('\n');
    assert.match(text, /Trading Content/);
    assert.doesNotMatch(text, /Scam/);
  });
});

describe('uncertainty', () => {
  test('an uncertain picture goes to review-logs and nobody is punished', async () => {
    const bot = await botWithLogs();
    await bot.post(upload('uncertain'));
    assert.equal(deletions(bot).length + bans(bot).length, 0);
    const [text] = bot.logTexts('review-logs');
    assert.ok(text.startsWith(`# **@Review Required**\n**User : <@${IDS.member}>**\n**iD : ${IDS.member}**\n**Channel : <#${IDS.general}>**\n**Type : Suspicious Image**\n**Score : 78/100**`));
  });

  test('one piece of evidence is not enough for a punishment, however confident it is', async () => {
    const bot = await botWithLogs();
    await bot.post(upload('single-hint'));
    assert.equal(deletions(bot).length + bans(bot).length, 0);
    assert.equal(bot.logTexts('review-logs').length, 1);
  });

  test('errors are reported and are no evidence', async () => {
    const bot = await botWithLogs();
    await bot.post(upload('broken'));
    await bot.post(upload('slow'));
    assert.equal(deletions(bot).length + bans(bot).length, 0);
    assert.deepEqual(bot.logTexts('security-logs').map(text => /Reason : (.*)\*\*/.exec(text)[1]), ['Invalid Image Format', 'Processing Timeout']);
    assert.ok(bot.logTexts('security-logs')[0].startsWith(`# **@Scan Failed**\n**User : <@${IDS.member}>**\n**iD : ${IDS.member}**\n**Channel : <#${IDS.general}>**`));
  });

  test('a broken picture does not protect the other pictures of the message', async () => {
    const bot = await botWithLogs();
    await bot.post(upload('broken', 'scam'));
    assert.equal(bans(bot).length, 1);
  });

  test('repeated failures of one member do not flood the log channel', async () => {
    const bot = await botWithLogs();
    for (let index = 0; index < 6; index++) await bot.post(upload('broken'));
    assert.equal(bot.logTexts('security-logs').length, 1);
  });

  test('a file hidden behind a picture is reported', async () => {
    const bot = await botWithLogs();
    await bot.post(upload('polyglot'));
    assert.match(bot.logTexts('security-logs')[0], /@Hidden File[^]*Type : ZIP/);
    assert.equal(bans(bot).length, 0);
  });

  test('without a safe decoder nothing is scanned and the server is told', async () => {
    const bot = await botWithLogs({ operational: false });
    await bot.post(upload('scam'));
    assert.deepEqual(bot.scanned, []);
    assert.equal(deletions(bot).length, 0);
    assert.match(bot.logTexts('security-logs')[0], /@Protection Unavailable/);
  });
});

describe('policy', () => {
  test('scam only leaves ordinary trading pictures alone', async () => {
    const bot = await botWithLogs({ settings: { policy: 'scam' } });
    await bot.post(upload('chart'));
    await bot.post(upload('promotion'));
    assert.equal(deletions(bot).length, 0);
    await bot.post(upload('scam'));
    assert.equal(bans(bot).length, 1);
  });

  test('a category can be allowed under the strict policy', async () => {
    const bot = await botWithLogs({ settings: { categories: ['mrbeast', 'promotions', 'transactions'] } });
    await bot.post(upload('chart'));
    assert.equal(deletions(bot).length, 0);
  });

  test('nothing is scanned while the protection is off', async () => {
    const bot = await botWithLogs({ settings: { enabled: false } });
    await bot.post(upload('scam'));
    assert.deepEqual(bot.scanned, []);
  });
});

describe('Discord refuses', () => {
  test('a rejected ban is reported as failed and never as a ban', async () => {
    const bot = await botWithLogs();
    bot.rest.fail('PUT', /\/bans\//, 50_013);
    await bot.post(upload('scam'));
    assert.deepEqual(bot.logTexts('punishment-logs'), []);
    assert.match(bot.logTexts('security-logs')[0], /@Punishment Failed[^]*Type : Ban\*\*\n\*\*Reason : Missing Permissions/);
    assert.equal(bot.database.prepare('SELECT COUNT(*) FROM violations WHERE settled = 0').pluck().get(), 1);
  });

  test('missing permission, higher role and server owner are recognised before the request', async () => {
    const without = await botWithLogs({ world: { permissions: BOT_PERMISSIONS & ~PermissionFlagsBits.BanMembers } });
    await without.post(upload('scam'));
    assert.equal(bans(without).length, 0);
    assert.match(without.logTexts('security-logs').at(-1), /Missing Permissions/);

    for (const [userId, reason] of [[IDS.admin, 'Higher Role'], [IDS.guildOwner, 'Server Owner']]) {
      const bot = await botWithLogs();
      await bot.post({ userId, ...upload('scam') });
      assert.equal(bans(bot).length, 0);
      assert.equal(deletions(bot).length, 1);
      assert.match(bot.logTexts('security-logs')[0], new RegExp(`Reason : ${reason}`));
    }
  });

  test('a failed deletion is reported and does not stop the ban', async () => {
    const bot = await botWithLogs();
    bot.rest.fail('DELETE', /\/messages\//, 50_013);
    await bot.post(upload('scam'));
    assert.equal(bans(bot).length, 1);
    assert.deepEqual(bot.logTexts('image-logs'), []);
    assert.match(bot.logTexts('security-logs')[0], /@Delete Failed/);
  });

  test('a message that is already gone counts as deleted', async () => {
    const bot = await botWithLogs();
    bot.rest.fail('DELETE', /\/messages\//, 10_008, 404);
    await bot.post(upload('scam'));
    assert.equal(bot.logTexts('image-logs').length, 1);
  });
});

describe('authors', () => {
  test('webhook messages are deleted and logged with the webhook, nobody is banned', async () => {
    const bot = await botWithLogs();
    const webhookId = '500000000000000001';
    await bot.post({ userId: webhookId, webhook_id: webhookId, ...upload('scam') });
    assert.equal(deletions(bot).length, 1);
    assert.equal(bans(bot).length, 0);
    assert.match(bot.logTexts('image-logs')[0], new RegExp(`Webhook iD : ${webhookId}`));
  });

  test('messages of other bots are deleted without punishing the bot', async () => {
    const bot = await botWithLogs();
    await bot.post({ userId: IDS.bot, ...upload('scam') });
    assert.equal(deletions(bot).length, 1);
    assert.equal(bans(bot).length, 0);
  });

  test('the own messages of the bot are ignored', async () => {
    const bot = await botWithLogs();
    await bot.post({ userId: IDS.application, ...upload('scam') });
    assert.deepEqual(bot.scanned, []);
  });

  test('administrators and owners are not exempt by themselves', async () => {
    const bot = await botWithLogs();
    await bot.post({ userId: IDS.admin, ...upload('scam') });
    await bot.post({ userId: IDS.mainOwner, ...upload('scam') });
    assert.equal(deletions(bot).length, 2);
  });

  test('exempt members, roles, channels and categories are left alone', async () => {
    const cases = [
      ['member', IDS.member, {}], ['role', IDS.trustedRole, { userId: IDS.other }],
      ['channel', IDS.general, {}], ['channel', IDS.category, {}], ['channel', IDS.forum, { channelId: IDS.thread }]
    ];
    for (const [kind, id, options] of cases) {
      const bot = await botWithLogs();
      bot.settings.replaceExemptions(IDS.guild, kind, [id], IDS.mainOwner);
      await bot.post({ ...options, ...upload('scam') });
      assert.deepEqual(bot.scanned, [], `${kind} exemption`);
    }
  });
});

describe('places', () => {
  test('text, announcement, forum and voice chats are protected', async () => {
    for (const channelId of [IDS.general, IDS.news, IDS.thread, IDS.voice]) {
      const bot = await botWithLogs();
      await bot.post({ channelId, ...upload('scam') });
      assert.equal(bans(bot).length, 1, channelId);
    }
  });

  test('link previews and forwarded messages are scanned through Discord only', async () => {
    const proxied = 'https://images-ext-1.discordapp.net/external/abc/https/site.example/scam.png';
    const preview = await botWithLogs();
    await preview.post({ embeds: [{ type: 'image', url: 'https://site.example/scam.png', thumbnail: { url: 'https://site.example/scam.png', proxy_url: proxied, width: 10, height: 10 } }] });
    assert.equal(bans(preview).length, 1);

    const forwarded = await botWithLogs();
    await forwarded.post({
      message_reference: { type: 1, message_id: snowflake(), channel_id: IDS.news, guild_id: IDS.guild },
      message_snapshots: [{ message: { type: 0, content: '', embeds: [], attachments: [picture('scam')], timestamp: new Date().toISOString(), edited_timestamp: null, flags: 0, mentions: [], mention_roles: [], components: [] } }]
    });
    assert.equal(bans(forwarded).length, 1);
  });

  test('a preview without a Discord proxy address is not loaded', async () => {
    const bot = await botWithLogs();
    await bot.post({ embeds: [{ type: 'image', url: 'https://site.example/scam.png', thumbnail: { url: 'https://site.example/scam.png' } }] });
    assert.deepEqual(bot.scanned, []);
  });

  test('pictures of message components are scanned', async () => {
    const bot = await botWithLogs();
    const media = name => ({ url: `https://cdn.discordapp.com/${name}.png`, proxy_url: `https://media.discordapp.net/${name}.png` });
    await bot.post({
      userId: IDS.bot, flags: 32_768,
      components: [{ type: 17, id: 1, components: [
        { type: 12, id: 2, items: [{ media: media('clean') }] },
        { type: 9, id: 3, components: [{ type: 10, id: 4, content: 'x' }], accessory: { type: 11, id: 5, media: media('scam') } }
      ] }]
    });
    assert.deepEqual(bot.scanned.sort(), ['clean', 'scam']);
    assert.equal(deletions(bot).length, 1);
  });

  test('an edit that adds a picture is scanned, known pictures are not scanned again', async () => {
    const bot = await botWithLogs();
    const first = picture('clean');
    const message = await bot.post({ attachments: [first] });
    const { old, updated } = bot.discord.client.actions.MessageUpdate.handle(bot.discord.rawMessage({ id: message.id, attachments: [first, picture('scam')], edited_timestamp: new Date().toISOString() }));
    bot.discord.client.emit('messageUpdate', old, updated);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.deepEqual(bot.scanned, ['clean', 'scam']);
    assert.equal(bans(bot).length, 1);
  });
});

describe('multiple pictures', () => {
  test('parts of a campaign in different channels are combined and all of them removed', async () => {
    const bot = await botWithLogs();
    await bot.post({ channelId: IDS.general, ...upload('portrait') });
    await bot.post({ channelId: IDS.news, ...upload('offer') });
    assert.equal(bans(bot).length, 0);
    await bot.post({ channelId: IDS.voice, ...upload('payout') });
    assert.equal(bans(bot).length, 1);
    assert.equal(deletions(bot).length, 3);
    assert.match(bot.logTexts('punishment-logs')[0], /Reason : Multi Image Scam/);
  });

  test('pictures of different members are never combined', async () => {
    const bot = await botWithLogs();
    await bot.post({ userId: IDS.member, ...upload('portrait') });
    await bot.post({ userId: IDS.other, ...upload('offer') });
    await bot.post({ userId: IDS.admin, ...upload('payout') });
    assert.equal(deletions(bot).length, 0);
  });

  test('the layer can be switched off', async () => {
    const bot = await botWithLogs({ settings: { layers: ['ocr', 'visual', 'qr'] } });
    await bot.post(upload('portrait', 'offer', 'payout'));
    assert.equal(deletions(bot).length, 0);
  });
});

describe('capacity', () => {
  test('forty pictures of one member are all scanned', async () => {
    const bot = await botWithLogs({ scanDelayMs: 1 });
    for (let index = 0; index < 4; index++) bot.discord.receive(upload(...Array(10).fill('clean')));
    const waited = Date.now();
    while (bot.scanned.length < 40 && Date.now() - waited < 8_000) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(bot.scanned.length, 40);
  });
});
