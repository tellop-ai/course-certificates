/**
 * The certificates page drawn by React itself, on the server, from the real
 * components and the real locale files, in English and in Turkish: the first
 * page before and after publishing, "Verify a certificate" with every answer,
 * a certificate valid and cancelled, the wallet card in each of its states,
 * the two forms, and every way a give or a cancel can end.
 *
 * Held here: before publishing the page explains itself, shows two example
 * certificates marked as examples and the guide to the two values, and draws
 * no field and no button that could only fail; after publishing its first
 * paint only says that the record is being read; the note that what is
 * written is public is always above the desk; only the school's own wallet is
 * drawn the forms; what a person typed is drawn as text, never as HTML; every
 * control is a kit piece; a change that reached the network links to Stellar
 * Expert; no bare message key reaches the page; and nothing is
 * written to the console or asked of the network while any of it draws.
 *
 * The `.tsx` and `.jsx` files are turned into plain JavaScript here with
 * Next's own compiler, as `tests/chart.test.mjs` does. Nothing reaches the
 * network, and the only files written are in the system's temporary folder.
 *
 * The first page takes the project's language (`getLocale()`). It draws here
 * in a language this file pins, English and then Turkish, never the one in
 * `lib/i18n/language.json`: Tellop writes "tr" there for a person who reads
 * Turkish, and `tests/i18n.test.mjs` rewrites that file for a moment while the
 * other test files run beside it. It reads the contract's record from the
 * folder it runs in, so it draws here from temporary folders: one with no
 * record, one with a record, whatever this project's own folder holds.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { CONTRACT_ID, FRIEND, WALLET, captureConsole, installFakeNetwork, testAccount } from './fixtures/stellar/fake-network.mjs';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const swc = require('next/dist/build/swc/index.js');
await swc.loadBindings();

/** The project's language as `lib/i18n/index.js` reads it, in this file only: `inLanguage` sets it; English otherwise. */
const PINNED_LANGUAGE = `data:text/javascript,${encodeURIComponent(
  `export { readWords } from ${JSON.stringify(new URL('../lib/i18n/language.node.js', import.meta.url).href)};
   export function readLanguage() { return JSON.stringify({ language: globalThis.certificatesTestLanguage ?? 'en' }); }`,
)}`;

/** Runs `work` with the project's language pinned to `locale`. */
async function inLanguage(locale, work) {
  globalThis.certificatesTestLanguage = locale;
  try {
    return await work();
  } finally {
    delete globalThis.certificatesTestLanguage;
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '#project-language') return { url: PINNED_LANGUAGE, shortCircuit: true };
    // `@/` is the app's own folder; the kit's pieces are `.jsx`, its plain modules `.js`.
    if (specifier.startsWith('@/')) {
      for (const ending of ['.jsx', '.js', '/index.js']) {
        const candidate = new URL(`${specifier.slice(2)}${ending}`, root);
        if (existsSync(fileURLToPath(candidate))) return nextResolve(candidate.href, context);
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    const typed = url.endsWith('.tsx');
    if (!typed && !url.endsWith('.jsx')) return nextLoad(url, context);
    const { code } = swc.transformSync(readFileSync(fileURLToPath(url), 'utf8'), {
      filename: fileURLToPath(url),
      jsc: {
        parser: typed ? { syntax: 'typescript', tsx: true } : { syntax: 'ecmascript', jsx: true },
        transform: { react: { runtime: 'automatic' } },
        target: 'es2022',
      },
      module: { type: 'es6' },
    });
    return { format: 'module', source: code, shortCircuit: true };
  },
});

const { createElement } = await import('react');
const { renderToString } = await import('react-dom/server');
const { default: Page } = await import('../app/page.tsx');
const { CertificatesArea } = await import('../app/certificates-area.tsx');
const { VerifyResult, VerifySection } = await import('../app/certificate-verify.tsx');
const { CancelForm, DeskForms, GiveForm, OutcomeView, SchoolDesk } = await import('../app/certificate-desk.tsx');
const { CertificateSheet, sheetOf } = await import('../app/certificate-sheet.tsx');
const { WalletCardView, balanceAfter } = await import('../app/wallet-card.tsx');
const { problemWords } = await import('../app/stellar-problems.ts');
const { dayWords, refusalWords, schoolWords, walletCountWords } = await import('../app/certificates-words.ts');
const { MESSAGES, getLocale, t } = await import('../lib/i18n/index.js');
const { CERTIFICATE_REFUSALS } = await import('../lib/stellar/certificates.ts');

const LANGUAGES = ['en', 'tr'];
const SCHOOL_WALLET = WALLET.publicKey();
const STUDENT = FRIEND.publicKey();
const OTHER = testAccount(4).publicKey();
/** A reference code as the network gives one: 64 small hexadecimal characters. */
const HASH = 'cd'.repeat(32);

const SCHOOL = Object.freeze({ name: 'Hillside School', owner: SCHOOL_WALLET, certificatesGiven: 3 });
const VALID = Object.freeze({
  number: 2,
  student: STUDENT,
  studentName: 'Ada Yılmaz',
  course: 'Woodwork for Beginners',
  givenAtSeconds: 1_770_000_000,
  cancelled: false,
  cancelledAtSeconds: null,
  cancelReason: null,
});
const CANCELLED = Object.freeze({
  number: 3,
  student: STUDENT,
  studentName: 'Ada Yılmaz',
  course: 'Bread Baking',
  givenAtSeconds: 1_771_000_000,
  cancelled: true,
  cancelledAtSeconds: 1_772_000_000,
  cancelReason: 'Entered twice by mistake',
});

/** Draws `element` with the network and the console watched: neither may be touched. */
function draw(element) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    return renderToString(element);
  } finally {
    quiet.restore();
    network.restore();
    assert.deepEqual(quiet.seen, [], 'something was written to the console');
    assert.deepEqual(network.requests, [], 'the network was asked something');
  }
}

