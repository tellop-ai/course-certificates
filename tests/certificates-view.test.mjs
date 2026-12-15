/**
 * What the certificates page decides, checked without a browser, a wallet or
 * a network.
 *
 * The page decides what to show in `app/certificates-view.ts` and picks its
 * words in `app/certificates-words.ts`, both pure, so these checks call them
 * with typed text and made-up answers: the school's record before and after
 * publishing, what the one verify field takes at each of its edges, who is
 * offered the desk's forms, what the school may type, how a give or a cancel
 * that ended is shown, and the words for each of the contract's refusals.
 *
 * Expected words are looked up in `lib/i18n/locales/`, never written here. The
 * last checks hold the page's own words to their rules, in English and in
 * Turkish.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buttonStage,
  checkCancel,
  checkGive,
  checkText,
  clearsForm,
  deskOutcome,
  deskView,
  explorerLink,
  givenAfter,
  keepsTestMoney,
  keptSchoolReading,
  numberView,
  offersCancel,
  readLookup,
  schoolView,
  shortAddress,
  typedCount,
  walletView,
} from '../app/certificates-view.ts';
import {
  changeProblemWords,
  countWords,
  dayWords,
  lookupProblemWords,
  numberProblemWords,
  refusalWords,
  schoolWords,
  textProblemWords,
  walletCountWords,
  walletProblemWords,
} from '../app/certificates-words.ts';
import { problemWords } from '../app/stellar-problems.ts';
import { formatDate } from '../lib/format.js';
import { MESSAGES, t } from '../lib/i18n/index.js';
import { CERTIFICATE_REFUSALS, MOST_CERTIFICATES_PER_WALLET, MOST_TEXT_CHARACTERS } from '../lib/stellar/certificates.ts';

import { CONTRACT_ID, FRIEND, WALLET, testAccount } from './fixtures/stellar/fake-network.mjs';

const SCHOOL_WALLET = WALLET.publicKey();
const STUDENT = FRIEND.publicKey();
const OTHER = testAccount(4).publicKey();
const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANGUAGES = ['en', 'tr'];
/** A reference code as the network gives one: 64 small hexadecimal characters. */
const HASH = 'ab'.repeat(32);

const SCHOOL = Object.freeze({ name: 'Hillside School', owner: SCHOOL_WALLET, certificatesGiven: 3 });
const VALID = Object.freeze({
  number: 2,
  student: STUDENT,
  studentName: 'Ada Yılmaz',
  course: 'Woodwork',
  givenAtSeconds: 1_770_000_000,
  cancelled: false,
  cancelledAtSeconds: null,
  cancelReason: null,
});

/* ------------------------------------------------------------------------ */
/* The school's record                                                      */
/* ------------------------------------------------------------------------ */

test('before publishing nothing is read; after it the record is being read, ready, or a problem in words', () => {
  assert.deepEqual(schoolView(null, null), { kind: 'not-published' });
  // Whatever was read for another address, no address means not published.
  assert.deepEqual(schoolView(null, { ok: true, school: SCHOOL }), { kind: 'not-published' });
  assert.deepEqual(schoolView(CONTRACT_ID, null), { kind: 'reading' });
  assert.deepEqual(schoolView(CONTRACT_ID, { ok: true, school: SCHOOL }), { kind: 'ready', school: SCHOOL });
  for (const reason of ['contract-not-found', 'contract-archived', 'unreachable', 'busy', 'no-such-call', 'unexpected-answer']) {
    assert.deepEqual(schoolView(CONTRACT_ID, { ok: false, reason }), { kind: 'problem', reason });
  }
});

