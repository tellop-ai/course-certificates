/**
 * The certificates page's words that depend on a value: a count, a day, a
 * typed mistake, or the contract's own refusal. Every sentence comes from
 * `lib/i18n/locales/`; this file only picks the right one. Each key is written
 * out in full, never built from pieces, so a search for a key finds its use.
 */

import { formatDate } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { CERTIFICATE_REFUSALS, MOST_CERTIFICATES_PER_WALLET, MOST_TEXT_CHARACTERS } from '../lib/stellar/certificates.ts';
import type { School } from '../lib/stellar/certificates.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';

import type { LookupProblem, NumberProblem, TextProblem, WalletProblem } from './certificates-view.ts';
import { typedCount } from './certificates-view.ts';
import { problemWords } from './stellar-problems.ts';

const MOST_CHARACTERS = String(MOST_TEXT_CHARACTERS);

/** The day of a moment the contract keeps in seconds, such as a certificate's `givenAtSeconds`. */
export function dayWords(seconds: number, locale: Locale): string {
  return formatDate(new Date(seconds * 1000), locale);
}

/** One line about the school: its name and how many certificates it gave. */
export function schoolWords(school: School, locale: Locale): string {
  if (school.certificatesGiven === 0) return t('verify.schoolNone', locale, { school: school.name });
  if (school.certificatesGiven === 1) return t('verify.schoolOne', locale, { school: school.name });
  return t('verify.schoolMany', locale, { school: school.name, count: String(school.certificatesGiven) });
}

/** One line above a wallet's certificates: how many it has from this school. */
export function walletCountWords(count: number, locale: Locale): string {
  if (count === 0) return t('verify.walletNone', locale);
  if (count === 1) return t('verify.walletOne', locale);
  return t('verify.walletMany', locale, { count: String(count) });
}

/** What is wrong with what was typed into the verify field. */
export function lookupProblemWords(problem: LookupProblem, locale: Locale): string {
  switch (problem) {
    case 'empty':
      return t('verify.empty', locale);
    case 'no-such-number':
      return t('verify.noSuchNumber', locale);
    case 'neither':
      return t('verify.neither', locale);
  }
}

/** "12 of 64 characters", counted as the contract counts: after the spaces around the text are dropped. */
export function countWords(typed: string, locale: Locale): string {
  return t('desk.count', locale, { count: String(typedCount(typed)), most: MOST_CHARACTERS });
}

/** The texts the school types, each with its own "write something" words. */
export type TextField = 'student-name' | 'course' | 'reason';

function emptyWords(field: TextField, locale: Locale): string {
  switch (field) {
    case 'student-name':
      return t('desk.nameEmpty', locale);
    case 'course':
      return t('desk.courseEmpty', locale);
    case 'reason':
      return t('desk.reasonEmpty', locale);
  }
}

/** What is wrong with a typed text. `count` is how many characters it has. */
export function textProblemWords(field: TextField, problem: TextProblem, count: number, locale: Locale): string {
  if (problem === 'empty') return emptyWords(field, locale);
  return t('desk.tooLong', locale, { count: String(count), most: MOST_CHARACTERS });
}

/** What is wrong with the typed student's wallet address. */
export function walletProblemWords(problem: WalletProblem, locale: Locale): string {
  return problem === 'empty' ? t('desk.studentEmpty', locale) : problemWords('invalid-address', locale);
}

/** What is wrong with the typed certificate number in the cancel form. */
export function numberProblemWords(problem: NumberProblem, locale: Locale): string {
  return problem === 'empty' ? t('desk.numberEmpty', locale) : t('desk.numberNotANumber', locale);
}

/**
 * The words for one of the contract's own refusals, by its number
 * (`CERTIFICATE_REFUSALS`), or `null` for a number the contract does not have.
 */
export function refusalWords(code: number, locale: Locale): string | null {
  switch (code) {
    case CERTIFICATE_REFUSALS.schoolNameLength:
      return t('desk.refusedSchoolName', locale, { most: MOST_CHARACTERS });
    case CERTIFICATE_REFUSALS.studentNameLength:
      return t('desk.refusedStudentName', locale, { most: MOST_CHARACTERS });
    case CERTIFICATE_REFUSALS.courseNameLength:
      return t('desk.refusedCourse', locale, { most: MOST_CHARACTERS });
    case CERTIFICATE_REFUSALS.walletIsFull:
      return t('desk.refusedWalletFull', locale, { most: String(MOST_CERTIFICATES_PER_WALLET) });
    case CERTIFICATE_REFUSALS.noSuchCertificate:
      return t('desk.refusedNoSuch', locale);
    case CERTIFICATE_REFUSALS.alreadyCancelled:
      return t('desk.refusedAlreadyCancelled', locale);
    case CERTIFICATE_REFUSALS.reasonLength:
      return t('desk.refusedReason', locale, { most: MOST_CHARACTERS });
    default:
      return null;
  }
}

/**
 * Why a give or a cancel did not go ahead, in words. The contract's own
 * refusals come first; a call that asks for the school's signature from
 * another wallet says whose wallet it needs; every other reason has the kit's
 * own words.
 */
export function changeProblemWords(problem: { readonly reason: StellarProblem; readonly code?: number }, locale: Locale): string {
  if (problem.reason === 'call-refused' && problem.code !== undefined) {
    const own = refusalWords(problem.code, locale);
    if (own !== null) return own;
  }
  if (problem.reason === 'needs-another-signature') return t('desk.onlySchoolSigns', locale);
  return problemWords(problem.reason, locale);
}
