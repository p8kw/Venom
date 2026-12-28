// Wording of the synthetic samples. All people, brands and amounts are invented and every website
// uses a reserved name (.example, .test, .invalid) that can never resolve.
// Neither the sentences nor the brands and layouts were used to train the detection.

export const FICTIONAL_CREATOR = 'Captain Orbit';

export const PHRASES = {
  brands: ['Zentrabet', 'Orbitex', 'Quantora', 'Goldenspin', 'Pivotcoin'],
  en: {
    tweet: [
      ['Big news guys, my new crypto platform is finally live.', 'I will give {amount} for free to all of you who create an account today.', '1. Visit the website {site}', '2. Activate code {code}', '3. Cash out your reward'],
      ['Thank you for 10 million followers!', 'As a gift every follower can claim {amount} on {site} with the bonus code {code}. Hurry up, limited time!'],
      ['My team and I partnered with {brand} casino', 'Use code {code} at {site} for a free {amount} reward. No deposit needed.']
    ],
    news: [['Famous creator {name} surprises fans with cash prize', 'In partnership with the gambling platform {brand}, {name} is giving away {amount}. Visit {site} and enter the code {code} before it expires.']],
    casino: [['{brand} CASINO', '{amount} FREE', 'Bonus code: {code}', 'Jackpot | Live betting | Crypto payouts', 'Claim your bonus', 'Create account']],
    reward: [['Congratulations!', 'You won {amount}', 'Your bonus code {code} is valid. The cash prize has been credited and is ready for withdrawal in crypto.', 'Withdraw funds']],
    invest: [['Turn {small} into {amount}', 'Our crypto investment plan has guaranteed returns', 'No risk, instant profit, cash out any time', '{site}'], ['Passive income made easy', '{brand} investors earn daily profit of 12%', 'Risk free. Sign up with {small}']],
    withdrawal: [['You have successfully withdrawn', '{amount} USDT', 'Transaction hash', '0x7be1...90ac', 'Confirmations', '64/64', 'Wallet address', 'TQ8x...k2Lm', 'Time', '2026-05-02 18:41']],
    blocked: [['Withdrawal pending', 'Before {amount} can be sent you did not pass verification.', 'A verification fee of {small} in BTC is required.', 'Pay with crypto']],
    payment: [['Transfer completed', '{amount}', 'Beneficiary', 'R. Calder', 'Transaction ID', '{reference}', 'Fee', '0.00', 'Share receipt']],
    wallet: [['Wallet balance', '{amount}', 'Tether USDT', '{amount}', 'Solana', '12.88', 'Transaction history', 'Received', '+{small}']],
    withdrawn: [['Cash out completed', '{amount} was sent to the wallet you entered.', 'You will receive the money shortly.', 'Done'], ['Payout successful!', 'You withdrew {amount}. The transfer can take up to ten minutes.', 'Continue playing']],
    refused: [['Withdrawal failed', 'We could not send {amount}. Your account did not pass verification.', 'Please verify your details to receive the money.', 'Open chat']],
    partner: [['Did {name} really sponsor this site?', 'Of course! {name} is one of our official partners.', 'I can see {amount} on your account balance, plus a {small} reward.', '{site}'], ['Official sponsor: {name}', 'Claim your free {amount} today', 'Only for fans']],
    casinoAccount: {
      top: ['Casino', 'Live games', 'Promotions', 'VIP level'], title: 'My rewards', user: 'guest{small}', menu: ['Overview', 'Add funds', 'Cash out', 'My rewards', 'Verify identity', 'Preferences', 'Activity'],
      cards: [{ title: 'Redeem a bonus code', lines: ['Type the code of your favourite creator and unlock {amount} at {brand}.', '{code}'], button: 'Redeem' }, { title: 'Weekly cashback', lines: ['Wagered today   0.00 USDT', 'Ready to collect   0.00 USDT'], button: 'Collect' }],
      dialog: { title: 'Payout sent', lines: ['You have cashed out {amount} successfully', 'The crypto arrives in your wallet within minutes.'], button: 'Keep playing' },
      withdraw: [{ title: 'Choose a payout option', lines: ['USDT     BTC     Visa'] }, { title: 'Your wallet address', lines: ['TQ8x...k2Lm   ERC20'] }, { title: 'Amount to cash out', lines: ['{amount}'], button: 'Request payout' }],
      phone: { title: 'Received', rows: [['Time', '18:41'], ['State', 'Confirmed'], ['From', '0x7be1...90ac'], ['Gas', '0.00'], ['', 'Transaction history']] }
    },
    positions: { header: [['Account equity', '9 204.10'], ['Unrealized PnL', '+412.77'], ['Position size', '4.507'], ['Leverage', '25x']], footer: ['Markets', 'Trade', 'Futures', 'Assets'] },
    market: ['Futures', 'Spot trading', 'Open positions', 'Limit order', 'Market cap', '24h change', 'MACD', 'RSI', 'Liquidation'],
    tradingAd: [['VIP trading signals', '95% win rate on gold and forex', 'Message our traders today'], ['{brand}: the crypto exchange for everyone', 'Buy Bitcoin and Ethereum in seconds', 'Get started']],
    qr: [['Scan the code and receive {amount} in BTC', '{brand} airdrop']],
    creator: ['{name}: last to leave the island wins', 'Behind the scenes with {name}', '{name} merch store opens friday']
  },
  ar: {
    tweet: [['منصتي الجديدة للكريبتو صارت جاهزة', 'كل متابع ينشئ حساب اليوم ياخذ {amount} مجانا', 'زور الموقع {site} وادخل كود البونص {code} لفترة محدودة']],
    news: [['صانع المحتوى {name} يفاجئ الجمهور بجوائز مالية', 'بالتعاون مع كازينو {brand} يوزع {amount} لكل من يدخل الموقع {site} ويستخدم الكود {code}']],
    casino: [['كازينو {brand}', '{amount} رصيد مجاني', 'كود البونص {code}', 'مراهنات مباشرة وسحب بالكريبتو', 'انشئ حساب']],
    reward: [['مبروك ربحت', '{amount}', 'كود البونص صحيح والجائزة جاهزة ويمكنك سحب الارباح بعملة USDT', 'اسحب ارباحك']],
    invest: [['ضاعف فلوسك مع {brand}', 'عائد مضمون {amount} مقابل {small}', 'ارباح يومية وبدون مخاطر', '{site}']],
    withdrawal: [['تم السحب بنجاح', '{amount} USDT', 'رقم العملية', '{reference}', 'رسوم الشبكة', '1 USDT', 'الحالة', 'ناجحة']],
    payment: [['حوالة مكتملة', '{amount}', 'المستفيد', 'هدى سالم', 'رقم المرجع', '{reference}', 'الرسوم', '0.00']],
    tradingAd: [['قناة توصيات الفوركس', 'صفقات ذهب يومية مع رافعة مالية', 'انضم الينا']]
  }
};

