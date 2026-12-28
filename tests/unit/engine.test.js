import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { POLICY } from '../../config/protection.js';
import { ImageIntelligence } from '../../src/engine/canvas.js';
import { scoreLooks, unpackLooks } from '../../src/engine/ai/learnedLook.js';
import { relateConcepts } from '../../src/engine/ai/semanticAnalyzer.js';
import { classify } from '../../src/engine/classifier.js';
import { evaluateModel, measureSupport } from '../../src/engine/confidence.js';
import { ImageCorrelator } from '../../src/engine/correlation/multiImage.js';
import { decide } from '../../src/engine/detection.js';
import { hammingDistance } from '../../src/engine/hashing/perceptual.js';
import { fingerprint } from '../../src/engine/hashing/regional.js';
import { toReadingOrder } from '../../src/engine/ocr/engine.js';
import { analyzeText, findDomains, normalizeText } from '../../src/engine/ocr/textAnalyzer.js';
import { scoreCandlesticks } from '../../src/engine/vision/candlesticks.js';
import { findPriceAxis } from '../../src/engine/vision/layoutDetector.js';
import { chooseFrames } from '../../src/engine/vision/frameAnalyzer.js';
import { NormalizedFrame, toGrayscale } from '../../src/engine/vision/normalizer.js';
import { detectQr } from '../../src/engine/vision/qrDetector.js';
import { compareFingerprints, matchReferences } from '../../src/engine/vision/visualMatcher.js';
import { guildDefaults } from '../../config/defaults.js';
import { Sketch } from '../simulation/drawing.js';
import { drawQr } from '../simulation/prohibitedTemplates.js';
import { Random } from '../simulation/random.js';
import { drawing } from '../support/pictures.js';
import { analysis } from '../support/scriptedAnalyses.js';

const lines = (...texts) => texts.map((text, index) => ({ text, confidence: 0.99, x: 0.5, y: 0.1 + index * 0.1, w: 0.6, h: 0.05 }));
const concepts = (...texts) => analyzeText(lines(...texts)).concepts;

function gray(canvas) {
  const { width, height } = canvas;
  const frame = new NormalizedFrame(Buffer.from(canvas.getContext('2d').getImageData(0, 0, width, height).data), width, height);
  return { gray: toGrayscale(frame.rgb()), width, height };
}
const fingerprintOf = canvas => { const view = gray(canvas); return fingerprint(view.gray, view.width, view.height); };

describe('text', () => {
  test('normalises tricks with characters', () => {
    assert.equal(normalizeText('مُـكافـأة'), normalizeText('مكافاه'));
    assert.equal(normalizeText('Ｗithdraw'), normalizeText('withdraw'));
  });

  test('recognises concepts in English and Arabic', () => {
    assert.ok(concepts('Enter the promo code START26').promoCode);
    assert.ok(concepts('Withdrawal successful').withdrawal);
    assert.ok(concepts('استخدم الكود واستلم المكافأة').bonus);
    assert.ok(concepts('كازينو العملات الرقمية').casino);
    assert.deepEqual(concepts('good morning everyone'), {});
  });

  test('finds addresses without opening them and knows harmless ones', () => {
    assert.deepEqual(findDomains('go to claim-reward.example now'), { count: 1, lure: true });
    assert.equal(analyzeText(lines('mrbeast.store')).domains.lure, false);
    assert.equal(findDomains('version 1.2 and 3.5 stars').count, 0);
  });

  test('puts Arabic glyphs into reading order and keeps numbers', () => {
    assert.equal(toReadingOrder([...'100 ', ...[...'مكافاة'].reverse()]), 'مكافاة100 ');
    assert.equal(toReadingOrder([...'مرحبا'].reverse()), 'مرحبا');
  });
});