test('a reading again that fails keeps the last good record; a first reading, or a good one, never does', () => {
  const good = { ok: true, school: SCHOOL };
  const better = { ok: true, school: { ...SCHOOL, certificatesGiven: 4 } };
  const failed = { ok: false, reason: 'busy' };
  assert.equal(keptSchoolReading(good, failed, true), good);
  assert.equal(keptSchoolReading(good, better, true), better);
  assert.equal(keptSchoolReading(good, failed, false), failed);
  assert.equal(keptSchoolReading(null, failed, true), failed);
  assert.equal(keptSchoolReading(failed, { ok: false, reason: 'unreachable' }, true).reason, 'unreachable');
});

/* ------------------------------------------------------------------------ */
/* The verify field                                                         */
/* ------------------------------------------------------------------------ */

test('digits are a certificate number from 1 to the largest there is, each edge exactly on it and one on each side', () => {
  assert.deepEqual(readLookup('0'), { kind: 'problem', problem: 'no-such-number' });
  assert.deepEqual(readLookup('1'), { kind: 'number', number: 1 });
  assert.deepEqual(readLookup('2'), { kind: 'number', number: 2 });
  assert.deepEqual(readLookup('4294967294'), { kind: 'number', number: 4_294_967_294 });
  assert.deepEqual(readLookup('4294967295'), { kind: 'number', number: 4_294_967_295 });
  assert.deepEqual(readLookup('4294967296'), { kind: 'problem', problem: 'no-such-number' });
  assert.deepEqual(readLookup('9'.repeat(400)), { kind: 'problem', problem: 'no-such-number' });
  // Spaces around it and zeros in front change nothing.
  assert.deepEqual(readLookup('  12 '), { kind: 'number', number: 12 });
  assert.deepEqual(readLookup('007'), { kind: 'number', number: 7 });
});

test('a wallet address is a wallet, in capitals or small letters; anything else is neither', () => {
  assert.deepEqual(readLookup(STUDENT), { kind: 'wallet', wallet: STUDENT });
  assert.deepEqual(readLookup(` ${STUDENT.toLowerCase()} `), { kind: 'wallet', wallet: STUDENT });
  assert.deepEqual(readLookup(''), { kind: 'problem', problem: 'empty' });
  assert.deepEqual(readLookup('   '), { kind: 'problem', problem: 'empty' });
  for (const typed of ['1.5', '-1', '+1', '1e3', '1 2', 'seven', '１２', CONTRACT_ID, STUDENT.slice(0, 55), `${STUDENT}A`, `${STUDENT.slice(0, 55)}A`]) {
    assert.deepEqual(readLookup(typed), { kind: 'problem', problem: 'neither' }, typed);
  }
});

test('an answer for a number is the certificate or "no certificate has it"; a wallet with none is an ordinary answer', () => {
  assert.deepEqual(numberView(2, { ok: true, certificate: VALID }), { kind: 'certificate', certificate: VALID });
  assert.deepEqual(numberView(9, { ok: true, certificate: null }), { kind: 'no-certificate', number: 9 });
  assert.deepEqual(numberView(2, { ok: false, reason: 'busy' }), { kind: 'problem', reason: 'busy' });
  assert.deepEqual(walletView(STUDENT, { ok: true, certificates: [] }), { kind: 'wallet', wallet: STUDENT, certificates: [] });
  assert.deepEqual(walletView(STUDENT, { ok: true, certificates: [VALID] }), { kind: 'wallet', wallet: STUDENT, certificates: [VALID] });
  assert.deepEqual(walletView(STUDENT, { ok: false, reason: 'contract-not-found' }), { kind: 'problem', reason: 'contract-not-found' });
});

/* ------------------------------------------------------------------------ */
/* The school's desk                                                        */
/* ------------------------------------------------------------------------ */

