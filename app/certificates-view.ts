/**
 * What the certificates page shows, decided from what it knows. Every function
 * here is pure: no React, no wallet and no network, so `tests/` can ask each
 * one directly. The pieces that draw (`certificates-area.tsx` and the files it
 * names) only find things out and hand them here.
 *
 * Four decisions live here:
 *  - {@link schoolView}: the school's record, from the contract's address and
 *    the one reading the page makes as it loads.
 *  - {@link readLookup}: what a person typed into "Verify a certificate": a
 *    certificate's number, a wallet address, or neither.
 *  - {@link deskView}: what the school's desk offers a connected wallet, and
 *    {@link offersCancel}: whether there is a certificate to cancel at all.
 *  - {@link checkGive} and {@link checkCancel}: what the school typed, checked
 *    before the wallet is asked for anything.
 *
 * And the rules that keep a change on the page once it went through:
 * {@link keepsTestMoney}, {@link givenAfter}, {@link deskOutcome} and
 * {@link clearsForm}. A give cannot be taken back, so the page never loses
 * sight of one and never invites the same press twice.
 */

import { countCharacters, isAllowedText, isCertificateNumber } from '../lib/stellar/certificates.ts';
import type {
  Certificate,
  CertificateChange,
  CertificateReading,
  CertificateStage,
  School,
  SchoolReading,
  WalletCertificatesReading,
} from '../lib/stellar/certificates.ts';
import { explorerTxUrl, isAccountAddress } from '../lib/stellar/network.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';

/* ------------------------------------------------------------------------ */
/* The school's record                                                      */
/* ------------------------------------------------------------------------ */

/** The school's record, as far as the page knows it. */
export type SchoolView =
  /** The contract is not published yet: nothing is read, and the page shows examples. */
  | { readonly kind: 'not-published' }
  /** Published; the one reading is underway. */
  | { readonly kind: 'reading' }
  | { readonly kind: 'ready'; readonly school: School }
  /** Published, but it could not be read. `contract-not-found` means the test network was cleared. */
  | { readonly kind: 'problem'; readonly reason: StellarProblem };

/** `contractId` is `null` before the contract is published; `reading` is `null` until the first answer. */
export function schoolView(contractId: string | null, reading: SchoolReading | null): SchoolView {
  if (contractId === null) return { kind: 'not-published' };
  if (reading === null) return { kind: 'reading' };
  return reading.ok ? { kind: 'ready', school: reading.school } : { kind: 'problem', reason: reading.reason };
}

/**
 * The reading to show after the school was read again. A reading again that
 * fails (`keep`) leaves the last good answer on the page: the school gave a
 * certificate a moment ago, so its record is there. A first reading, or one
 * after "Try again", shows whatever came back.
 */
export function keptSchoolReading(last: SchoolReading | null, next: SchoolReading, keep: boolean): SchoolReading {
  return keep && !next.ok && last !== null && last.ok ? last : next;
}

/* ------------------------------------------------------------------------ */
/* Verify a certificate                                                     */
/* ------------------------------------------------------------------------ */

export type LookupProblem =
  /** Nothing was typed. */
  | 'empty'
  /** Digits, but no certificate can have that number (0, or past the largest number there is). */
  | 'no-such-number'
  /** Neither digits nor a wallet address. */
  | 'neither';

/** What was typed into the verify field. */
export type Lookup =
  | { readonly kind: 'number'; readonly number: number }
  | { readonly kind: 'wallet'; readonly wallet: string }
  | { readonly kind: 'problem'; readonly problem: LookupProblem };

/**
 * Reads the one verify field: digits are a certificate's number, and a wallet
 * address is a wallet. Spaces around it are dropped, and an address typed in
 * small letters is read as its capitals, which is how addresses are written.
 */
export function readLookup(typed: string): Lookup {
  const text = typed.trim();
  if (text === '') return { kind: 'problem', problem: 'empty' };
  if (/^[0-9]+$/u.test(text)) {
    // Digits too many for a number read as one far past the largest: it is refused like any other.
    const number = Number(text);
    return isCertificateNumber(number) ? { kind: 'number', number } : { kind: 'problem', problem: 'no-such-number' };
  }
  const wallet = text.toUpperCase();
  return isAccountAddress(wallet) ? { kind: 'wallet', wallet } : { kind: 'problem', problem: 'neither' };
}