describe('relations', () => {
  const relate = (...texts) => relateConcepts(analyzeText(lines(...texts)), null).relations;

  test('one suspicious word alone is no relation', () => {
    for (const word of ['crypto', 'MrBeast', 'giveaway', 'bonus', 'withdraw', 'promo code']) {
      assert.ok(Object.values(relate(word)).every(value => value === 0), word);
    }
  });

  test('words cut off by the border of the picture still count', () => {
    const cropped = (text, x, w) => analyzeText([{ text, confidence: 0.99, x, y: 0.4, w, h: 0.05 }]).concepts;
    assert.ok(cropped('you did not pass verificat', 0.6, 0.8).verification, 'cut on the right');
    assert.ok(cropped('thdrawal of $2,500', 0.3, 0.6).withdrawal, 'cut on the left');
    assert.ok(!cropped('you did not pass verificat', 0.5, 0.6).verification, 'not at the border');
    assert.ok(concepts('Enter the promo coda here').promoCode, 'one misread letter');
  });

  test('a picture about MrBeast is told apart from a passing mention', () => {
    const chat = (...texts) => analyzeText(texts.map(([text, h], index) => ({ text, confidence: 0.99, x: 0.4, y: 0.1 + index * 0.1, w: 0.5, h }))).focus;
    assert.equal(chat(['did you see the new mrbeast video', 0.03], ['yes', 0.03], ['it was fun', 0.03]), 0);
    assert.equal(chat(['Is Mr. Beast partnered with you?', 0.03], ['Yes, Mr Beast is our partner', 0.03]), 1);
    assert.equal(chat(['#MrBeastHelp', 0.09], ['write to us', 0.03], ['any time', 0.03]), 1);
  });

  test('a warning about a scam is never called fraud', () => {
    const features = { 'relation.celebrityLure': 0.9, 'relation.transactionLure': 0.9, 'context.website': 1 };
    assert.ok(classify(features).scam.support >= 2);
    assert.equal(classify({ ...features, 'concept.awareness': 0.55 }).scam.support, 1);
  });

  test('the parts of a campaign form one', () => {
    const relations = relate('MrBeast is giving away $2,500 to everyone', 'Register at vexspin.example with promo code START26');
    assert.ok(relations.celebrityGiveaway > 0.5);
    assert.ok(relations.codeForReward > 0.5);
  });
});