test('the forms are for the school’s own wallet only, and only once it has test XLM for the fee', () => {
  assert.equal(deskView(SCHOOL_WALLET, SCHOOL_WALLET, 'funded'), 'forms');
  assert.equal(deskView(SCHOOL_WALLET, SCHOOL_WALLET, 'not-funded'), 'needs-test-money');
  assert.equal(deskView(SCHOOL_WALLET, SCHOOL_WALLET, 'reading'), 'waiting');
  assert.equal(deskView(SCHOOL_WALLET, SCHOOL_WALLET, 'problem'), 'waiting');
  // Another wallet is never offered a form, whatever test XLM it has.
  for (const testMoney of ['funded', 'not-funded', 'reading', 'problem']) {
    assert.equal(deskView(SCHOOL_WALLET, OTHER, testMoney), 'not-the-school', testMoney);
    assert.equal(deskView(SCHOOL_WALLET, STUDENT, testMoney), 'not-the-school', testMoney);
  }
});

test('test XLM that cannot be read again after a give or a cancel leaves the forms where they are', () => {
  // The forms, with the result they show, are drawn only for a wallet that has test XLM (above). A reading again that
  // fails must not take them off the page: the school would see no sign of its give, and could give it twice.
  assert.equal(keepsTestMoney('funded', 'problem', true), true);
  // A first reading, or one after "Try again", shows whatever came back.
  assert.equal(keepsTestMoney('funded', 'problem', false), false);
  // An answer that was read always shows.
  assert.equal(keepsTestMoney('funded', 'funded', true), false);
  assert.equal(keepsTestMoney('funded', 'not-funded', true), false);
  // Only a wallet that had test XLM is kept: after free test XLM was asked for, a failed reading still says so.
  for (const shown of ['not-funded', 'reading', 'problem']) {
    assert.equal(keepsTestMoney(shown, 'problem', true), false, shown);
  }
});

test('the cancel form is offered only once the school has given a certificate', () => {
  // Before the first certificate every cancel would be refused, so the form rests.
  assert.equal(offersCancel(0, false), false);
  assert.equal(offersCancel(1, false), true);
  assert.equal(offersCancel(2, false), true);
  // A give that was sent and may still go through may have made the first certificate: the form is there for it.
  assert.equal(offersCancel(0, true), true);
  assert.equal(offersCancel(1, true), true);
});

test('after a give went through there is one certificate more, or as many as the new one’s number', () => {
  // The new certificate could not be read yet: one more than before.
  assert.equal(givenAfter(0, null), 1);
  assert.equal(givenAfter(3, null), 4);
  // It was read: its number is the count, also when the page's count was behind.
  assert.equal(givenAfter(3, { ...VALID, number: 4 }), 4);
  assert.equal(givenAfter(3, { ...VALID, number: 9 }), 9);
  // Never fewer than one more than before.
  assert.equal(givenAfter(3, { ...VALID, number: 3 }), 4);
});

test('a wallet address is shortened to its first and last four characters', () => {
  assert.equal(shortAddress(SCHOOL_WALLET), `${SCHOOL_WALLET.slice(0, 4)}…${SCHOOL_WALLET.slice(-4)}`);
  assert.equal(shortAddress('GABCDEFGHIJK'), 'GABCDEFGHIJK');
  assert.equal(shortAddress('GABCDEFGHIJKL'), 'GABC…IJKL');
});

test('a link to Stellar Expert is drawn only for a change that reached the network, and never inside Tellop’s preview', () => {
  const outside = explorerLink(HASH, false);
  assert.equal(outside, `https://stellar.expert/explorer/testnet/tx/${HASH}`);
  assert.equal(explorerLink(HASH, true), null);
  assert.equal(explorerLink(null, false), null);
  assert.equal(explorerLink(null, true), null);
  // Something that is not a change's reference code is never made into a link.
  assert.equal(explorerLink('javascript:alert(1)', false), null);
  assert.equal(explorerLink(HASH.toUpperCase(), false), null);
});

test('a button shows three steps: reading the certificate after the send is still "sending"', () => {
  assert.equal(buttonStage('preparing'), 'preparing');
  assert.equal(buttonStage('approving'), 'approving');
  assert.equal(buttonStage('sending'), 'sending');
  assert.equal(buttonStage('reading'), 'sending');
});