/** HTML text with its tags and entities taken out, for looking for words. */
function text(html) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ');
}

/** Whether the page shows the words of `key`, with its values filled in. */
function shows(html, key, locale, values) {
  return text(html).includes(text(t(key, locale, values)));
}

/** Message keys that reached the page as they are, because no word was found for them. */
function bareKeys(html) {
  return Object.keys(MESSAGES.en).filter((key) => html.includes(key));
}

/** A `<button>` or an `<input>` that is not the kit's own piece (a kit piece carries `data-slot`). */
function plainControls(html) {
  return [...html.matchAll(/<(?:button|input|select|textarea)\b[^>]*>/g)].map((match) => match[0]).filter((tag) => !/data-slot=/.test(tag));
}

/** Every button on the page with its words, and whether it rests. */
function buttons(html) {
  return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
    words: text(match[2]).trim(),
    resting: /\bdisabled=""/.test(match[1]),
  }));
}

/** What every drawing here must hold, whatever it shows. */
function assertClean(html, label) {
  assert.deepEqual(bareKeys(html), [], `${label}: a bare message key reached the page`);
  assert.deepEqual(plainControls(html), [], `${label}: a control that is not a kit piece`);
  assert.ok(!/\{\w+\}/.test(text(html)), `${label}: a value was left unfilled`);
}

test('the pinned language is the one the first page reads, whatever language.json holds', async () => {
  assert.equal(getLocale(), 'en');
  assert.equal(await inLanguage('tr', () => getLocale()), 'tr');
  assert.equal(getLocale(), 'en');
});

/* ------------------------------------------------------------------------ */
/* The first page                                                           */
/* ------------------------------------------------------------------------ */