describe('evidence', () => {
  test('a relation counts twice, a word once and weak signs nothing', () => {
    assert.equal(measureSupport(['relation.x'], { 'relation.x': 0.8 }).count, 2);
    assert.equal(measureSupport(['concept.x', 'visual.a', 'layout.b'], { 'concept.x': 0.5, 'visual.a': 0.1, 'layout.b': 0.2 }).count, 1);
  });

  test('the look of a picture is one sign, however many ways it was measured', () => {
    const names = ['look.campaign', 'visual.a', 'concept.x'];
    assert.equal(measureSupport(names, { 'look.campaign': 0.99, 'visual.a': 0.9 }).count, 1);
    assert.equal(measureSupport(names, { 'look.campaign': 0.99, 'concept.x': 0.5 }).count, 2);
    assert.equal(measureSupport(names, { 'look.campaign': 0.4, 'concept.x': 0.5 }).count, 1);
  });

  test('a name in large letters is the topic, also when every word is read on its own', () => {
    const words = (names, height) => names.map((text, index) => ({ text, confidence: 0.99, x: 0.5, y: 0.1 + index * 0.15, w: 0.4, h: height }));
    assert.equal(analyzeText(words(['Mr', 'Beast', 'opens', 'a', 'store'], 0.12)).focus, 1);
    assert.equal(analyzeText(words(['did you see the new mrbeast video', 'yes it was fun', 'see you at nine'], 0.04)).focus, 0);
  });

  test('a withdrawal alone is no fraud, the sentences of the campaign are', () => {
    const judge = (look, ...texts) => new ImageIntelligence({}).interpret([{ lines: lines(...texts), groups: {}, looks: { campaign: look }, layout: { candles: 0, panels: [] }, qr: null }]).targets.scam;
    assert.ok(judge(0.8, 'Withdrawal successful', '250 USDT', 'Network fee 1 USDT', 'Status completed').support < 2);
    const campaign = judge(0.8, 'Withdrawal Success!', 'Your Withdrawal of $2700.00 Was Successfully!', 'The money will be transferred to your specified wallet.');
    assert.ok(campaign.support >= 2 && campaign.confidence >= 0.9, JSON.stringify(campaign));
  });

  test('a clear look asks for a review and never punishes', () => {
    const { scam, trading } = classify({ 'look.campaign': 0.97, 'look.trading': 0.97 });
    for (const { confidence, support } of [scam, trading]) {
      assert.ok(confidence * 100 > guildDefaults.reviewThreshold && confidence * 100 < 80);
      assert.equal(support, 1);
    }
    assert.ok(classify({ 'look.campaign': 0.7 }).scam.confidence < 0.6);
  });

  test('a price scale is told apart from other columns of numbers', () => {
    const column = values => values.map((text, index) => ({ text, x: 0.92, y: 0.1 + index * 0.1 }));
    assert.ok(findPriceAxis(column(['3,425.000', '3,422.500', '3,420.000', '3,417.500', '3,415.000', '3,412.500'])) > 0.45);
    assert.equal(findPriceAxis(column(['100', '80', '60', '40', '20', '0'])), 0);
    assert.equal(findPriceAxis(column(['2015', '2014', '2013', '2012', '2011', '2010'])), 0);
    assert.equal(findPriceAxis(column(['12.50', '3.99', '101.00', '7.25', '45.10', '8.00'])), 0);
  });

  test('a learned look survives being stored', () => {
    const weights = Float32Array.from([2, -1, 0.5]);
    const [look] = unpackLooks({ campaign: { bias: 0.25, scale: [2, -1], weights: Buffer.from(weights.buffer).toString('base64') } });
    const { campaign } = scoreLooks(Float32Array.from([1, 0, 1]), [look]);
    assert.ok(Math.abs(campaign - 1 / (1 + Math.exp(-(2 * 2.75 - 1)))) < 1e-9);
  });

  test('supporting evidence never lowers a probability', () => {
    const model = { bias: -2, weights: { a: 3 }, scale: [1.2, 0] };
    assert.ok(evaluateModel(model, { a: 1 }) > evaluateModel(model, {}));
  });
});

describe('decision', () => {
  const settings = { ...guildDefaults };

  test('needs confidence and two pieces of evidence', () => {
    const verdict = (confidence, support) => decide(settings, analysis('x', { targets: { trading: [confidence, support] }, reasons: { TRADING_CONTENT: [confidence, support] } }));
    assert.equal(verdict(0.97, 2).policyViolation, true);
    assert.equal(verdict(0.97, 1).policyViolation, false);
    assert.equal(verdict(0.97, 1).requiresReview, true);
    assert.equal(verdict(0.75, 3).requiresReview, true);
    assert.equal(verdict(0.3, 3).requiresReview, false);
  });

  test('separates a policy violation from proven fraud and has the documented form', () => {
    const chart = decide(settings, analysis('x', { targets: { trading: [0.97, 3] }, reasons: { TRADING_CONTENT: [0.97, 3] } }));
    assert.equal(chart.policyViolation, true);
    assert.equal(chart.scamDetected, false);
    for (const key of ['category', 'confidence', 'policyViolation', 'scamDetected', 'requiresReview', 'evidence', 'processingTimeMs']) assert.ok(key in chart, key);
    assert.equal(decide({ ...settings, policy: POLICY.SCAM }, analysis('x', { targets: { trading: [0.97, 3] }, reasons: { TRADING_CONTENT: [0.97, 3] } })).policyViolation, false);
  });
});