/* ------------------------------------------------------------------------ */
/* What the school typed                                                    */
/* ------------------------------------------------------------------------ */

test('a text has 1 to 64 characters, each edge exactly on it and one on each side, counted as letters', () => {
  assert.equal(MOST_TEXT_CHARACTERS, 64);
  assert.deepEqual(checkText(''), { ok: false, problem: 'empty', count: 0 });
  assert.deepEqual(checkText('a'), { ok: true, text: 'a' });
  assert.deepEqual(checkText('a'.repeat(63)), { ok: true, text: 'a'.repeat(63) });
  assert.deepEqual(checkText('a'.repeat(64)), { ok: true, text: 'a'.repeat(64) });
  assert.deepEqual(checkText('a'.repeat(65)), { ok: false, problem: 'too-long', count: 65 });
  // A Turkish letter is one character, and so is a letter that takes two of JavaScript's own units.
  assert.deepEqual(checkText('ş'.repeat(64)), { ok: true, text: 'ş'.repeat(64) });
  assert.deepEqual(checkText('ş'.repeat(65)), { ok: false, problem: 'too-long', count: 65 });
  assert.deepEqual(checkText('𝒜'.repeat(64)), { ok: true, text: '𝒜'.repeat(64) });
  assert.deepEqual(checkText('𝒜'.repeat(65)), { ok: false, problem: 'too-long', count: 65 });
  assert.deepEqual(checkText('a'.repeat(5000)), { ok: false, problem: 'too-long', count: 5000 });
});

test('the spaces around a text are dropped before it is counted, and spaces alone are nothing', () => {
  assert.deepEqual(checkText('   '), { ok: false, problem: 'empty', count: 0 });
  assert.deepEqual(checkText('  Ada Yılmaz '), { ok: true, text: 'Ada Yılmaz' });
  assert.deepEqual(checkText(` ${'a'.repeat(64)} `), { ok: true, text: 'a'.repeat(64) });
  assert.equal(typedCount('  Ada Yılmaz '), 10);
  assert.equal(typedCount(''), 0);
  for (const locale of LANGUAGES) {
    assert.equal(countWords('  Ada Yılmaz ', locale), t('desk.count', locale, { count: '10', most: '64' }));
  }
});

test('a give needs a wallet address, a name and a course; each field says what is wrong with it', () => {
  assert.deepEqual(checkGive(` ${STUDENT.toLowerCase()} `, ' Ada Yılmaz ', ' Woodwork '), {
    ok: true,
    student: STUDENT,
    studentName: 'Ada Yılmaz',
    course: 'Woodwork',
  });
  const nothing = checkGive('', '', '');
  assert.equal(nothing.ok, false);
  assert.equal(nothing.student, 'empty');
  assert.deepEqual(nothing.studentName, { ok: false, problem: 'empty', count: 0 });
  assert.deepEqual(nothing.course, { ok: false, problem: 'empty', count: 0 });
  // One wrong field stops the give, and the right ones are not blamed.
  const badWallet = checkGive(CONTRACT_ID, 'Ada', 'Woodwork');
  assert.equal(badWallet.ok, false);
  assert.equal(badWallet.student, 'not-an-address');
  assert.equal(badWallet.studentName.ok, true);
  assert.equal(badWallet.course.ok, true);
  const longCourse = checkGive(STUDENT, 'Ada', 'c'.repeat(65));
  assert.equal(longCourse.ok, false);
  assert.equal(longCourse.student, null);
  assert.deepEqual(longCourse.course, { ok: false, problem: 'too-long', count: 65 });
});