/** What "Verify a certificate" shows under its field. */
export type VerifyView =
  | { readonly kind: 'idle' }
  | { readonly kind: 'typed-problem'; readonly problem: LookupProblem }
  | { readonly kind: 'reading' }
  /** The certificate with the number asked for. */
  | { readonly kind: 'certificate'; readonly certificate: Certificate }
  /** No certificate has the number asked for. */
  | { readonly kind: 'no-certificate'; readonly number: number }
  /** A wallet's certificates, the oldest first; none is an ordinary answer. */
  | { readonly kind: 'wallet'; readonly wallet: string; readonly certificates: readonly Certificate[] }
  | { readonly kind: 'problem'; readonly reason: StellarProblem };

/** What to show for the certificate asked for by `number`. */
export function numberView(number: number, reading: CertificateReading): VerifyView {
  if (!reading.ok) return { kind: 'problem', reason: reading.reason };
  return reading.certificate === null ? { kind: 'no-certificate', number } : { kind: 'certificate', certificate: reading.certificate };
}

/** What to show for the certificates of `wallet`. */
export function walletView(wallet: string, reading: WalletCertificatesReading): VerifyView {
  if (!reading.ok) return { kind: 'problem', reason: reading.reason };
  return { kind: 'wallet', wallet, certificates: reading.certificates };
}

/* ------------------------------------------------------------------------ */
/* The school's desk                                                        */
/* ------------------------------------------------------------------------ */

/** The connected wallet's test XLM, as the wallet card knows it. */
export type TestMoneyKind = 'reading' | 'not-funded' | 'funded' | 'problem';

/** What the desk offers a connected wallet. */
export type DeskView =
  /** Another wallet: only the school's own wallet gives and cancels, so no form is drawn. */
  | 'not-the-school'
  /** The school's wallet, while its test XLM is read (or could not be read). */
  | 'waiting'
  /** The school's wallet with no test XLM yet: it cannot pay the network's fee. */
  | 'needs-test-money'
  /** The school's wallet, ready: the give form and the cancel form. */
  | 'forms';

/** `schoolWallet` is the wallet named as the owner when the contract was published. */
export function deskView(schoolWallet: string, connected: string, testMoney: TestMoneyKind): DeskView {
  if (connected !== schoolWallet) return 'not-the-school';
  if (testMoney === 'funded') return 'forms';
  return testMoney === 'not-funded' ? 'needs-test-money' : 'waiting';
}

/**
 * Whether the wallet's test XLM stays as the card shows it (`shown`) after it
 * was read once more (`read`). A reading again that fails leaves a wallet that
 * has test XLM as it was: the school gave or cancelled a moment ago, and the
 * forms, with the result they show, must stay on the page. A first reading,
 * or one after "Try again" (`again` is false), shows whatever came back.
 */
export function keepsTestMoney(shown: TestMoneyKind, read: TestMoneyKind, again: boolean): boolean {
  return again && shown === 'funded' && read === 'problem';
}

/**
 * Whether the desk offers the cancel form. Before the school's first
 * certificate there is no number to cancel, so every press would be refused:
 * the form rests and says why. `given` is how many certificates the school
 * has given, as far as the desk knows. `giveUnsure` says that a give sent from
 * here may still go through, so there may be a first certificate after all.
 */
export function offersCancel(given: number, giveUnsure: boolean): boolean {
  return given > 0 || giveUnsure;
}

/**
 * The fewest certificates the school has given once a give went through: one
 * more than before it, or the new certificate's number when that was read.
 * The desk counts from here at once, before the school's record is read again.
 */
export function givenAfter(givenBefore: number, certificate: Certificate | null): number {
  return Math.max(givenBefore + 1, certificate === null ? 0 : certificate.number);
}

/** A wallet address shortened for reading: its first and last four characters. */
export function shortAddress(address: string): string {
  return address.length <= 12 ? address : `${address.slice(0, 4)}…${address.slice(-4)}`;
}

/**
 * The Stellar Expert page of one change, or `null` when no link is drawn: a
 * change that never reached the network has no `hash`, and inside Tellop's
 * preview no link can open.
 */
export function explorerLink(hash: string | null, insidePreview: boolean): string | null {
  return hash === null || insidePreview ? null : explorerTxUrl(hash);
}

/**
 * The step a button shows for a give or a cancel. The reading after the send
 * is part of sending for the person: the button keeps its "Sending…" words.
 */
export function buttonStage(stage: CertificateStage): 'preparing' | 'approving' | 'sending' {
  return stage === 'reading' ? 'sending' : stage;
}