describe('fingerprints', () => {
  test('survive scaling and compression but separate different pictures', async () => {
    const original = fingerprintOf(drawing(640, 400));
    assert.ok(compareFingerprints(original, fingerprintOf(drawing(400, 250))) > 0.8);
    const other = drawing(640, 400);
    const context = other.getContext('2d');
    for (let index = 0; index < 40; index++) {
      context.fillStyle = index % 2 ? '#000' : '#fff';
      context.fillRect((index * 97) % 600, (index * 53) % 380, 70, 45);
    }
    assert.equal(compareFingerprints(original, fingerprintOf(other)), 0);
    assert.equal(hammingDistance('ffffffffffffffff', '0000000000000000'), 64);
  });

  test('a uniform picture never matches a reference', () => {
    const plain = drawing(100, 100);
    plain.getContext('2d').fillRect(0, 0, 100, 100);
    const mark = fingerprintOf(plain);
    assert.equal(matchReferences([{ fingerprint: mark, embedding: null }], { fingerprint: mark, embedding: null }), null);
  });
});

describe('frames', () => {
  test('a short hidden frame is chosen', () => {
    const calm = new Uint8Array(1024).fill(20);
    const hidden = new Uint8Array(1024).fill(220);
    const thumbs = Array.from({ length: 30 }, (_, index) => (index === 17 ? hidden : calm));
    assert.deepEqual(chooseFrames(thumbs, Array(30).fill(100), 4), [0, 17]);
  });

  test('the number of frames is limited', () => {
    const thumbs = Array.from({ length: 60 }, (_, index) => new Uint8Array(64).fill((index * 41) % 255));
    assert.equal(chooseFrames(thumbs, Array(60).fill(50), 4).length, 4);
  });
});

describe('candlestick charts', () => {
  const theme = { background: '#ffffff', text: '#111111' };
  const score = draw => {
    const sketch = new Sketch(640, 420, new Random(5), theme);
    draw(sketch);
    const { width, height } = sketch;
    return scoreCandlesticks(new NormalizedFrame(Buffer.from(sketch.context.getImageData(0, 0, width, height).data), width, height).scaled(640));
  };

  test('are found in any colour, also beside an order book', () => {
    for (const style of [{ up: '#26a69a', down: '#ef5350' }, { up: '#111111', down: '#111111', hollow: true }, { up: '#2563eb', down: '#2563eb' }]) {
      const result = score(sketch => {
        sketch.candles(10, 20, 460, 360, { ...style, count: 48 });
        for (let row = 0; row < 12; row++) sketch.text(`${41 + row},${120 + row * 7}.5`, 510, 40 + row * 24, { size: 14, maximum: 100 });
      });
      assert.ok(result > 0.8, `${JSON.stringify(style)} ${result}`);
    }
  });

  test('ordinary bar charts and pages of text are none', () => {
    const colors = ['#16a34a', '#dc2626', '#2563eb'];
    assert.ok(score(sketch => {
      for (let bar = 0; bar < 36; bar++) sketch.box(20 + bar * 16, 380 - (bar * 53) % 300, 11, (bar * 53) % 300 + 10, colors[bar % 3]);
    }) < 0.2);
    assert.ok(score(sketch => {
      for (let row = 0; row < 14; row++) sketch.text('Water boils at a lower temperature on high mountains', 20, 20 + row * 27, { size: 18 });
    }) < 0.2);
  });
});

test('a QR code is decoded into text and nothing else happens', () => {
  const canvas = drawing(400, 400);
  const context = canvas.getContext('2d');
  drawQr({ box: (x, y, width, height, color) => { context.fillStyle = color; context.fillRect(x, y, width, height); } }, 'https://claim-reward.example/x', 60, 60, 280);
  const view = gray(canvas);
  assert.match(JSON.stringify(detectQr(view.gray, view.width, view.height)), /claim-reward\.example/);
});