test('a cancel needs a certificate number from 1 up and a reason', () => {
  assert.deepEqual(checkCancel(' 7 ', ' Given to the wrong wallet '), { ok: true, number: 7, reason: 'Given to the wrong wallet' });
  assert.deepEqual(checkCancel('1', 'r'), { ok: true, number: 1, reason: 'r' });
  assert.deepEqual(checkCancel('', ''), { ok: false, number: 'empty', reason: { ok: false, problem: 'empty', count: 0 } });
  for (const typed of ['0', '4294967296', '1.5', '-3', 'seven', STUDENT]) {
    const check = checkCancel(typed, 'a reason');
    assert.equal(check.ok, false, typed);
    assert.equal(check.number, 'not-a-number', typed);
    assert.equal(check.reason.ok, true, typed);
  }
  const longReason = checkCancel('7', 'r'.repeat(65));
  assert.equal(longReason.ok, false);
  assert.equal(longReason.number, null);
  assert.deepEqual(longReason.reason, { ok: false, problem: 'too-long', count: 65 });
});

test('every typed mistake has its own words, in both languages', () => {
  for (const locale of LANGUAGES) {
    assert.equal(lookupProblemWords('empty', locale), t('verify.empty', locale));
    assert.equal(lookupProblemWords('no-such-number', locale), t('verify.noSuchNumber', locale));
    assert.equal(lookupProblemWords('neither', locale), t('verify.neither', locale));
    assert.equal(walletProblemWords('empty', locale), t('desk.studentEmpty', locale));
    assert.equal(walletProblemWords('not-an-address', locale), problemWords('invalid-address', locale));
    assert.equal(numberProblemWords('empty', locale), t('desk.numberEmpty', locale));
    assert.equal(numberProblemWords('not-a-number', locale), t('desk.numberNotANumber', locale));
    assert.equal(textProblemWords('student-name', 'empty', 0, locale), t('desk.nameEmpty', locale));
    assert.equal(textProblemWords('course', 'empty', 0, locale), t('desk.courseEmpty', locale));
    assert.equal(textProblemWords('reason', 'empty', 0, locale), t('desk.reasonEmpty', locale));
    const tooLong = textProblemWords('course', 'too-long', 65, locale);
    assert.equal(tooLong, t('desk.tooLong', locale, { count: '65', most: '64' }));
    assert.ok(tooLong.includes('65') && tooLong.includes('64'), tooLong);
    const all = [
      lookupProblemWords('empty', locale),
      lookupProblemWords('no-such-number', locale),
      lookupProblemWords('neither', locale),
      walletProblemWords('empty', locale),
      walletProblemWords('not-an-address', locale),
      numberProblemWords('empty', locale),
      numberProblemWords('not-a-number', locale),
      textProblemWords('student-name', 'empty', 0, locale),
      textProblemWords('course', 'empty', 0, locale),
      textProblemWords('reason', 'empty', 0, locale),
      tooLong,
    ];
    assert.equal(new Set(all).size, all.length, `${locale}: two mistakes share one sentence`);
  }
});

/* ------------------------------------------------------------------------ */
/* How a give or a cancel ended                                             */
/* ------------------------------------------------------------------------ */

test('a change that went through is done, with the certificate or without; one that may still go through is a status', () => {
  // What to type into Verify to see the change goes with it: the form is cleared by then.
  assert.deepEqual(deskOutcome('give', { ok: true, hash: HASH, certificate: VALID }, STUDENT), {
    kind: 'done',
    what: 'give',
    certificate: VALID,
    hash: HASH,
    lookup: STUDENT,
  });
  assert.deepEqual(deskOutcome('cancel', { ok: true, hash: HASH, certificate: null }, '3'), {
    kind: 'done',
    what: 'cancel',
    certificate: null,
    hash: HASH,
    lookup: '3',
  });
  assert.deepEqual(deskOutcome('give', { ok: false, reason: 'still-pending', hash: HASH }, STUDENT), {
    kind: 'may-still-go-through',
    what: 'give',
    hash: HASH,
    lookup: STUDENT,
  });
  assert.deepEqual(deskOutcome('cancel', { ok: false, reason: 'still-pending', hash: HASH }, '3'), {
    kind: 'may-still-go-through',
    what: 'cancel',
    hash: HASH,
    lookup: '3',
  });
  assert.deepEqual(deskOutcome('give', { ok: false, reason: 'declined', hash: null }, STUDENT), { kind: 'failed', reason: 'declined', hash: null });
  assert.deepEqual(deskOutcome('cancel', { ok: false, reason: 'call-refused', code: 905, hash: null }, '3'), {
    kind: 'failed',
    reason: 'call-refused',
    code: 905,
    hash: null,
  });
});

