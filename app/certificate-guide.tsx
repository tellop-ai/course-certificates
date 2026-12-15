import { Landmark, Lock, PenLine } from 'lucide-react';

import { formatDate } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { MOST_TEXT_CHARACTERS } from '../lib/stellar/certificates.ts';

import { CertificateSheet } from './certificate-sheet.tsx';
import type { Sheet } from './certificate-sheet.tsx';

/**
 * What the page shows before the school publishes its contract, which is how
 * Tellop's preview first shows the app: two example certificates, and the
 * guide to publishing. Nothing here asks the network or a wallet for anything.
 */

/** The example days, as plain days: they are the same day wherever the page is read. */
const EXAMPLE_DAYS = Object.freeze({ givenOne: '2026-03-14', givenTwo: '2026-02-02', cancelledTwo: '2026-02-09' });

/** Shortened on purpose: an example shows the shape of a wallet address, never a real one. */
const EXAMPLE_WALLETS = Object.freeze({ one: 'GA7B…K2QD', two: 'GC4M…X3TE' });

/** The two example sheets: one valid, one cancelled. Their words are made up and come from the locale files. */
export function exampleSheets(locale: Locale): readonly [Sheet, Sheet] {
  const schoolName = t('sample.school', locale);
  return [
    {
      schoolName,
      number: 1,
      studentName: t('sample.studentOne', locale),
      course: t('sample.courseOne', locale),
      givenOn: formatDate(EXAMPLE_DAYS.givenOne, locale),
      wallet: EXAMPLE_WALLETS.one,
      cancelled: null,
    },
    {
      schoolName,
      number: 2,
      studentName: t('sample.studentTwo', locale),
      course: t('sample.courseTwo', locale),
      givenOn: formatDate(EXAMPLE_DAYS.givenTwo, locale),
      wallet: EXAMPLE_WALLETS.two,
      cancelled: { on: formatDate(EXAMPLE_DAYS.cancelledTwo, locale), reason: t('sample.reasonTwo', locale) },
    },
  ];
}

/**
 * A valid and a cancelled certificate, each marked as an example. The section
 * above them (`certificate-verify.tsx`) says in its heading and its words that
 * they are examples.
 */
export function ExampleCertificates({ locale }: { readonly locale: Locale }) {
  const [valid, cancelled] = exampleSheets(locale);
  return (
    <div className="cert-sheets">
      <CertificateSheet example locale={locale} sheet={valid} />
      <CertificateSheet example locale={locale} sheet={cancelled} />
    </div>
  );
}

/**
 * How the school publishes the contract: on Tellop's Stellar page, with its two
 * values filled in. Get empties both values on a person's Mac, so this says
 * in plain words what goes into each.
 *
 * Drawn as an open letter: what is missing and what cannot be changed later on
 * the left, the three steps on the right, and each of the two values on a slip
 * of its own.
 */
export function PublishGuide({ locale }: { readonly locale: Locale }) {
  return (
    <section aria-labelledby="guide-title" className="cert-guide">
      <header className="cert-guide-head">
        <h2 id="guide-title">{t('guide.title', locale)}</h2>
        <p>{t('guide.intro', locale)}</p>
      </header>
      <ol className="cert-guide-steps">
        <li>
          <p>{t('guide.stepOpen', locale)}</p>
        </li>
        <li>
          <p>{t('guide.stepValues', locale)}</p>
          <ul className="cert-guide-values">
            <li>
              <PenLine aria-hidden="true" />
              <span>{t('guide.owner', locale)}</span>
            </li>
            <li>
              <Landmark aria-hidden="true" />
              <span>{t('guide.schoolName', locale, { most: String(MOST_TEXT_CHARACTERS) })}</span>
            </li>
          </ul>
        </li>
        <li>
          <p>{t('guide.stepPublish', locale)}</p>
        </li>
      </ol>
      <p className="cert-guide-fixed">
        <Lock aria-hidden="true" />
        <span>{t('guide.fixed', locale)}</span>
      </p>
    </section>
  );
}