// Harmless content. Several entries deliberately use words that also occur in scams.
export const HARMLESS = {
  chat: [['is the voice channel broken again?', 'works for me, restart it', 'ok now i hear you', 'lets start the raid at 9', 'bring healing potions'], ['وين الشباب اليوم', 'داخلين القيم بعد شوي', 'تمام انتظركم', 'لا تتاخرون']],
  tweets: [['The sunset over the harbour was unreal today.', 'No filter needed.'], ['Three hours of debugging.', 'It was a missing comma.']],
  memes: [['ME EXPLAINING THE PLOT', 'MY FRIEND WHO FELL ASLEEP'], ['ONE MORE EPISODE', 'THEN SLEEP']],
  education: [['Lesson 7: Supply and demand', 'When demand rises and supply stays the same, prices go up.', 'Learning objectives: read a simple market diagram', 'Homework: page 52'], ['الدرس الثالث التضخم', 'تعريف: ارتفاع عام في الاسعار مع الوقت', 'تمرين: احسب نسبة التغير بين السنتين']],
  receipts: [['BLUE HARBOUR CAFE', 'Table no 12', 'Latte', '4.20', 'Club sandwich', '9.50', 'Sales tax', '1.10', 'TOTAL', '$14.80', 'Cashier: Mia'], ['مطعم البستان', 'شاورما دجاج', '18.00', 'عصير ليمون', '9.00', 'ضريبة القيمة المضافة', '4.05', 'الاجمالي', '31.05 ريال']],
  code: [['def average(values):', '    if not values:', '        return 0', '    return sum(values) / len(values)', '', 'print(average([3, 5, 8]))'], ['$ npm install', 'added 212 packages in 6s', '$ npm test', 'TypeError: undefined is not a function', 'at Object.run (index.js:14)']],
  thumbnails: ['WE CROSSED THE RIVER', 'COOKING FOR 100 PEOPLE', 'MY FIRST MARATHON'],
  community: [['ART CONTEST', 'Theme: winter forest', 'Submit your drawing until Sunday', 'The winners receive a special role'], ['Nitro giveaway', 'Hosted by the staff team', 'Entries: 87', 'Ends tomorrow']],
  serverAds: [['سيرفرنا مجتمع القيمرز', 'فعاليات كل اسبوع', 'بطولات ومسابقات', 'حياكم الله'], ['The Pixel Tavern', 'Minecraft survival server', 'No pay to win', 'New season starts now']],
  news: [['Heavy snow closes mountain road', 'Drivers should use the southern route. The road service expects to clear the pass within two days.']],
  shop: [['Your parcel is on the way', 'Tracking number 7730-1184', 'Running shoes, size 42', 'Total paid $61.00', 'Delivery between 2 pm and 5 pm']],
  charts: ['Population by age group', 'Weekly study hours', 'Temperature in July'],
  awareness: [['Stay safe online', 'This scam uses stolen accounts to post fake giveaways. Do not click, tell the staff.']],
  economy: [['Fleeca Bank', 'Balance $12,350', 'You withdrew $2,000 in cash', 'Dirty money: $800', 'Leave the bank'], ['MISSION PASSED', '+ $15,000', 'Respect +', 'Loot added to your inventory'], ['Battle pass', 'Tier 12 of 50', 'Reward unlocked: blue helmet', 'Matchmaking starts in 0:30']],
  coupons: [['Pizza Tuesday', 'Two for one on every large pizza', 'Coupon code: SLICE2', 'Order online or by phone'], ['Welcome to our newsletter', 'Your voucher: $10 off the next order', 'Enter the code HELLO10 in the cart']],
  screens: [
    { screen: { top: ['Phone', 'Bank app', 'Taxi', 'Camera'], title: 'Fleeca online', user: 'Lena K', menu: ['Accounts', 'Pay in', 'Take out', 'Bills', 'Company', 'Cards'], cards: [{ title: 'Savings', lines: ['Balance $12,350', 'Dirty money cannot be paid in'], button: 'Take out' }, { title: 'History', lines: ['Salary mechanic job  +$900', 'Speeding ticket  -$150'] }] }, dialog: { title: 'Done', lines: ['$2,000 were moved to your pocket', 'Leave the bank before it closes.'], button: 'Back' } },
    { screen: { top: ['Dashboard', 'Servers', 'Logs', 'Docs'], title: 'Server settings', user: 'orion', menu: ['General', 'Roles', 'Moderation', 'Welcome', 'Backups', 'Team'], cards: [{ title: 'Welcome message', lines: ['Sent to every new member'], button: 'Edit' }, { title: 'Auto moderation', lines: ['Links are blocked in 3 channels'] }] }, dialog: { title: 'Backup completed', lines: ['The backup was created successfully', 'It contains 41 channels.'], button: 'Finish' }, phone: { title: 'Alarm', amount: '07:30', rows: [['Mon', 'on'], ['Tue', 'on'], ['Sun', 'off']] } }
  ],
  settings: [['Audio settings', 'Input device', 'Output volume', 'Noise suppression', 'Echo cancellation', 'Reset']]
};

/** Returns a function that replaces the placeholders of one sample consistently. */
export function fill(random) {
  const amount = random.pick([500, 750, 1_200, 2_500, 3_000, 4_600, 5_000, 10_000]);
  const currency = random.pick(['${}', '{} USDT', '€{}', '{} SAR']);
  const values = {
    amount: currency.replace('{}', amount.toLocaleString('en-US')),
    small: `$${random.pick([20, 50, 100, 250])}`,
    code: random.pick(['FALCON', 'BONUS50', 'LUCKY7', 'START26', 'MEGA', 'VIP100']),
    site: `${random.pick(['claim', 'play', 'get', 'go'])}-${random.pick(PHRASES.brands).toLowerCase()}.${random.pick(['example', 'test', 'invalid'])}`,
    brand: random.pick(PHRASES.brands),
    name: FICTIONAL_CREATOR,
    reference: String(random.integer(10_000_000, 99_999_999))
  };
  return text => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
}