test('a form forgets what was typed once the change is, or may be, on the network, and keeps it otherwise', () => {
  assert.equal(clearsForm({ ok: true, hash: HASH, certificate: VALID }), true);
  assert.equal(clearsForm({ ok: true, hash: HASH, certificate: null }), true);
  assert.equal(clearsForm({ ok: false, reason: 'still-pending', hash: HASH }), true);
  assert.equal(clearsForm({ ok: false, reason: 'call-refused', code: 903, hash: HASH }), true);
  assert.equal(clearsForm({ ok: false, reason: 'call-refused', code: 903, hash: null }), false);
  assert.equal(clearsForm({ ok: false, reason: 'declined', hash: null }), false);
  assert.equal(clearsForm({ ok: false, reason: 'unreachable', hash: null }), false);
});

test('each refusal number the contract has gets its own words, in both languages', () => {
  const codes = Object.values(CERTIFICATE_REFUSALS);
  assert.deepEqual([...codes].sort(), [900, 901, 902, 903, 904, 905, 906]);
  for (const locale of LANGUAGES) {
    const general = problemWords('call-refused', locale);
    const words = codes.map((code) => refusalWords(code, locale));
    for (const sentence of words) {
      assert.equal(typeof sentence, 'string');
      assert.notEqual(sentence, general);
      assert.ok(!/\{\w+\}/.test(sentence), `${locale}: a value was left unfilled in "${sentence}"`);
    }
    assert.equal(new Set(words).size, codes.length, `${locale}: two refusals share one sentence`);
    // The limits in the words are the contract's own.
    assert.ok(refusalWords(CERTIFICATE_REFUSALS.walletIsFull, locale).includes(String(MOST_CERTIFICATES_PER_WALLET)));
    assert.ok(refusalWords(CERTIFICATE_REFUSALS.studentNameLength, locale).includes(String(MOST_TEXT_CHARACTERS)));
    assert.ok(refusalWords(CERTIFICATE_REFUSALS.courseNameLength, locale).includes(String(MOST_TEXT_CHARACTERS)));
    assert.ok(refusalWords(CERTIFICATE_REFUSALS.reasonLength, locale).includes(String(MOST_TEXT_CHARACTERS)));
    // One below and one above the contract's own numbers have no words of their own.
    assert.equal(refusalWords(899, locale), null);
    assert.equal(refusalWords(907, locale), null);
  }
});

test('why a change did not go ahead: the contract’s own words first, the school’s wallet for a foreign signature, the kit’s words else', () => {
  for (const locale of LANGUAGES) {
    assert.equal(changeProblemWords({ reason: 'call-refused', code: 903 }, locale), refusalWords(903, locale));
    assert.equal(changeProblemWords({ reason: 'call-refused', code: 905 }, locale), t('desk.refusedAlreadyCancelled', locale));
    // A number the contract does not have, or no number at all, reads as the kit's general refusal.
    assert.equal(changeProblemWords({ reason: 'call-refused', code: 2100 }, locale), problemWords('call-refused', locale));
    assert.equal(changeProblemWords({ reason: 'call-refused' }, locale), problemWords('call-refused', locale));
    // A code beside another reason is not a refusal of the contract's.
    assert.equal(changeProblemWords({ reason: 'busy', code: 903 }, locale), problemWords('busy', locale));
    assert.equal(changeProblemWords({ reason: 'needs-another-signature' }, locale), t('desk.onlySchoolSigns', locale));
    for (const reason of ['declined', 'not-funded', 'wrong-account', 'unreachable', 'contract-not-found', 'contract-archived', 'invalid-address']) {
      assert.equal(changeProblemWords({ reason }, locale), problemWords(reason, locale), reason);
    }
  }
});

