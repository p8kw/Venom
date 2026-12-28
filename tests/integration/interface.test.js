import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PermissionFlagsBits } from 'discord.js';
import { openDatabase } from '../../src/database/connection.js';
import { listIcons } from '../../src/services/icons.js';
import { BOT_PERMISSIONS, IDS, picture } from '../support/fakeDiscord.js';
import { collectText, createTestBot, flatten } from '../support/testBot.js';

const V2 = 32_768;
const EPHEMERAL = 64;
const PANELS = ['help', 'protection', 'scan', 'punishment', 'exemptions', 'scan-settings', 'owners'];

const callbacks = bot => bot.rest.find('POST', /\/callback$/).map(({ body }) => body);
/** Text of the latest private answer, whichever way it was sent. */
function lastNotice(bot) {
  const sent = bot.rest.requests.flatMap(({ route, body }) => (/\/callback$/.test(route) && body.type === 4 ? [body.data] : /^\/webhooks\/\d+\/[^/]+$/.test(route) ? [body] : []));
  const notice = sent.at(-1);
  if (!notice) return null;
  assert.equal(notice.flags & EPHEMERAL, EPHEMERAL);
  return collectText(notice.components).replaceAll(/\*\*|^#+ /gm, '');
}
const shownPanel = bot => callbacks(bot).filter(({ type }) => type === 7).at(-1)?.data;

async function withPanel(options) {
  const bot = await createTestBot(options);
  const message = await bot.openPanel();
  const click = (customId, values, extra = {}) => bot.click({ userId: IDS.mainOwner, message, customId, values, ...extra });
  const submit = (customId, fields, extra = {}) => bot.submit({ userId: IDS.mainOwner, message, customId, fields, ...extra });
  return { bot, message, click, submit };
}

describe('main panel', () => {
  test('contains exactly the greeting, the question, a separator and one menu', async () => {
    const { bot, message } = await withPanel();
    const [container] = message.components;
    assert.deepEqual(container.components.map(({ type }) => type), [9, 14, 1]);
    assert.equal(collectText(message.components).trim(), `# **Hey <@${IDS.mainOwner}>**\n### **وش تبي يالمزيون**`);
    assert.match(container.components[0].accessory.media.url, /cdn\.discordapp\.com\/icons\//);
    const [menu] = container.components[2].components;
    assert.equal(menu.placeholder, 'اختار وش تبي');
    assert.deepEqual(menu.options.map(({ label }) => label), ['اعدادات الحماية من الصور', 'اضافة اونر', 'ازالة اونر', 'عرض المسؤولين']);
    const [{ body }] = bot.rest.find('POST', /\/messages$/);
    assert.equal(body.flags & V2, V2);
    assert.equal(body.content, undefined);
    assert.equal(body.embeds, undefined);
  });

  test('members without access get a refusal and no panel', async () => {
    const bot = await createTestBot();
    assert.equal(await bot.openPanel(IDS.member) && bot.database.prepare('SELECT COUNT(*) FROM panels').pluck().get(), 0);
    assert.equal(collectText(bot.rest.find('POST', /\/messages$/)[0].body.components), '### **ياخي ما عندك صلاحية**');
    await bot.openPanel(IDS.member);
    assert.equal(bot.rest.find('POST', /\/messages$/).length, 1, 'the refusal is not repeated at once');
  });

  test('the server logo appears on no other panel', async () => {
    const { bot } = await withPanel();
    for (const name of PANELS.filter(panel => panel !== 'help')) {
      const payload = bot.router.render(name, { guild: bot.guild, user: { id: IDS.mainOwner } });
      assert.ok(!flatten(payload.components.map(component => component.toJSON())).some(({ type }) => type === 11), name);
    }
  });
});

describe('all panels', () => {
  test('are valid Components V2 messages in bold text without footer, embed or emoji characters', async () => {
    const { bot } = await withPanel();
    for (const name of PANELS) {
      const payload = bot.router.render(name, { guild: bot.guild, user: { id: IDS.mainOwner } });
      assert.equal(payload.flags & V2, V2);
      assert.deepEqual(Object.keys(payload).sort(), ['allowedMentions', 'components', 'flags']);
      const components = flatten(payload.components.map(component => component.toJSON()));
      assert.ok(components.length <= 40);
      assert.equal(components[0].type, 17);
      assert.equal(components[0].accent_color, undefined);
      for (const { content } of components.filter(({ type }) => type === 10)) {
        for (const line of content.split('\n')) assert.match(line, /^(?:#{1,3} )?(?:<:\w+:\d+> )?\*\*.+\*\*$/);
      }
      assert.doesNotMatch(JSON.stringify(components), /\p{Extended_Pictographic}/u);
    }
  });

  test('protection panel shows the requested lines and buttons', async () => {
    const { bot, click } = await withPanel();
    await click('help:choose', ['protection']);
    const panel = shownPanel(bot);
    assert.equal(collectText(panel.components).trim(), [
      '# **حماية الصور**', '**الحماية : شغالة**', '**النوع : فحص متقدم**', '**الليمت : 1**', '**العقوبة : باند**', '**اللوقات : لسى ما تستبت**'
    ].join('\n'));
    assert.deepEqual(flatten(panel.components).filter(({ type }) => type === 2).map(({ label }) => label),
      ['حد الليمت', 'حدد النوع', 'تستيب اللوقات', 'حدد العقوبة', 'الاستثناءات', 'اعدادات الفحص', 'طفي الحماية', 'رجوع']);
  });

  test('every button and menu has a working handler', async () => {
    const { bot, click } = await withPanel();
    const values = {
      'help:choose': ['list-owners'], 'scan:choose': ['deep'], 'punishment:choose': ['kick'], 'policy:choose': ['scam'], 'categories:choose': ['trading'],
      'layers:choose': ['ocr', 'qr'], 'exempt:member': [IDS.other], 'exempt:role': [IDS.trustedRole], 'exempt:channel': [IDS.news]
    };
    const used = new Set();
    for (const name of PANELS) {
      const components = flatten(bot.router.render(name, { guild: bot.guild, user: { id: IDS.mainOwner } }).components.map(component => component.toJSON()));
      for (const { custom_id: customId, type } of components.filter(component => component.custom_id)) {
        if (used.has(customId)) continue;
        used.add(customId);
        const before = bot.rest.requests.length;
        await click(customId, values[customId], { type });
        const answers = bot.rest.requests.slice(before);
        assert.ok(answers.some(({ route }) => /\/callback$/.test(route)), `${customId} was not answered`);
        assert.doesNotMatch(JSON.stringify(answers), /يوه فيه شي ما زبط/, customId);
        bot.settings.update(IDS.guild, { enabled: true, policy: 'strict' });
      }
    }
    assert.ok(used.size >= 19, `only ${used.size} controls were found`);
  });
});

describe('authorization', () => {
  test('nobody controls the panel of somebody else, custom IDs grant nothing', async () => {
    const { bot, message } = await withPanel();
    bot.owners.add(IDS.secondOwner, IDS.mainOwner);
    await bot.click({ userId: IDS.secondOwner, message, customId: 'power:off' });
    assert.equal(lastNotice(bot), 'ذي اللوحة مو لك');
    await bot.click({ userId: IDS.member, message, customId: 'power:off' });
    assert.equal(lastNotice(bot), 'ياخي ما عندك صلاحية');
    await bot.submit({ userId: IDS.member, message, customId: 'owner:add', fields: { userId: IDS.member } });
    assert.equal(lastNotice(bot), 'ياخي ما عندك صلاحية');
    assert.equal(bot.settings.get(IDS.guild).enabled, true);
    assert.equal(bot.owners.isOwner(IDS.member), false);
  });

  test('a removed owner loses the open panel at once', async () => {
    const bot = await createTestBot();
    bot.owners.add(IDS.secondOwner, IDS.mainOwner);
    const message = await bot.openPanel(IDS.secondOwner);
    bot.owners.remove(IDS.secondOwner, IDS.mainOwner);
    await bot.click({ userId: IDS.secondOwner, message, customId: 'power:off' });
    assert.equal(lastNotice(bot), 'ياخي ما عندك صلاحية');
    assert.equal(bot.settings.get(IDS.guild).enabled, true);
  });

  test('additional owners manage the protection but not the owners', async () => {
    const bot = await createTestBot();
    bot.owners.add(IDS.secondOwner, IDS.mainOwner);
    const message = await bot.openPanel(IDS.secondOwner);
    await bot.click({ userId: IDS.secondOwner, message, customId: 'power:off' });
    assert.equal(bot.settings.get(IDS.guild).enabled, false);
    await bot.click({ userId: IDS.secondOwner, message, customId: 'help:choose', values: ['add-owner'] });
    assert.equal(lastNotice(bot), 'ياخي ما عندك صلاحية');
    await bot.submit({ userId: IDS.secondOwner, message, customId: 'owner:add', fields: { userId: IDS.other } });
    assert.equal(bot.owners.isOwner(IDS.other), false);
  });
});

describe('owners', () => {
  test('adding and removing works, answers in Arabic and is logged', async () => {
    const { bot, click, submit } = await withPanel();
    await bot.logSetup.setup(bot.guild);
    await click('help:choose', ['add-owner']);
    const { type, data } = callbacks(bot).at(-1);
    assert.equal(type, 9);
    assert.equal(data.components[0].label, 'حط الايدي يالمزيون');

    await submit('owner:add', { userId: IDS.secondOwner });
    assert.equal(lastNotice(bot), 'ابشر ضفته لك');
    await submit('owner:add', { userId: `<@${IDS.secondOwner}>` });
    assert.equal(lastNotice(bot), 'تراه اونر من قبل');
    await submit('owner:add', { userId: '12345678901234567x' });
    assert.equal(lastNotice(bot), 'الايدي ذا غلط');
    await submit('owner:add', { userId: '999999999999999999' });
    assert.equal(lastNotice(bot), 'ما لقيت احد بالايدي ذا');
    await submit('owner:remove', { userId: IDS.mainOwner });
    assert.equal(lastNotice(bot), 'الاونر الاساسي ما ينشال');
    await submit('owner:remove', { userId: IDS.other });
    assert.equal(lastNotice(bot), 'ذا مو اونر اصلا');
    await submit('owner:remove', { userId: IDS.secondOwner });
    assert.equal(lastNotice(bot), 'تم شلته');
    await bot.logs.flush();
    const entry = title => `# **@${title}**\n**User : <@${IDS.secondOwner}>**\n**iD : ${IDS.secondOwner}**\n**By : <@${IDS.mainOwner}>**`;
    assert.deepEqual(bot.logTexts('owner-logs'), [entry('Owner Added'), entry('Owner Removed')]);
  });

  test('the list shows real mentions and IDs', async () => {
    const { bot, click } = await withPanel();
    bot.owners.add(IDS.secondOwner, IDS.mainOwner);
    await click('help:choose', ['list-owners']);
    const text = collectText(shownPanel(bot).components);
    for (const id of [IDS.mainOwner, IDS.secondOwner]) assert.ok(text.includes(`<@${id}> ${id}`));
  });
});

describe('settings', () => {
  test('are stored at once, logged and survive a restart', async () => {
    const database = openDatabase(':memory:');
    const { bot, click, submit } = await withPanel({ database });
    await bot.logSetup.setup(bot.guild);
    await submit('limit:set', { limit: '٣' });
    assert.equal(lastNotice(bot), 'تممم عدلت لك الليمت');
    await click('scan:choose', ['deep']);
    await click('punishment:choose', ['timeout']);
    await click('policy:choose', ['scam']);
    await click('layers:choose', ['ocr', 'visual']);
    await submit('thresholds:set', { enforceThreshold: '95', reviewThreshold: '50', correlationSeconds: '300' });
    await click('power:off');
    assert.equal(lastNotice(bot), 'خلاص طفيتها');
    bot.owners.add(IDS.secondOwner, IDS.mainOwner);
    await bot.logs.flush();
    assert.ok(bot.logTexts('settings-logs').includes(`# **@Settings Updated**\n**User : <@${IDS.mainOwner}>**\n**iD : ${IDS.mainOwner}**\n**Type : Protection Limit**\n**Old : 1**\n**New : 3**`));

    const restarted = await createTestBot({ database });
    const { enabled, limit, scan, punishment, policy, layers, enforceThreshold, reviewThreshold, correlationSeconds } = restarted.settings.get(IDS.guild);
    assert.deepEqual({ enabled, limit, scan, punishment, policy, layers, enforceThreshold, reviewThreshold, correlationSeconds }, {
      enabled: false, limit: 3, scan: 'deep', punishment: 'timeout', policy: 'scam', layers: ['ocr', 'visual'], enforceThreshold: 95, reviewThreshold: 50, correlationSeconds: 300
    });
    assert.equal(restarted.owners.isOwner(IDS.secondOwner), true);
    assert.deepEqual(restarted.settings.logChannels(IDS.guild), bot.settings.logChannels(IDS.guild));
  });

  test('impossible values are refused', async () => {
    const { bot, click, submit } = await withPanel();
    for (const limit of ['0', '21', 'abc', '-1']) {
      await submit('limit:set', { limit });
      assert.equal(lastNotice(bot), 'حط رقم من 1 الى 20');
    }
    await submit('thresholds:set', { enforceThreshold: '80', reviewThreshold: '80', correlationSeconds: '60' });
    assert.equal(lastNotice(bot), 'حد المراجعة لازم يكون اقل من حد العقوبة');
    await click('layers:choose', ['qr']);
    assert.equal(lastNotice(bot), 'لازم تخلي قراية النص او المطابقة البصرية');
    await click('exempt:role', [IDS.guild], { type: 6 });
    assert.equal(lastNotice(bot), 'ما ينفع تستثني الكل');
    assert.equal(bot.settings.exemptions(IDS.guild).role.size, 0);
    assert.equal(bot.settings.get(IDS.guild).limit, 1);
  });

  test('exemptions take effect and can be cleared', async () => {
    const { bot, click } = await withPanel();
    await click('exempt:member', [IDS.member], { type: 5 });
    await bot.post({ attachments: [picture('scam')] });
    assert.deepEqual(bot.scanned, []);
    await click('exempt:member', [], { type: 5 });
    await bot.post({ attachments: [picture('scam')] });
    assert.deepEqual(bot.scanned, ['scam']);
  });
});

describe('log setup', () => {
  const created = bot => bot.rest.find('POST', /\/guilds\/\d+\/channels$/).map(({ body }) => body);

  test('creates the private category with six channels exactly once', async () => {
    const { bot, click, message } = await withPanel();
    await Promise.all([click('logs:setup'), bot.click({ userId: IDS.mainOwner, message, customId: 'logs:setup' })]);
    assert.deepEqual(created(bot).map(({ name }) => name),
      ['PROTECTION LOGS', 'image-logs', 'punishment-logs', 'settings-logs', 'owner-logs', 'review-logs', 'security-logs']);
    for (const { permission_overwrites: overwrites } of created(bot)) {
      assert.deepEqual(overwrites[0], { id: IDS.guild, type: 0, allow: '0', deny: String(PermissionFlagsBits.ViewChannel) });
      assert.ok(overwrites.some(({ id }) => id === IDS.application) && overwrites.some(({ id }) => id === IDS.mainOwner));
      assert.equal(overwrites.length, 3);
    }
    await click('logs:setup');
    assert.equal(lastNotice(bot), 'اللوقات متستبة من قبل');
    assert.equal(created(bot).length, 7);
  });

  test('a missing channel is created again, a public one is closed, nothing is deleted', async () => {
    const { bot, click } = await withPanel();
    await bot.logSetup.setup(bot.guild);
    const stored = { ...bot.settings.logChannels(IDS.guild) };
    bot.discord.channels.delete(stored['image-logs']);
    bot.guild.channels.cache.delete(stored['image-logs']);
    const opened = { ...bot.discord.channels.get(stored['owner-logs']), permission_overwrites: [] };
    bot.discord.channels.set(opened.id, opened);
    await click('logs:setup');
    assert.equal(created(bot).length, 8);
    const now = bot.settings.logChannels(IDS.guild);
    assert.notEqual(now['image-logs'], stored['image-logs']);
    assert.equal(now['owner-logs'], stored['owner-logs']);
    assert.ok(bot.discord.channels.get(stored['owner-logs']).permission_overwrites.length >= 3);
    assert.equal(bot.rest.find('DELETE', /\/channels\/\d+$/).length, 0);
  });

  test('asks for permissions when they are missing', async () => {
    const { bot, click } = await withPanel({ world: { permissions: BOT_PERMISSIONS & ~PermissionFlagsBits.ManageChannels } });
    await click('logs:setup');
    assert.equal(lastNotice(bot), 'عطني صلاحيات اول');
    assert.equal(created(bot).length, 0);
  });

  test('new owners get access to the logs and removed owners lose it', async () => {
    const { bot, submit } = await withPanel();
    await bot.logSetup.setup(bot.guild);
    const reviewers = () => bot.discord.channels.get(bot.settings.logChannels(IDS.guild)['review-logs']).permission_overwrites.map(({ id }) => id);
    await submit('owner:add', { userId: IDS.secondOwner });
    await bot.settle();
    assert.ok(reviewers().includes(IDS.secondOwner));
    await submit('owner:remove', { userId: IDS.secondOwner });
    await bot.settle();
    assert.ok(!reviewers().includes(IDS.secondOwner));
  });

  test('channels without permissions are reported', async () => {
    const bot = await createTestBot();
    await bot.logSetup.setup(bot.guild);
    bot.coverage.report(bot.guild);
    bot.coverage.report(bot.guild);
    await bot.logs.flush();
    assert.equal(bot.logTexts('security-logs').length, 1);
    assert.match(bot.logTexts('security-logs')[0], new RegExp(`Channels : <#${IDS.hidden}>\\*\\*`));
  });
});

describe('reviews', () => {
  async function reviewed(name) {
    const bot = await createTestBot();
    await bot.logSetup.setup(bot.guild);
    const original = await bot.post({ attachments: [picture(name)] });
    const channel = bot.settings.logChannels(IDS.guild)[name === 'scam' ? 'image-logs' : 'review-logs'];
    const { body } = bot.rest.find('POST', new RegExp(`/channels/${channel}/messages$`)).at(-1);
    const message = bot.discord.rawMessage({ channelId: channel, userId: IDS.application, components: body.components, flags: body.flags });
    const buttons = flatten(body.components).filter(({ type }) => type === 2);
    const press = (label, userId = IDS.mainOwner) => bot.click({ userId, message, customId: buttons.find(button => button.label === label).custom_id });
    return { bot, original, buttons, press };
  }

  test('confirming removes the picture and stores a reference, but punishes nobody', async () => {
    const { bot, original, press } = await reviewed('uncertain');
    await press('Confirm');
    assert.equal(lastNotice(bot), 'تممم حفظتها');
    assert.ok(bot.rest.find('DELETE', new RegExp(`/messages/${original.id}$`)).length === 1);
    assert.equal(bot.rest.find('PUT', /bans/).length, 0);
    const [reference] = bot.references.list();
    assert.deepEqual([reference.label, reference.safe], ['CRYPTO_SCAM', false]);
  });

  test('a wrong classification can be corrected', async () => {
    const { bot, press } = await reviewed('scam');
    await press('Mark Safe');
    assert.equal(bot.references.list()[0].safe, true);
    const [{ body }] = bot.rest.find('PATCH', /\/messages\/%40original$/);
    assert.deepEqual(body.components[0].components.map(({ type }) => type), [10, 14, 10], 'no empty line stays behind the buttons');
  });

  test('a log message has a large title and a line over its whole width', async () => {
    const { bot } = await reviewed('scam');
    for (const { body } of bot.rest.find('POST', /\/messages$/)) {
      const [title, line, content, ...controls] = body.components[0].components;
      assert.match(title.content, /^# (?:<:\w+:\d+> )?\*\*@[\w ]+\*\*$/);
      assert.deepEqual([line.type, line.divider, line.spacing], [14, true, 2]);
      assert.match(content.content, /^\*\*User : /);
      if (controls.length) assert.deepEqual(controls.map(({ type }) => type), [14, 1]);
    }
  });

  test('members cannot approve references', async () => {
    const { bot, press } = await reviewed('uncertain');
    await press('Mark Safe', IDS.member);
    assert.equal(lastNotice(bot), 'ياخي ما عندك صلاحية');
    assert.equal(bot.references.list().length, 0);
  });

  test('log messages contain no picture and no address of the picture', async () => {
    const { bot } = await reviewed('uncertain');
    const text = JSON.stringify(bot.rest.find('POST', /\/messages$/).map(({ body }) => body));
    assert.doesNotMatch(text, /attachments\/|\.png/);
  });
});

describe('icons', () => {
  test('are uploaded once and reused after a restart', async () => {
    const database = openDatabase(':memory:');
    const bot = await createTestBot({ database });
    const uploads = () => bot.rest.find('POST', /\/emojis$/);
    await bot.icons.synchronize(bot.discord.client.application);
    const expected = (await listIcons()).length;
    assert.equal(expected, 31);
    assert.equal(uploads().length, expected);
    assert.match(uploads()[0].body.image, /^data:image\/\w+;base64,/);

    const restarted = await createTestBot({ database });
    restarted.discord.emojis = bot.discord.emojis;
    await restarted.icons.synchronize(restarted.discord.client.application);
    assert.equal(restarted.rest.find('POST', /\/emojis$/).length, 0);
    const message = await restarted.openPanel();
    const [{ options }] = flatten(message.components).filter(({ type }) => type === 3);
    for (const { emoji } of options) assert.ok(bot.discord.emojis.some(({ id, name }) => id === emoji.id && name === emoji.name));
  });

  test('a new name keeps the uploaded icon and its ID', async () => {
    const database = openDatabase(':memory:');
    const bot = await createTestBot({ database });
    await bot.icons.synchronize(bot.discord.client.application);
    const before = bot.discord.emojis.map(({ id }) => id);
    const restarted = await createTestBot({ database });
    restarted.discord.emojis = bot.discord.emojis.map(emoji => ({ ...emoji, name: `old_${emoji.name}` }));
    await restarted.icons.synchronize(restarted.discord.client.application);
    assert.deepEqual(restarted.discord.emojis.map(({ id }) => id), before);
    assert.ok(restarted.discord.emojis.every(({ name }) => /^v_[a-z_]+$/.test(name)));
    assert.match(restarted.icons.text('ban'), /^<:v_ban:\d+> $/);
  });

  test('the interface works without icons and never invents an ID', async () => {
    const bot = await createTestBot();
    bot.rest.fail('POST', /\/emojis$/, 50_035, 400);
    await bot.icons.synchronize(bot.discord.client.application);
    const message = await bot.openPanel();
    assert.doesNotMatch(JSON.stringify(message.components), /emoji|<:/);
  });
});