describe('correlation', () => {
  const add = (correlator, userId, name, targets, now = 1_000) =>
    correlator.add({ guildId: '1', userId, messageId: name, channelId: '9', analysis: analysis(name, { targets }), windowMs: 60_000, now });

  test('expires with the time window', () => {
    const correlator = new ImageCorrelator();
    add(correlator, 'a', 'one', { mrbeast: [0.9, 2], scam: [0.4, 1] }, 0);
    assert.equal(add(correlator, 'a', 'two', { promotion: [0.9, 2], transaction: [0.9, 2], scam: [0.4, 1] }, 61_000), null);
  });

  test('the same picture twice is no additional evidence', () => {
    const correlator = new ImageCorrelator();
    add(correlator, 'a', 'one', { mrbeast: [0.9, 2], promotion: [0.9, 2], scam: [0.4, 1] });
    assert.equal(add(correlator, 'a', 'one', { mrbeast: [0.9, 2], promotion: [0.9, 2], scam: [0.4, 1] }), null);
  });
});

describe('analysis', () => {
  const mark = fingerprintOf(drawing(640, 400));
  /** Stand-in for the isolated processes: counts the work and can fail one kind. */
  function engineWith({ fail, references } = {}) {
    const calls = { image: 0, ocr: 0, ai: 0 };
    const cache = new Map();
    const workers = {
      async request(kind, operation, params, input, { onProgress } = {}) {
        calls[kind]++;
        await new Promise(resolve => setTimeout(resolve, 5));
        if (kind === fail) throw Object.assign(new Error('x'), { code: 'WORKER_CRASHED' });
        if (kind === 'image') {
          onProgress({ width: 640, height: 400, partial: false, frames: [{ width: 640, height: 400, fingerprint: mark }] }, [Buffer.alloc(9), Buffer.alloc(9)]);
          if (fail !== 'details') onProgress({ index: 0, layout: { candles: 0, panels: [] }, qr: null }, []);
          return {};
        }
        if (kind === 'ocr') return { lines: [], complete: true };
        return { buffers: [Buffer.from(new Float32Array(768).fill(0.036).buffer)] };
      }
    };
    return { calls, cache, engine: new ImageIntelligence({ workers, cache, references }) };
  }
  const image = { bytes: Buffer.from('picture'), format: 'png' };
  const options = { scan: 'advanced', layers: { ocr: true, visual: true, qr: true } };

  test('identical pictures that arrive together are analysed once', async () => {
    const { engine, calls } = engineWith();
    const results = await Promise.all(Array.from({ length: 8 }, () => engine.analyze(image, options)));
    assert.equal(results.length, 8);
    assert.deepEqual(calls, { image: 1, ocr: 1, ai: 1 });
    assert.equal((await engine.analyze(image, options)).cached, true);
  });

  test('a result with a missing layer is not remembered as clean', async () => {
    const { engine, calls } = engineWith({ fail: 'ocr' });
    assert.equal((await engine.analyze(image, options)).degraded, true);
    await engine.analyze(image, options);
    assert.equal(calls.image, 2);
  });

  test('a picture whose layout never arrives is not judged', async () => {
    const { engine, cache } = engineWith({ fail: 'details' });
    await assert.rejects(engine.analyze(image, options), { code: 'WORKER_ERROR' });
    assert.equal(cache.size, 0);
  });

  test('approved references decide before the models are used', async () => {
    const reference = { id: 1, sha256: 'other', label: 'MRBEAST_SCAM', fingerprint: mark, embedding: null };
    const scam = engineWith({ references: () => [{ ...reference, safe: false }] });
    const found = await scam.engine.analyze(image, options);
    assert.deepEqual([found.reasons[0].reason, scam.calls.ocr, scam.calls.ai], ['MRBEAST_SCAM', 0, 0]);
    assert.equal(decide({ ...guildDefaults }, found).scamDetected, true);
    const safe = engineWith({ references: () => [{ ...reference, safe: true }] });
    assert.equal(decide({ ...guildDefaults }, await safe.engine.analyze(image, options)).policyViolation, false);
  });
});