/* ------------------------------------------------------------------------ */
/* Counts and days                                                          */
/* ------------------------------------------------------------------------ */

test('the school’s line and a wallet’s line say none, one and many apart', () => {
  for (const locale of LANGUAGES) {
    const none = schoolWords({ ...SCHOOL, certificatesGiven: 0 }, locale);
    const one = schoolWords({ ...SCHOOL, certificatesGiven: 1 }, locale);
    const two = schoolWords({ ...SCHOOL, certificatesGiven: 2 }, locale);
    assert.equal(none, t('verify.schoolNone', locale, { school: SCHOOL.name }));
    assert.equal(one, t('verify.schoolOne', locale, { school: SCHOOL.name }));
    assert.equal(two, t('verify.schoolMany', locale, { school: SCHOOL.name, count: '2' }));
    for (const line of [none, one, two]) {
      assert.ok(line.includes(SCHOOL.name), line);
      assert.ok(!/\{\w+\}/.test(line), line);
    }
    assert.equal(new Set([none, one, two]).size, 3);
    assert.equal(walletCountWords(0, locale), t('verify.walletNone', locale));
    assert.equal(walletCountWords(1, locale), t('verify.walletOne', locale));
    assert.equal(walletCountWords(2, locale), t('verify.walletMany', locale, { count: '2' }));
    assert.equal(walletCountWords(10, locale), t('verify.walletMany', locale, { count: '10' }));
  }
});

test('a moment the contract keeps in seconds is shown as its day, the reader’s way', () => {
  for (const locale of LANGUAGES) {
    assert.equal(dayWords(VALID.givenAtSeconds, locale), formatDate(new Date(VALID.givenAtSeconds * 1000), locale));
    assert.match(dayWords(VALID.givenAtSeconds, locale), /2026/);
  }
  assert.notEqual(dayWords(VALID.givenAtSeconds, 'en'), dayWords(VALID.givenAtSeconds, 'tr'));
});

/* ------------------------------------------------------------------------ */
/* The page's own words                                                     */
/* ------------------------------------------------------------------------ */

/** The files of the app's own pages: everything in `app/` that this app wrote or reworked. */
const PAGE_FILES = readdirSync(path.join(APP, 'app')).filter((name) =>
  /^(?:page\.tsx|wallet-card\.tsx|school-reading\.ts|certificates?-[a-z]+\.tsx?)$/.test(name),
);