const folders = [];
const startedIn = process.cwd();
after(() => {
  process.chdir(startedIn);
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A temporary project folder: with no record (not published yet), or with the record Tellop writes at a publish. */
function projectFolder(published) {
  const folder = mkdtempSync(path.join(tmpdir(), 'certificates-page-'));
  folders.push(folder);
  if (published) {
    mkdirSync(path.join(folder, 'stellar', 'contracts'), { recursive: true });
    writeFileSync(
      path.join(folder, 'stellar', 'contracts', 'certificates.json'),
      JSON.stringify({ contractId: CONTRACT_ID, publishedAt: '2026-01-15T10:00:00Z', wasmSha256: 'ef'.repeat(32), checked: false }),
    );
  }
  return folder;
}

/** The first page as the server draws it from `folder`, in `locale`. */
async function firstPage(folder, locale) {
  process.chdir(folder);
  try {
    return await inLanguage(locale, async () => draw(await Page()));
  } finally {
    process.chdir(startedIn);
  }
}

test('before publishing, the first page explains itself, shows two example certificates and the guide, and draws nothing to press', async () => {
  const folder = projectFolder(false);
  for (const locale of LANGUAGES) {
    const html = await firstPage(folder, locale);
    assert.match(html, /^<main\b[^>]*\bdata-tellop-app-marker="ok"/, 'the marker is on the outermost element');
    // What the app is, and how it works.
    for (const key of ['app.title', 'app.tagline', 'stellar.testNetwork', 'stellar.testMoneyApp', 'intro.howTitle']) {
      assert.ok(shows(html, key, locale), `${locale} ${key}`);
    }
    // What it shows about Stellar, as three facts: where the record is kept, who may change it, and that a certificate stays with its wallet.
    for (const key of ['intro.factRecord', 'intro.factSchool', 'intro.factStays']) {
      assert.ok(shows(html, key, locale), `${locale} ${key}`);
    }
    assert.equal(html.match(/<ul class="cert-points">([\s\S]*?)<\/ul>/)?.[1].match(/<li>/g)?.length, 3);
    // "The school cannot erase a certificate" is true, and so is this: the test network itself is cleared now and then.
    assert.ok(shows(html, 'intro.testNetwork', locale), `${locale} the first page says that the test network is cleared`);
    for (const step of ['Publish', 'Give', 'Verify', 'Cancel']) {
      assert.ok(shows(html, `intro.step${step}Title`, locale), `${locale} step ${step}`);
      assert.ok(shows(html, `intro.step${step}`, locale), `${locale} step ${step}`);
    }
    assert.equal(html.match(/<ol class="cert-steps">([\s\S]*?)<\/ol>/)?.[1].match(/<li>/g)?.length, 4);
    // Two example certificates, one valid and one cancelled, each marked as an example.
    for (const key of ['sample.title', 'sample.note', 'sample.school', 'sample.studentOne', 'sample.courseOne', 'sample.studentTwo', 'sample.courseTwo', 'sample.reasonTwo']) {
      assert.ok(shows(html, key, locale), `${locale} ${key}`);
    }
    const sheets = html.match(/<article\b[^>]*>/g) ?? [];
    assert.deepEqual(sheets.map((tag) => tag.match(/data-state="([a-z]+)"/)?.[1]), ['valid', 'cancelled']);
    assert.equal(text(html).split(t('certificate.example', locale)).length - 1, 2, 'each example says that it is one');
    // The guide: where to publish, and what goes into each of the two values.
    for (const key of ['guide.title', 'guide.intro', 'guide.stepOpen', 'guide.stepValues', 'guide.owner', 'guide.stepPublish', 'guide.fixed']) {
      assert.ok(shows(html, key, locale), `${locale} ${key}`);
    }
    assert.ok(shows(html, 'guide.schoolName', locale, { most: '64' }));
    // Tellop's Stellar page labels each value with its name in plain words: "owner" reads "Owner", "school_name" reads "School name".
    assert.ok(text(html).includes('“Owner”') && text(html).includes('“School name”'), 'each value is named as the Stellar page names it');
    assert.ok(!/school_name|“owner”/.test(text(html)), 'no value is named the way the contract spells it');
    // The section is "What a certificate looks like": its heading and its words say that these are examples, before
    // the first of them, and nothing tells a person to type where there is no field yet.
    assert.equal(text(html.match(/<h2 id="verify-title">([\s\S]*?)<\/h2>/)?.[1] ?? '').trim(), t('sample.title', locale));
    const note = html.indexOf(text(t('sample.note', locale)).slice(0, 20));
    assert.ok(note >= 0 && note < html.indexOf('<article'), `${locale}: the examples are explained before the first one`);
    assert.ok(!shows(html, 'verify.title', locale) && !shows(html, 'verify.intro', locale), `${locale}: no promise of a field before publishing`);
    // The desk says that what is written is public, and that it opens after the publish.
    for (const key of ['desk.title', 'desk.publicTitle', 'desk.publicBody', 'desk.notPublished']) {
      assert.ok(shows(html, key, locale), `${locale} ${key}`);
    }
    // Nothing to press and nothing to fill in: every press could only fail.
    assert.ok(!/<(?:button|input|form|a)\b/.test(html), 'no button, field, form or link before publishing');
    assert.ok(!shows(html, 'wallet.checking', locale), 'no wallet is looked for before publishing');
    assert.ok(!html.includes('stellar.expert'));
    assertClean(html, `${locale} before publishing`);
  }
});

test('the first page shows a certificate before it explains: the name, the certificates, how it works, the guide, the desk', async () => {
  const folder = projectFolder(false);
  for (const locale of LANGUAGES) {
    const html = await firstPage(folder, locale);
    const places = ['<h1', '<article', 'class="cert-points"', 'class="cert-steps"', 'id="guide-title"', 'id="desk-title"'].map((mark) => html.indexOf(mark));
    assert.ok(places.every((place) => place >= 0), `${locale}: a part of the first page is missing (${places})`);
    assert.deepEqual([...places].sort((a, b) => a - b), places, `${locale}: the parts are out of order`);
    // That this is the test network, and that the money is test money, come before the name itself.
    assert.ok(html.indexOf(text(t('stellar.testNetwork', locale))) < html.indexOf('<h1'), locale);
    assert.ok(html.indexOf(text(t('stellar.testMoneyApp', locale)).slice(0, 12)) < html.indexOf('<h1'), locale);
    // One name for the page, and each section under a heading of its own.
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.equal((html.match(/<h2\b/g) ?? []).length, 4, `${locale}: verify, how it works, the guide, the desk`);
  }
});

test('after publishing, the first paint only says that the school’s record is being read', async () => {
  const folder = projectFolder(true);
  for (const locale of LANGUAGES) {
    const html = await firstPage(folder, locale);
    assert.match(html, /^<main\b[^>]*\bdata-tellop-app-marker="ok"/);
    for (const key of ['app.title', 'verify.title', 'verify.schoolReading', 'desk.title', 'desk.publicBody', 'desk.resting']) {
      assert.ok(shows(html, key, locale), `${locale} ${key}`);
    }
    // The examples and the guide belong to "not published yet".
    for (const key of ['sample.note', 'guide.title', 'desk.notPublished']) assert.ok(!shows(html, key, locale), `${locale} ${key}`);
    assert.ok(!html.includes('<article'));
    assert.ok(!/<(?:button|input|form)\b/.test(html), 'nothing to press until the record is read');
    assertClean(html, `${locale} after publishing`);
  }
});

test('the working part alone draws the same two states from the contract’s address', () => {
  for (const locale of LANGUAGES) {
    const before = draw(createElement(CertificatesArea, { contractId: null, locale }));
    assert.ok(shows(before, 'guide.title', locale) && shows(before, 'desk.notPublished', locale));
    const published = draw(createElement(CertificatesArea, { contractId: CONTRACT_ID, locale }));
    assert.ok(shows(published, 'verify.schoolReading', locale) && shows(published, 'desk.resting', locale));
    assert.ok(!shows(published, 'guide.title', locale));
  }
});

/* ------------------------------------------------------------------------ */
/* Verify a certificate                                                     */
/* ------------------------------------------------------------------------ */

const NO_RETRY = () => {};

test('once the school is read, verify shows its name, how many certificates it gave, one field and one button', () => {
  for (const locale of LANGUAGES) {
    for (const certificatesGiven of [0, 1, 3]) {
      const school = { ...SCHOOL, certificatesGiven };
      const html = draw(createElement(VerifySection, { locale, contractId: CONTRACT_ID, school: { kind: 'ready', school }, onRetry: NO_RETRY }));
      assert.ok(text(html).includes(text(schoolWords(school, locale))), `${locale} ${certificatesGiven}`);
      assert.ok(text(html).includes(SCHOOL.name));
      for (const key of ['verify.title', 'verify.intro', 'verify.field', 'verify.fieldHint']) assert.ok(shows(html, key, locale), `${locale} ${key}`);
      assert.equal((html.match(/<input\b/g) ?? []).length, 1);
      assert.deepEqual(buttons(html), [{ words: t('verify.action', locale), resting: false }]);
      assert.ok(!html.includes('<article'), 'no certificate before a press');
      // Until a press has an answer, an empty frame holds the certificate's place and says what comes next.
      assert.ok(shows(html, 'verify.blank', locale), `${locale} the empty frame`);
      assert.match(html, /<div class="cert-blank">/);
      // The answer's live region is in the page before any answer, so a screen reader hears the first one too.
      assert.match(html, /<div aria-live="polite" class="cert-verify-result"><\/div>/);
      assertClean(html, `${locale} verify ready`);
    }
  }
});

test('no rule of the stylesheet hides the answer’s live region, empty or not', () => {
  const sheet = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((match) => match[1].includes('cert-verify-result'));
  for (const [, selector, body] of rules) {
    assert.ok(!/\b(?:display\s*:\s*none|visibility\s*:\s*hidden)/.test(body), `${selector.trim()} hides the live region`);
  }
});

test('a school that cannot be read is an ordinary state in words, with one Try again and no field', () => {
  for (const locale of LANGUAGES) {
    for (const reason of ['contract-not-found', 'contract-archived', 'unreachable', 'busy', 'no-such-call', 'unexpected-answer', 'call-refused']) {
      const html = draw(createElement(VerifySection, { locale, contractId: CONTRACT_ID, school: { kind: 'problem', reason }, onRetry: NO_RETRY }));
      assert.ok(text(html).includes(text(problemWords(reason, locale))), `${locale} ${reason}`);
      // A cleared test network gets a line of its own: the certificates are gone, and a new publish starts empty.
      assert.equal(shows(html, 'verify.cleared', locale), reason === 'contract-not-found', `${locale} ${reason}`);
      assert.deepEqual(buttons(html), [{ words: t('wallet.tryAgain', locale), resting: false }]);
      assert.ok(!/<input\b/.test(html));
      assertClean(html, `${locale} ${reason}`);
    }
  }
});

function result(view, locale) {
  return draw(createElement(VerifyResult, { locale, view, schoolName: SCHOOL.name }));
}

test('a press of Verify shows the certificate, "no certificate has this number", a wallet’s certificates or a problem', () => {
  for (const locale of LANGUAGES) {
    for (const view of [{ kind: 'idle' }, { kind: 'reading' }, { kind: 'typed-problem', problem: 'neither' }]) assert.equal(result(view, locale), '');

    const found = result({ kind: 'certificate', certificate: VALID }, locale);
    assert.equal((found.match(/<article\b/g) ?? []).length, 1);
    assert.ok(text(found).includes(VALID.studentName) && text(found).includes(VALID.course));

    const missing = result({ kind: 'no-certificate', number: 41 }, locale);
    assert.ok(shows(missing, 'verify.notFound', locale, { number: '41' }));
    assert.ok(!missing.includes('<article') && !missing.includes('role="alert"'), 'not found is an answer, not an error');

    const none = result({ kind: 'wallet', wallet: OTHER, certificates: [] }, locale);
    assert.ok(text(none).includes(text(walletCountWords(0, locale))));
    assert.ok(!none.includes('<article') && !none.includes('role="alert"'));

    const two = result({ kind: 'wallet', wallet: STUDENT, certificates: [VALID, CANCELLED] }, locale);
    assert.ok(text(two).includes(text(walletCountWords(2, locale))));
    assert.deepEqual((two.match(/<article\b[^>]*>/g) ?? []).map((tag) => tag.match(/data-state="([a-z]+)"/)?.[1]), ['valid', 'cancelled']);
    assert.ok(two.indexOf(VALID.course) < two.indexOf(CANCELLED.course), 'the oldest comes first');

    const busy = result({ kind: 'problem', reason: 'busy' }, locale);
    assert.ok(text(busy).includes(text(problemWords('busy', locale))) && !shows(busy, 'verify.cleared', locale));
    const cleared = result({ kind: 'problem', reason: 'contract-not-found' }, locale);
    assert.ok(text(cleared).includes(text(problemWords('contract-not-found', locale))) && shows(cleared, 'verify.cleared', locale));

    for (const html of [found, missing, none, two, busy, cleared]) assertClean(html, `${locale} verify result`);
  }
});

/* ------------------------------------------------------------------------ */
/* The certificate                                                          */
/* ------------------------------------------------------------------------ */

function sheet(certificate, locale, example = false) {
  return draw(createElement(CertificateSheet, { locale, sheet: sheetOf(certificate, SCHOOL.name, locale), example }));
}

/** The stamp's words as a screen reader hears them: its hidden label, then the state. */
function stampWords(html) {
  return html.match(/<p class="cert-stamp"><span class="sr-only">([^<]*)<\/span>([^<]*)<\/p>/)?.slice(1).join('');
}

test('a valid certificate shows the school, the student, the course, its number, its day, the wallet and "valid"', () => {
  for (const locale of LANGUAGES) {
    const html = sheet(VALID, locale);
    const words = text(html);
    assert.match(html, /^<article\b[^>]*data-state="valid"/);
    for (const part of [SCHOOL.name, VALID.studentName, VALID.course, STUDENT, dayWords(VALID.givenAtSeconds, locale)]) {
      assert.ok(words.includes(part), `${locale}: ${part}`);
    }
    assert.ok(shows(html, 'certificate.title', locale, { number: '2' }));
    for (const key of ['certificate.givenTo', 'certificate.forCourse', 'certificate.state', 'certificate.valid', 'certificate.givenOn', 'certificate.wallet', 'certificate.foot']) {
      assert.ok(shows(html, key, locale), `${locale} ${key}`);
    }
    for (const key of ['certificate.cancelled', 'certificate.cancelledOn', 'certificate.reason', 'certificate.example']) {
      assert.ok(!shows(html, key, locale), `${locale} ${key}`);
    }
    // The stamp is the one mark of the state, and a screen reader hears it too: "State: Valid", once, before the facts.
    assert.equal(stampWords(html), `${t('certificate.state', locale)}: ${t('certificate.valid', locale)}`);
    assert.equal(text(html).split(t('certificate.valid', locale)).length - 1, 1, `${locale}: the state is said once`);
    assert.ok(html.indexOf('class="cert-stamp"') < html.indexOf('class="cert-facts"'), `${locale}: the state comes before the facts`);
    assert.ok(!/aria-hidden="true" class="cert-(?:mark|stamp)"/.test(html) && /<span aria-hidden="true" class="cert-seal">/.test(html), 'only the seal is for the eye only');
    assertClean(html, `${locale} valid`);
  }
});

test('a cancelled certificate keeps every word and adds "cancelled", the day and the school’s reason', () => {
  for (const locale of LANGUAGES) {
    const html = sheet(CANCELLED, locale);
    const words = text(html);
    assert.match(html, /^<article\b[^>]*data-state="cancelled"/);
    for (const part of [SCHOOL.name, CANCELLED.studentName, CANCELLED.course, STUDENT, CANCELLED.cancelReason]) assert.ok(words.includes(part), part);
    assert.ok(words.includes(dayWords(CANCELLED.givenAtSeconds, locale)) && words.includes(dayWords(CANCELLED.cancelledAtSeconds, locale)));
    for (const key of ['certificate.cancelled', 'certificate.cancelledOn', 'certificate.reason']) assert.ok(shows(html, key, locale), `${locale} ${key}`);
    assert.ok(!shows(html, 'certificate.valid', locale), 'a cancelled certificate never reads as valid');
    // The stamp is the one mark of the state, and a screen reader hears it too: "State: Cancelled".
    assert.equal(stampWords(html), `${t('certificate.state', locale)}: ${t('certificate.cancelled', locale)}`);
    assertClean(html, `${locale} cancelled`);
  }
});

test('only an example is marked as one', () => {
  for (const locale of LANGUAGES) {
    assert.ok(shows(sheet(VALID, locale, true), 'certificate.example', locale));
    assert.ok(!shows(sheet(VALID, locale, false), 'certificate.example', locale));
  }
});

test('what a person typed is drawn as text, never as HTML', () => {
  const hostile = {
    ...CANCELLED,
    studentName: '<img src=x onerror=alert(1)>',
    course: '"><script>alert(2)</script>',
    cancelReason: '<b>bold</b> & more',
  };
  const html = draw(createElement(CertificateSheet, { locale: 'en', sheet: sheetOf(hostile, '<i>School</i>', 'en') }));
  assert.ok(!/<(?:img|script|b|i)\b/.test(html), 'typed text became an element');
  const words = text(html);
  for (const typed of [hostile.studentName, hostile.course, hostile.cancelReason, '<i>School</i>']) assert.ok(words.includes(typed), typed);
});

/* ------------------------------------------------------------------------ */
/* The wallet card                                                          */
/* ------------------------------------------------------------------------ */

const AT_REST = Object.freeze({ connectWait: null, fundingWait: null, fundingProblem: null, funded: null, busy: false });
const NO_PRESS = () => {};

/** The wallet card in one state. The forms are a mark here: who is drawn them is what is asked. */
function card(state, locale) {
  return draw(
    createElement(
      WalletCardView,
      {
        locale,
        schoolWallet: SCHOOL_WALLET,
        state: { ...AT_REST, balance: { kind: 'reading' }, ...state },
        onConnect: NO_PRESS,
        onGetTestMoney: NO_PRESS,
        onReadBalance: NO_PRESS,
      },
      (address) => createElement('div', { 'data-the-forms': address }),
    ),
  );
}

const SHORT = (address) => `${address.slice(0, 4)}…${address.slice(-4)}`;

test('before a wallet is connected, the card only looks, points to the browser, or offers to connect', () => {
  for (const locale of LANGUAGES) {
    const checking = card({ wallet: { kind: 'checking' } }, locale);
    assert.ok(shows(checking, 'wallet.checking', locale));
    assert.deepEqual(buttons(checking), []);

    // Inside Tellop's preview no wallet can run: one line, and no connect button.
    const preview = card({ wallet: { kind: 'preview' } }, locale);
    assert.ok(text(preview).includes(text(problemWords('open-in-browser', locale))));
    assert.deepEqual(buttons(preview), []);
    assert.ok(!/<a\b/.test(preview));

    // No Varial in this browser: words, a resting connect button, and where to get Varial.
    const missing = card({ wallet: { kind: 'missing' } }, locale);
    assert.ok(text(missing).includes(text(problemWords('wallet-missing', locale))));
    assert.deepEqual(buttons(missing), [{ words: t('wallet.connect', locale), resting: true }]);
    assert.match(missing, /<a\b[^>]*href="https:\/\/varialwallet\.com\/"[^>]*rel="noopener noreferrer"/);
    assert.ok(shows(missing, 'wallet.getFreighter', locale));

    const ready = card({ wallet: { kind: 'ready', problem: null } }, locale);
    assert.deepEqual(buttons(ready), [{ words: t('wallet.connect', locale), resting: false }]);
    assert.ok(!ready.includes('role="alert"'));

    const declined = card({ wallet: { kind: 'ready', problem: 'declined' } }, locale);
    assert.ok(text(declined).includes(text(problemWords('declined', locale))));
    assert.deepEqual(buttons(declined), [{ words: t('wallet.connect', locale), resting: false }]);

    const connecting = card({ wallet: { kind: 'connecting' }, connectWait: { stage: 'connecting', slow: false } }, locale);
    assert.deepEqual(buttons(connecting), [{ words: t('wallet.connecting', locale), resting: true }]);
    assert.ok(shows(connecting, 'wallet.freighterOpening', locale));

    // A wallet on another network is asked to switch to the test network.
    const elsewhere = card({ wallet: { kind: 'wrong-network', address: SCHOOL_WALLET, busy: false } }, locale);
    assert.ok(shows(elsewhere, 'wallet.wrongNetwork', locale) && text(elsewhere).includes(SHORT(SCHOOL_WALLET)));
    assert.deepEqual(buttons(elsewhere), [{ words: t('wallet.checkAgain', locale), resting: false }]);

    for (const html of [checking, preview, missing, ready, declined, connecting, elsewhere]) {
      assert.ok(shows(html, 'desk.walletTitle', locale) && shows(html, 'desk.walletIntro', locale));
      assert.ok(!html.includes('data-the-forms'), 'no form before the school’s wallet is connected');
      assertClean(html, `${locale} wallet card`);
    }
  }
});

test('a connected wallet that is not the school’s is told so, and is drawn no form whatever test XLM it has', () => {
  for (const locale of LANGUAGES) {
    for (const balance of [{ kind: 'funded', testMoney: '10000.0000000' }, { kind: 'not-funded' }, { kind: 'reading' }, { kind: 'problem', reason: 'busy' }]) {
      const html = card({ wallet: { kind: 'connected', address: OTHER }, balance }, locale);
      assert.ok(shows(html, 'desk.notTheSchool', locale, { school: SHORT(SCHOOL_WALLET) }), `${locale} ${balance.kind}`);
      assert.ok(text(html).includes(SHORT(OTHER)));
      assert.deepEqual(buttons(html), [{ words: t('desk.connectAgain', locale), resting: false }]);
      assert.ok(!html.includes('data-the-forms'));
      // Its test XLM is of no use here, so it is neither shown nor offered.
      assert.ok(!shows(html, 'wallet.balance', locale) && !shows(html, 'wallet.getTestMoney', locale));
      assertClean(html, `${locale} another wallet`);
    }
  }
});

test('the school’s wallet is drawn the forms only once it has test XLM; without any it is offered free test XLM', () => {
  for (const locale of LANGUAGES) {
    const school = { kind: 'connected', address: SCHOOL_WALLET };

    const reading = card({ wallet: school, balance: { kind: 'reading' } }, locale);
    assert.ok(shows(reading, 'wallet.balanceReading', locale));
    assert.deepEqual(buttons(reading), []);
    assert.ok(!reading.includes('data-the-forms'));

    const empty = card({ wallet: school, balance: { kind: 'not-funded' } }, locale);
    assert.ok(shows(empty, 'desk.needsTestMoney', locale));
    assert.ok(shows(empty, 'stellar.testMoney', locale, { amount: '0' }));
    assert.deepEqual(buttons(empty), [{ words: t('wallet.getTestMoney', locale), resting: false }]);
    assert.ok(!empty.includes('data-the-forms'));

    const refused = card({ wallet: school, balance: { kind: 'not-funded' }, fundingProblem: 'busy' }, locale);
    assert.ok(text(refused).includes(text(problemWords('busy', locale))));

    const getting = card({ wallet: school, balance: { kind: 'not-funded' }, fundingWait: { stage: 'funding', slow: false }, busy: true }, locale);
    assert.deepEqual(buttons(getting), [{ words: t('wallet.gettingTestMoney', locale), resting: true }]);

    const unread = card({ wallet: school, balance: { kind: 'problem', reason: 'unreachable' } }, locale);
    assert.ok(text(unread).includes(text(problemWords('unreachable', locale))));
    assert.deepEqual(buttons(unread), [{ words: t('wallet.tryAgain', locale), resting: false }]);
    assert.ok(!unread.includes('data-the-forms'));

    const funded = card({ wallet: school, balance: { kind: 'funded', testMoney: '9999.5000000' } }, locale);
    assert.match(funded, new RegExp(`data-the-forms="${SCHOOL_WALLET}"`));
    assert.ok(shows(funded, 'stellar.testMoney', locale, { amount: locale === 'tr' ? '9.999,5' : '9,999.5' }));
    assert.ok(!shows(funded, 'desk.notTheSchool', locale) && !shows(funded, 'desk.needsTestMoney', locale));

    const justFunded = card({ wallet: school, balance: { kind: 'funded', testMoney: '10000.0000000' }, funded: { hash: HASH } }, locale);
    assert.ok(shows(justFunded, 'wallet.funded', locale));
    assert.match(justFunded, new RegExp(`href="https://stellar\\.expert/explorer/testnet/tx/${HASH}"`));

    for (const html of [reading, empty, refused, getting, unread, funded, justFunded]) assertClean(html, `${locale} the school’s wallet`);
  }
});

/* ------------------------------------------------------------------------ */
/* The school's desk                                                        */
/* ------------------------------------------------------------------------ */

test('the note that what is written is public is always above the desk; the desk itself rests until the school is read', () => {
  for (const locale of LANGUAGES) {
    const views = [
      [{ kind: 'not-published' }, 'desk.notPublished'],
      [{ kind: 'reading' }, 'desk.resting'],
      [{ kind: 'problem', reason: 'contract-not-found' }, 'desk.resting'],
      // The school is read: the wallet card's first paint, which only looks for the wallet.
      [{ kind: 'ready', school: SCHOOL }, 'wallet.checking'],
    ];
    for (const [school, key] of views) {
      const html = draw(createElement(SchoolDesk, { locale, contractId: school.kind === 'not-published' ? null : CONTRACT_ID, school, onChanged: NO_PRESS }));
      for (const always of ['desk.title', 'desk.intro', 'desk.publicTitle', 'desk.publicBody']) assert.ok(shows(html, always, locale), `${locale} ${school.kind} ${always}`);
      assert.ok(shows(html, key, locale), `${locale} ${school.kind}`);
      assert.ok(html.indexOf('cert-public-note') < html.indexOf(text(t(key, locale)).slice(0, 12)), 'the note comes first');
      if (school.kind !== 'ready') {
        // The wallet card's place at rest: its title, why the desk is closed, then what will open there. Nothing to press.
        assert.ok(shows(html, 'desk.walletTitle', locale) && shows(html, 'desk.walletIntro', locale), `${locale} ${school.kind}`);
        assert.ok(html.indexOf(text(t(key, locale)).slice(0, 12)) < html.indexOf(text(t('desk.walletIntro', locale)).slice(0, 12)), 'closed before connect');
      }
      assert.ok(!/<(?:input|form)\b/.test(html), 'no form on a first paint');
      assert.deepEqual(buttons(html), []);
      assertClean(html, `${locale} desk ${school.kind}`);
    }
  }
});

const DESK = Object.freeze({ address: SCHOOL_WALLET, busy: false, onBusy: NO_PRESS, onChanged: NO_PRESS });

test('the give form asks for a wallet address, a name and a course; the cancel form for a number and a reason', () => {
  for (const locale of LANGUAGES) {
    const give = draw(createElement(GiveForm, { locale, contractId: CONTRACT_ID, schoolName: SCHOOL.name, desk: DESK, given: 3, onGiven: NO_PRESS, onUnsure: NO_PRESS }));
    for (const key of ['desk.giveTitle', 'desk.student', 'desk.studentHint', 'desk.studentName', 'desk.studentNameHint', 'desk.course']) {
      assert.ok(shows(give, key, locale), `${locale} ${key}`);
    }
    assert.equal((give.match(/<input\b/g) ?? []).length, 3);
    assert.equal(text(give).split(text(t('desk.count', locale, { count: '0', most: '64' }))).length - 1, 2, 'the name and the course each show their count');
    assert.deepEqual(buttons(give), [{ words: t('desk.giveAction', locale), resting: false }]);

    const cancel = draw(createElement(CancelForm, { locale, contractId: CONTRACT_ID, schoolName: SCHOOL.name, desk: DESK, onCancelled: NO_PRESS }));
    for (const key of ['desk.cancelTitle', 'desk.cancelIntro', 'desk.cancelNumber', 'desk.cancelReason', 'desk.cancelReasonHint']) {
      assert.ok(shows(cancel, key, locale), `${locale} ${key}`);
    }
    assert.equal((cancel.match(/<input\b/g) ?? []).length, 2);
    assert.deepEqual(buttons(cancel), [{ words: t('desk.cancelAction', locale), resting: false }]);

    // While anything at the desk is underway, both buttons rest.
    const busy = { ...DESK, busy: true };
    assert.deepEqual(buttons(draw(createElement(GiveForm, { locale, contractId: CONTRACT_ID, schoolName: SCHOOL.name, desk: busy, given: 3, onGiven: NO_PRESS, onUnsure: NO_PRESS }))), [
      { words: t('desk.giveAction', locale), resting: true },
    ]);
    assert.deepEqual(buttons(draw(createElement(CancelForm, { locale, contractId: CONTRACT_ID, schoolName: SCHOOL.name, desk: busy, onCancelled: NO_PRESS }))), [
      { words: t('desk.cancelAction', locale), resting: true },
    ]);
    for (const html of [give, cancel]) {
      assert.ok(!html.includes('<article') && !html.includes('role="alert"'), 'no result before a press');
      assertClean(html, `${locale} forms`);
    }
  }
});

test('before the school’s first certificate the cancel form rests and says why; from the first one on it is offered', () => {
  const forms = (given, locale, giveUnsure = false) =>
    draw(
      createElement(DeskForms, {
        locale,
        contractId: CONTRACT_ID,
        schoolName: SCHOOL.name,
        desk: DESK,
        given,
        giveUnsure,
        onGiven: NO_PRESS,
        onUnsure: NO_PRESS,
        onCancelled: NO_PRESS,
      }),
    );
  for (const locale of LANGUAGES) {
    // Right after publishing no certificate has a number, so every cancel would be refused: no field and no button for it.
    const none = forms(0, locale);
    assert.ok(shows(none, 'desk.giveTitle', locale) && shows(none, 'desk.cancelTitle', locale));
    assert.ok(shows(none, 'desk.cancelNothing', locale), `${locale} the cancel form says why it rests`);
    assert.deepEqual(buttons(none), [{ words: t('desk.giveAction', locale), resting: false }]);
    assert.equal((none.match(/<input\b/g) ?? []).length, 3, 'only the give form has fields');
    assert.equal((none.match(/<form\b/g) ?? []).length, 1);
    for (const key of ['desk.cancelIntro', 'desk.cancelNumber', 'desk.cancelReason']) assert.ok(!shows(none, key, locale), `${locale} ${key}`);

    // Exactly the first certificate, and more: both forms.
    for (const given of [1, 2, 3]) {
      const both = forms(given, locale);
      assert.ok(!shows(both, 'desk.cancelNothing', locale), `${locale} ${given}`);
      assert.deepEqual(buttons(both), [
        { words: t('desk.giveAction', locale), resting: false },
        { words: t('desk.cancelAction', locale), resting: false },
      ]);
      assert.equal((both.match(/<input\b/g) ?? []).length, 5);
      assertClean(both, `${locale} both forms`);
    }
    // A first give that may still go through may have made certificate 1: the cancel form is there for it.
    const unsure = forms(0, locale, true);
    assert.ok(!shows(unsure, 'desk.cancelNothing', locale) && shows(unsure, 'desk.cancelNumber', locale), `${locale} after an unsure give`);
    assertClean(none, `${locale} the give form alone`);
  }
});

test('after a give or a cancel, test XLM that cannot be read again keeps the wallet as it was, so the forms stay', () => {
  const funded = { kind: 'funded', testMoney: '9999.5000000' };
  const busy = { ok: false, reason: 'busy' };
  // Read once more after a change: the failed reading changes nothing, so the card still draws the forms and their result.
  assert.equal(balanceAfter(funded, busy, true), funded);
  for (const locale of LANGUAGES) {
    const html = card({ wallet: { kind: 'connected', address: SCHOOL_WALLET }, balance: balanceAfter(funded, busy, true) }, locale);
    assert.match(html, new RegExp(`data-the-forms="${SCHOOL_WALLET}"`), `${locale} the forms stay`);
    assert.ok(!html.includes('role="alert"') && !shows(html, 'wallet.tryAgain', locale));
  }
  // A good reading always shows, kept or not.
  const answer = { ok: true, state: 'funded', address: SCHOOL_WALLET, testMoney: '9998.0000000', others: [] };
  assert.deepEqual(balanceAfter(funded, answer, true), { kind: 'funded', testMoney: '9998.0000000' });
  assert.deepEqual(balanceAfter(funded, { ok: true, state: 'not-funded', address: SCHOOL_WALLET }, true), { kind: 'not-funded' });
  // A first reading, or one after "Try again", shows a problem as one, with its own Try again.
  assert.deepEqual(balanceAfter({ kind: 'reading' }, busy, false), { kind: 'problem', reason: 'busy' });
  assert.deepEqual(balanceAfter(funded, busy, false), { kind: 'problem', reason: 'busy' });
  // After free test XLM was asked for, the wallet did not have any before: a failed reading says so.
  assert.deepEqual(balanceAfter({ kind: 'not-funded' }, { ok: false, reason: 'unreachable' }, true), { kind: 'problem', reason: 'unreachable' });
});

function outcome(value, locale) {
  return draw(createElement(OutcomeView, { locale, outcome: value, schoolName: SCHOOL.name }));
}

const EXPLORER = new RegExp(`<a\\b[^>]*href="https://stellar\\.expert/explorer/testnet/tx/${HASH}"[^>]*rel="noopener noreferrer"`);

test('a give or a cancel that went through shows the certificate itself, or says that it could not be read yet', () => {
  for (const locale of LANGUAGES) {
    assert.equal(outcome(null, locale), '');

    const given = outcome({ kind: 'done', what: 'give', certificate: VALID, hash: HASH, lookup: STUDENT }, locale);
    assert.ok(shows(given, 'desk.given', locale, { number: '2' }));
    assert.match(given, /<article\b[^>]*data-state="valid"/);
    assert.ok(text(given).includes(VALID.studentName) && text(given).includes(SCHOOL.name));

    const cancelled = outcome({ kind: 'done', what: 'cancel', certificate: CANCELLED, hash: HASH, lookup: '3' }, locale);
    assert.ok(shows(cancelled, 'desk.cancelled', locale, { number: '3' }));
    assert.match(cancelled, /<article\b[^>]*data-state="cancelled"/);
    assert.ok(text(cancelled).includes(CANCELLED.cancelReason));

    // It went through, but the one reading after it did not show it yet: said so, and never offered again.
    // The form is cleared by then, so the words carry what to look it up by: the whole wallet address, or the number.
    const givenUnread = outcome({ kind: 'done', what: 'give', certificate: null, hash: HASH, lookup: STUDENT }, locale);
    assert.ok(shows(givenUnread, 'desk.givenUnread', locale, { wallet: STUDENT }) && !givenUnread.includes('<article'));
    assert.ok(text(givenUnread).includes(STUDENT));
    const cancelledUnread = outcome({ kind: 'done', what: 'cancel', certificate: null, hash: HASH, lookup: '3' }, locale);
    assert.ok(shows(cancelledUnread, 'desk.cancelledUnread', locale, { number: '3' }) && !cancelledUnread.includes('<article'));
    assert.notEqual(text(givenUnread), text(cancelledUnread));

    for (const html of [given, cancelled, givenUnread, cancelledUnread]) {
      assert.ok(!html.includes('role="alert"'), 'a change that went through is never an error');
      assert.match(html, EXPLORER);
      assert.ok(shows(html, 'wallet.seeOnExplorer', locale));
      assertClean(html, `${locale} done`);
    }
  }
});

test('a change that may still go through is a status with a warning to look first; one that did not go ahead says why', () => {
  for (const locale of LANGUAGES) {
    // It says how to look before trying again: by the student's whole wallet address for a give, by the number for a cancel.
    const pending = outcome({ kind: 'may-still-go-through', what: 'give', hash: HASH, lookup: STUDENT }, locale);
    assert.ok(text(pending).includes(text(problemWords('still-pending', locale))) && shows(pending, 'desk.pendingGive', locale, { wallet: STUDENT }));
    assert.ok(pending.includes('role="status"') && !pending.includes('role="alert"'));
    assert.match(pending, EXPLORER);
    const pendingCancel = outcome({ kind: 'may-still-go-through', what: 'cancel', hash: HASH, lookup: '3' }, locale);
    assert.ok(shows(pendingCancel, 'desk.pendingCancel', locale, { number: '3' }) && !shows(pendingCancel, 'desk.pendingGive', locale, { wallet: STUDENT }));
    assert.ok(pendingCancel.includes('role="status"') && !pendingCancel.includes('role="alert"'));
    assertClean(pendingCancel, `${locale} a cancel that may still go through`);

    for (const code of Object.values(CERTIFICATE_REFUSALS)) {
      const refused = outcome({ kind: 'failed', reason: 'call-refused', code, hash: null }, locale);
      assert.ok(text(refused).includes(text(refusalWords(code, locale))), `${locale} ${code}`);
      assert.ok(refused.includes('role="alert"') && !/<a\b/.test(refused));
      assertClean(refused, `${locale} refusal ${code}`);
    }

    const declined = outcome({ kind: 'failed', reason: 'declined', hash: null }, locale);
    assert.ok(text(declined).includes(text(problemWords('declined', locale))) && !/<a\b/.test(declined));
    const foreign = outcome({ kind: 'failed', reason: 'needs-another-signature', hash: null }, locale);
    assert.ok(shows(foreign, 'desk.onlySchoolSigns', locale));
    const noMoney = outcome({ kind: 'failed', reason: 'not-funded', hash: null }, locale);
    assert.ok(text(noMoney).includes(text(problemWords('not-funded', locale))));
    // Refused on the network itself: it is on Stellar Expert, so the link is there.
    const onNetwork = outcome({ kind: 'failed', reason: 'call-refused', code: 903, hash: HASH }, locale);
    assert.match(onNetwork, EXPLORER);
    for (const html of [pending, declined, foreign, noMoney, onNetwork]) assertClean(html, `${locale} not done`);
  }
});
