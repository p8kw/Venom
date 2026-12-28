// Relations between concepts. Every value is between 0 and 1.

const strength = count => (count ? 1 - 0.45 ** count : 0);
const any = (...values) => 1 - values.reduce((rest, value) => rest * (1 - value), 1);
/** All sides have to be present: a missing one makes the relation 0. */
const all = (...values) => values.reduce((product, value) => product * value, 1) ** (1 / values.length);

export const EMPTY_TEXT = Object.freeze({
  concepts: Object.freeze({}), focus: 0, amounts: Object.freeze([]), domains: Object.freeze({ count: 0, lure: false }),
  lines: Object.freeze([]), words: 0, handle: false, percent: false
});

export function relateConcepts(text, qr) {
  const has = name => strength(text.concepts[name] ?? 0);
  const largest = text.amounts.reduce((maximum, amount) => Math.max(maximum, amount.value), 0);
  const money = largest >= 1_000 ? 1 : largest >= 100 ? 0.8 : largest > 0 ? 0.5 : 0;
  const website = text.domains.lure ? 1 : text.domains.count ? 0.6 : 0;

  const famous = any(has('mrbeast'), has('celebrity'));
  const reward = any(has('giveaway'), has('bonus'));
  const market = any(has('crypto'), has('casino'));
  const action = any(has('register'), has('promoCode'), website);
  const finance = any(market, has('trading'), has('invest'));
  const guarantee = has('guarantee');
  const benign = any(has('education'), has('code'), has('awareness'), has('receipt'), has('community'), has('game'));
  const refused = any(has('verification'), all(has('rejected'), any(money, market)));

  return {
    concepts: Object.fromEntries(Object.entries(text.concepts).map(([name, count]) => [name, strength(count)])),
    money,
    website,
    benign,
    relations: {
      creatorFocus: text.focus,
      creatorOffer: all(has('mrbeast'), any(money, reward, website, market, has('promoCode'), has('partnership'))),
      celebrityGiveaway: all(famous, reward, any(money, has('promoCode'))),
      celebrityMarket: all(famous, any(market, has('invest'), has('trading')), any(action, reward, has('announce'), has('partnership'))),
      celebrityLure: all(famous, website, any(money, reward, has('promoCode'))),
      codeForReward: all(has('promoCode'), any(reward, money), any(market, website, famous, has('register'))),
      registerForReward: all(has('register'), reward, any(money, has('promoCode'), has('casino')), any(market, website, famous)),
      prizeNotice: all(has('giveaway'), money, any(has('balance'), has('withdrawal'), has('promoCode'))),
      guaranteedProfit: all(guarantee, any(finance, money, website)),
      casinoOffer: all(has('casino'), any(reward, has('promoCode'))),
      withdrawalScreen: all(has('withdrawal'), any(money, has('balance')), any(has('completed'), has('transaction'), has('verification'), has('rejected'), has('crypto'))),
      blockedWithdrawal: all(has('withdrawal'), refused),
      transactionScreen: all(any(has('transaction'), all(has('completed'), has('balance'))), any(money, has('completed') * 0.8)),
      walletScreen: all(has('balance'), any(has('crypto'), has('transaction')), money),
      transactionLure: all(any(has('transaction'), has('withdrawal')), any(has('casino'), has('promoCode'), text.domains.lure ? 0.8 : 0, reward)),
      marketTopic: (text.concepts.trading ?? 0) >= 3 ? 1 : 0,
      marketScreen: all(has('trading'), any(money, text.percent ? 0.7 : 0, has('crypto'))),
      marketOffer: all(finance, any(reward, guarantee, has('promoCode'), all(has('register'), any(website, money, has('urgency'))))),
      codeScan: qr ? all(any(reward, guarantee, famous), any(finance, money, website)) : 0
    },
    qr: qr ? any(finance, reward, famous) : 0
  };
}