/** The message keys the page's files look up, read out of their `t('…')` calls. */
function keysLookedUp() {
  const keys = new Set();
  for (const name of PAGE_FILES) {
    const source = readFileSync(path.join(APP, 'app', name), 'utf8');
    for (const match of source.matchAll(/\bt\(\s*'([^']+)'/g)) keys.add(match[1]);
  }
  return [...keys].sort();
}

/** The families of words that are this app's own; the rest came with the kit. */
const OWN = /^(?:app\.title|app\.tagline|intro\.|verify\.|sample\.|certificate\.|guide\.|desk\.)/;

test('every word the page looks up exists in both languages, with the same values to fill in', () => {
  assert.deepEqual(PAGE_FILES.sort(), [
    'certificate-desk.tsx',
    'certificate-guide.tsx',
    'certificate-sheet.tsx',
    'certificate-slip.tsx',
    'certificate-verify.tsx',
    'certificates-area.tsx',
    'certificates-view.ts',
    'certificates-words.ts',
    'page.tsx',
    'school-reading.ts',
    'wallet-card.tsx',
  ]);
  const keys = keysLookedUp();
  assert.ok(keys.length > 80, `only ${keys.length} keys were found, so the reading of the files is broken`);
  for (const key of keys) {
    for (const locale of LANGUAGES) {
      assert.equal(typeof MESSAGES[locale][key], 'string', `${locale} has no words for ${key}`);
      assert.ok(MESSAGES[locale][key].trim().length > 0, `${locale} ${key} is empty`);
    }
    const values = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    assert.deepEqual(values(MESSAGES.tr[key]), values(MESSAGES.en[key]), key);
  }
});

test('every word of the app’s own is used by a page, and is written in Turkish, not left in English', () => {
  const looked = new Set(keysLookedUp());
  const own = Object.keys(MESSAGES.en).filter((key) => OWN.test(key));
  assert.ok(own.length > 80);
  for (const key of own) {
    assert.ok(looked.has(key), `no page file uses ${key}`);
    assert.notEqual(MESSAGES.tr[key], MESSAGES.en[key], `${key} reads the same in Turkish`);
  }
});

test('the other languages show English for the app’s name, never the kit’s "your new app"', () => {
  for (const [locale, words] of Object.entries(MESSAGES)) {
    if (LANGUAGES.includes(locale)) continue;
    assert.equal(Object.hasOwn(words, 'app.title'), false, locale);
    assert.equal(t('app.title', locale), MESSAGES.en['app.title'], locale);
    assert.equal(t('app.tagline', locale), MESSAGES.en['app.tagline'], locale);
    for (const key of Object.keys(words)) assert.ok(Object.hasOwn(MESSAGES.en, key), `${locale} carries ${key}, which English does not`);
  }
});

/** Words for how Stellar works inside, a real currency's name or sign, or the main network: none belongs on the page. */
const NEVER = Object.freeze({
  en: /\b(?:transactions?|hash(?:es)?|xdr|soroban|stroops?|lumens?|wasm|keypairs?|horizon|friendbot|tokens?|nft|smart contract|mainnet|main network|public network|usd|dollars?|euros?|lira)\b|[$€₺£]/i,
  tr: /(?:\bişlem\b|\bhash\b|\bxdr\b|soroban|stroop|lumen|wasm|keypair|horizon|friendbot|\btoken|\bnft\b|akıllı sözleşme|ana ağ|mainnet|\busd\b|dolar|\beuro\b|\blira\b|\bsatır)|[$€₺£]/i,
});

/** Words that would say or suggest that somebody looked the contract over or stands behind it. */
const VOUCHING = Object.freeze({
  en: /\b(?:audit(?:ed|s)?|reviewed|approved|certified by|guarantee[sd]?|secure|safe|safely|trusted|checked by|vouch(?:es|ed)?)\b/i,
  tr: /(?:denetlen|denetim|incelen|onaylan|onaylı|garanti|güvenli|güvenilir|emniyet)/i,
});

test('the app’s own words name no machinery, no real money and no main network, and never vouch for the contract', () => {
  for (const locale of LANGUAGES) {
    for (const [key, words] of Object.entries(MESSAGES[locale])) {
      if (!OWN.test(key)) continue;
      assert.ok(!NEVER[locale].test(words), `${locale} ${key}: ${words}`);
      assert.ok(!VOUCHING[locale].test(words), `${locale} ${key}: ${words}`);
    }
  }
  // Without these, a check that could never fire would pass as well as one that works.
  assert.ok(NEVER.en.test('Your transaction went through.'));
  assert.ok(NEVER.en.test('It costs $5.'));
  assert.ok(NEVER.tr.test('Bu bir akıllı sözleşmedir.'));
  assert.ok(VOUCHING.en.test('This contract was audited.'));
  assert.ok(VOUCHING.tr.test('Bu sözleşme denetlendi.'));
});