/**
 * How a give or a cancel ended, for the desk to draw. `lookup` is what to type
 * into "Verify a certificate" to see the change: the student's wallet address
 * after a give, the certificate's number after a cancel. The form is cleared
 * by then, so the words that send the school to look carry it.
 */
export type DeskOutcome =
  /** It went through. `certificate` is the new or the cancelled one, or `null` when it could not be read yet. */
  | {
      readonly kind: 'done';
      readonly what: 'give' | 'cancel';
      readonly certificate: Certificate | null;
      readonly hash: string;
      readonly lookup: string;
    }
  /** It was sent and may still go through: a status, not a failure. */
  | { readonly kind: 'may-still-go-through'; readonly what: 'give' | 'cancel'; readonly hash: string | null; readonly lookup: string }
  /** It did not go ahead. `code` is the contract's own number when the contract refused. */
  | { readonly kind: 'failed'; readonly reason: StellarProblem; readonly code?: number; readonly hash: string | null };

/** What the desk draws after a give or a cancel. */
export function deskOutcome(what: 'give' | 'cancel', change: CertificateChange, lookup: string): DeskOutcome {
  if (change.ok) return { kind: 'done', what, certificate: change.certificate, hash: change.hash, lookup };
  if (change.reason === 'still-pending') return { kind: 'may-still-go-through', what, hash: change.hash, lookup };
  return change.code === undefined
    ? { kind: 'failed', reason: change.reason, hash: change.hash }
    : { kind: 'failed', reason: change.reason, code: change.code, hash: change.hash };
}

/**
 * Whether a form forgets what was typed. It does once the change is, or may
 * be, on the network (it has a `hash`), so the same press is never offered
 * again at once; a change that never left keeps the typed words for another try.
 */
export function clearsForm(change: CertificateChange): boolean {
  return change.ok || change.hash !== null;
}

/* ------------------------------------------------------------------------ */
/* What the school typed                                                    */
/* ------------------------------------------------------------------------ */

export type TextProblem = 'empty' | 'too-long';
export type WalletProblem = 'empty' | 'not-an-address';
export type NumberProblem = 'empty' | 'not-a-number';

/** A typed text, trimmed, or what is wrong with it. `count` is how many characters it has. */
export type TextCheck =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly problem: TextProblem; readonly count: number };

/** One of the contract's texts (a name, a course, a reason): 1 to 64 characters after the spaces around it are dropped. */
export function checkText(typed: string): TextCheck {
  const text = typed.trim();
  if (text === '') return { ok: false, problem: 'empty', count: 0 };
  return isAllowedText(text) ? { ok: true, text } : { ok: false, problem: 'too-long', count: countCharacters(text) };
}

/** How many characters a typed text will have once the spaces around it are dropped. */
export function typedCount(typed: string): number {
  return countCharacters(typed.trim());
}

export type GiveCheck =
  | { readonly ok: true; readonly student: string; readonly studentName: string; readonly course: string }
  | {
      readonly ok: false;
      readonly student: WalletProblem | null;
      readonly studentName: TextCheck;
      readonly course: TextCheck;
    };

/** What the school typed for a give: the student's wallet address, the student's name and the course. */
export function checkGive(typedStudent: string, typedName: string, typedCourse: string): GiveCheck {
  const wallet = typedStudent.trim().toUpperCase();
  const student: WalletProblem | null = wallet === '' ? 'empty' : isAccountAddress(wallet) ? null : 'not-an-address';
  const studentName = checkText(typedName);
  const course = checkText(typedCourse);
  if (student === null && studentName.ok && course.ok) {
    return { ok: true, student: wallet, studentName: studentName.text, course: course.text };
  }
  return { ok: false, student, studentName, course };
}

export type CancelCheck =
  | { readonly ok: true; readonly number: number; readonly reason: string }
  | { readonly ok: false; readonly number: NumberProblem | null; readonly reason: TextCheck };

/** What the school typed for a cancel: the certificate's number and a short reason. */
export function checkCancel(typedNumber: string, typedReason: string): CancelCheck {
  const lookup = typedNumber.trim() === '' ? null : readLookup(typedNumber);
  const number: NumberProblem | null = lookup === null ? 'empty' : lookup.kind === 'number' ? null : 'not-a-number';
  const reason = checkText(typedReason);
  if (lookup !== null && lookup.kind === 'number' && reason.ok) return { ok: true, number: lookup.number, reason: reason.text };
  return { ok: false, number, reason };
}
