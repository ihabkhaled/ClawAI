import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findExecutable } from '../lib.mjs';
import {
  brandErrorRate,
  editDistance,
  errorRate,
  mapDigits,
  normalize,
  numericErrorRate,
  pool,
  tokens,
} from '../score.mjs';

test('editDistance basics', () => {
  assert.equal(editDistance(['a', 'b'], ['a', 'b']), 0);
  assert.equal(editDistance(['a', 'b'], ['a']), 1);
  assert.equal(editDistance([], ['a', 'b']), 2);
  assert.equal(editDistance(['a', 'b', 'c'], ['a', 'x', 'c']), 1);
});

test('WER: one substitution in four words is 25 percent', () => {
  const r = errorRate('the cat sat down', 'the cat sit down', 'en');
  assert.equal(r.unit, 'WER');
  assert.equal(r.rate, 0.25);
});

test('WER ignores case and punctuation', () => {
  assert.equal(errorRate('Hello, World!', 'hello world', 'en').rate, 0);
});

test('empty hypothesis is 100 percent, empty both is 0', () => {
  assert.equal(errorRate('a b', '', 'en').rate, 1);
  assert.equal(errorRate('', '', 'en').rate, 0);
});

test('CER for Chinese and Japanese counts characters', () => {
  const r = errorRate('今天天气很好', '今天天气很差', 'zh');
  assert.equal(r.unit, 'CER');
  assert.equal(r.length, 6);
  assert.equal(r.errors, 1);
  assert.equal(errorRate('明日は晴れ', '明日は 晴れ', 'ja').rate, 0);
});

test('Arabic normalisation: diacritics, tatweel, alef, yaa, taa marbuta', () => {
  assert.equal(normalize('أَحْمَد', 'ar'), normalize('احمد', 'ar'));
  assert.equal(normalize('مــدرسة', 'ar'), normalize('مدرسه', 'ar'));
  assert.equal(normalize('إسلام آمن', 'ar'), 'اسلام امن');
  assert.equal(normalize('على', 'ar'), normalize('علي', 'ar'));
});

test('Arabic-Indic, Persian and Devanagari digits map to Latin', () => {
  assert.equal(mapDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(mapDigits('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
  assert.equal(mapDigits('०१२३४५६७८९'), '0123456789');
  assert.equal(errorRate('الساعة 9', 'الساعة ٩', 'ar').rate, 0);
});

test('digit group separators are removed', () => {
  assert.equal(normalize('3,500 ريال', 'ar'), '3500 ريال');
  assert.equal(numericErrorRate('it costs 1299 dollars', 'it costs 1,299 dollars', 'en').rate, 0);
});

test('numeric error rate counts missing digit tokens', () => {
  const r = numericErrorRate('call 415 555 0132 at 3', 'call 415 555 0133 at 3', 'en');
  assert.equal(r.length, 4);
  assert.equal(r.errors, 1);
  assert.equal(r.rate, 0.25);
});

test('numeric: phone digits split by spaces still found; number words are a known limit', () => {
  assert.equal(numericErrorRate('call 0501234567', 'call 050 123 4567', 'en').rate, 0);
  assert.equal(numericErrorRate('it costs 3000', 'it costs three thousand', 'en').rate, 1);
});

test('numeric is null when the reference has no digits', () => {
  assert.equal(numericErrorRate('no numbers here', 'no numbers here', 'en').rate, null);
});

test('brand tokens: Latin tokens inside Arabic text', () => {
  const ref = 'اشتريت عربية MG7 جديدة';
  assert.equal(brandErrorRate(ref, 'اشتريت عربية MG 7 جديدة', 'ar', 'arabic').rate, 0);
  const miss = brandErrorRate(ref, 'اشتريت عربية ام جي سفن جديدة', 'ar', 'arabic');
  assert.equal(miss.length, 1);
  assert.equal(miss.rate, 1);
});

test('brand tokens are not applicable to Latin-script references', () => {
  assert.equal(brandErrorRate('buy an iPhone', 'buy an iphone', 'en', 'latin').rate, null);
});

test('brand: iPhone 15 in Hindi counts iphone as brand and 15 as numeric', () => {
  const ref = 'मेरे भाई ने नया iPhone 15 खरीदा';
  const hyp = 'मेरे भाई ने नया iPhone 15 खरीदा';
  assert.equal(brandErrorRate(ref, hyp, 'hi', 'devanagari').length, 1);
  assert.equal(numericErrorRate(ref, hyp, 'hi').length, 1);
});

test('pool micro-averages', () => {
  assert.deepEqual(
    pool([
      { errors: 1, length: 4 },
      { errors: 0, length: 6 },
    ]),
    { errors: 1, length: 10, rate: 0.1 },
  );
});

test('tokens of cjk drop spaces', () => {
  assert.deepEqual(tokens('今 天', 'zh'), ['今', '天']);
});

test('findExecutable never looks in a relative folder such as the working one', () => {
  assert.equal(findExecutable('lib', { PATH: '.' }, 'linux'), null);
  assert.equal(findExecutable('no-such-program', { PATH: process.cwd() }, 'linux'), null);
});
