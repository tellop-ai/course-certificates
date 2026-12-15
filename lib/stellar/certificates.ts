/**
 * The app's calls to its `certificates` contract (`contracts/certificates/`):
 * a school gives a certificate to a student's wallet, anyone reads it, and the
 * school can cancel it. A certificate never moves to another wallet.
 *
 * Built on the three general calls of `contract.ts`, as `docs/stellar/contracts.md`
 * says ("Calling it from the page"):
 *
 *  - Reads (nothing signed, nothing changed, no wallet needed):
 *    {@link readSchool} (the school's name, its wallet and how many
 *    certificates it gave), {@link readCertificate} (one certificate by its
 *    number) and {@link readWalletCertificates} (every certificate of one
 *    wallet, at most 10). Each is one request.
 *  - Changes (signed in the school's connected wallet only):
 *    {@link giveCertificate} and {@link cancelCertificate}. Each is prepared (a
 *    trial run on the network, where the contract's own refusal is found before
 *    anyone signs), signed in the wallet (`signWithWallet`), sent, and then
 *    read once. Each step is reported through `onStage`, so the page can say
 *    what it waits for.
 *
 * **What a change made is read after it.** A sent change answers only that it
 * went through, so the new certificate (with its number) and the cancelled one
 * are read once afterwards. A change that went through but could not be read
 * yet is still a change that went through: it answers `ok: true` with its
 * `hash` and no certificate, so the page never offers to do it again. That one
 * reading can be from a moment before the change, so a give never answers a
 * certificate that was there before it: {@link giveCertificate} is handed how
 * many certificates the school had given, and the new one's number is above that.
 *
 * Every answer is `{ ok: true, ... }` or `{ ok: false, reason, code? }`, where
 * `reason` is one of `STELLAR_PROBLEMS` and `code` is the contract's own number
 * when it said no (`call-refused`, {@link CERTIFICATE_REFUSALS}). Every answer
 * the network gives is checked for its shape before use.
 *
 * The contract's address comes from its record, through
 * `loadContractRecord('certificates')` on the server; it is never written here.
 */

import { prepareCall, readContract, sendCall } from './contract.ts';
import type { ContractArgument } from './contract.ts';
import { signWithWallet } from './freighter.ts';
import { isRecord } from './http.ts';
import { isAccountAddress, isContractAddress } from './network.ts';
import type { Endpoints, StellarProblem } from './network.ts';

/* ------------------------------------------------------------------------ */
/* The contract's limits and refusals                                       */
/* ------------------------------------------------------------------------ */

/** The most characters each text may have: the school's name, a student's name, a course's name, a cancel reason. */
export const MOST_TEXT_CHARACTERS = 64;

/** The most certificates one wallet may have from this school. A cancelled one still counts. */
export const MOST_CERTIFICATES_PER_WALLET = 10;

/** The contract's own refusals, by number. Give each its own words in the page. */
export const CERTIFICATE_REFUSALS = Object.freeze({
  /** At publish only: the school's name is empty or too long. */
  schoolNameLength: 900,
  /** The student's name is empty or longer than 64 characters. */
  studentNameLength: 901,
  /** The course's name is empty or longer than 64 characters. */
  courseNameLength: 902,
  /** This wallet already has 10 certificates from this school. */
  walletIsFull: 903,
  /** A cancel of a number that no certificate has. */
  noSuchCertificate: 904,
  /** A cancel of a certificate that is already cancelled. */
  alreadyCancelled: 905,
  /** The reason for the cancel is empty or longer than 64 characters. */
  reasonLength: 906,
} as const);

const U32_MAX = 4_294_967_295;

/** The latest moment a date can show, in seconds since 1970. `BigInt(...)`, not a literal: the kit targets ES2017. */
const LATEST_SECONDS = BigInt(8_640_000_000_000);

/**
 * How many characters `text` has, counted as the contract counts them: a
 * letter such as "ş" is one character, whatever room it takes.
 */
export function countCharacters(text: string): number {
  return Array.from(text).length;
}

/**
 * Whether `value` is a text the contract takes: 1 to 64 characters, and not
 * starting with the invisible mark U+FEFF, which readers drop from the start
 * of a text (the contract refuses it there, so that what is read is what was written).
 */
export function isAllowedText(value: unknown): value is string {
  // No text of 64 characters is longer than 128 of JavaScript's own units: a longer one is not counted at all.
  if (typeof value !== 'string' || value.length > 2 * MOST_TEXT_CHARACTERS) return false;
  if (value.startsWith('\uFEFF')) return false;
  const characters = countCharacters(value);
  return characters >= 1 && characters <= MOST_TEXT_CHARACTERS;
}

/** Whether `value` can be a certificate's number: a whole number from 1 up. */
export function isCertificateNumber(value: unknown): value is number {
  return isCount(value) && value >= 1;
}

/** Whether `value` can be a count of certificates: a whole number from 0 up. */
function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= U32_MAX;
}

/* ------------------------------------------------------------------------ */
/* Shapes                                                                   */
/* ------------------------------------------------------------------------ */

/** One certificate, as the contract keeps it. */
export type Certificate = {
  /** Its number: the school's first certificate is 1. */
  readonly number: number;
  /** The student's wallet. It never changes. */
  readonly student: string;
  /** The student's name, as the school wrote it. */
  readonly studentName: string;
  readonly course: string;
  /** When it was given, in seconds since 1970 (UTC): `new Date(givenAtSeconds * 1000)`. */
  readonly givenAtSeconds: number;
  /** Whether the school cancelled it. */
  readonly cancelled: boolean;
  /** When it was cancelled, in seconds since 1970 (UTC); `null` while it is valid. */
  readonly cancelledAtSeconds: number | null;
  /** The school's reason for the cancel; `null` while it is valid. */
  readonly cancelReason: string | null;
};

/** The school, as the contract keeps it. */
export type School = {
  /** The school's name, fixed when the contract was published. */
  readonly name: string;
  /** The school's own wallet: the only one that gives and cancels. */
  readonly owner: string;
  /** How many certificates the school gave in all. It is also the last number. */
  readonly certificatesGiven: number;
};

/** A call that did not go ahead, and why. `code` is the contract's own number when it refused. */
export type CertificateProblem = { readonly ok: false; readonly reason: StellarProblem; readonly code?: number };

export type SchoolReading = { readonly ok: true; readonly school: School } | CertificateProblem;

/** `certificate` is `null` when no certificate has the number asked for. */
export type CertificateReading = { readonly ok: true; readonly certificate: Certificate | null } | CertificateProblem;

/** The wallet's certificates, the oldest first; empty for a wallet with none. */
export type WalletCertificatesReading =
  | { readonly ok: true; readonly certificates: readonly Certificate[] }
  | CertificateProblem;

export type PreparedCertificateCall = { readonly ok: true; readonly xdr: string } | CertificateProblem;

/**
 * How a give or a cancel ended. `hash` is set when the change is, or may be, on
 * the network. `certificate` is the new or the cancelled certificate, read once
 * after the change went through; `null` when that one reading did not show it yet.
 */
export type CertificateChange =
  | { readonly ok: true; readonly hash: string; readonly certificate: Certificate | null }
  | (CertificateProblem & { readonly hash: string | null });

/** The steps of a give or a cancel, in order. */
export type CertificateStage = 'preparing' | 'approving' | 'sending' | 'reading';

const NO_STAGES = (): void => {};

const UNEXPECTED: CertificateProblem = Object.freeze({ ok: false, reason: 'unexpected-answer' });
const INVALID_VALUE: CertificateProblem = Object.freeze({ ok: false, reason: 'invalid-value' });
const INVALID_ADDRESS: CertificateProblem = Object.freeze({ ok: false, reason: 'invalid-address' });

function problemOf(answer: { readonly reason: StellarProblem; readonly code?: number }): CertificateProblem {
  return answer.code === undefined ? { ok: false, reason: answer.reason } : { ok: false, reason: answer.reason, code: answer.code };
}

/* ------------------------------------------------------------------------ */
/* Checking what the network answered                                       */
/* ------------------------------------------------------------------------ */

function isAddress(value: unknown): value is string {
  return isAccountAddress(value) || isContractAddress(value);
}

function isSeconds(value: unknown): value is bigint {
  return typeof value === 'bigint' && value >= BigInt(0) && value <= LATEST_SECONDS;
}

/** The certificate in one of the contract's answers, or `null` when the answer is not one. */
function certificateFrom(value: unknown): Certificate | null {
  if (!isRecord(value)) return null;
  const { number, student, course, cancelled } = value;
  const studentName = value.student_name;
  const givenAt = value.given_at;
  const cancelledAt = value.cancelled_at;
  const cancelReason = value.cancel_reason;
  if (!isCertificateNumber(number) || !isAddress(student)) return null;
  if (!isAllowedText(studentName) || !isAllowedText(course)) return null;
  if (!isSeconds(givenAt) || !isSeconds(cancelledAt)) return null;
  const given = { number, student, studentName, course, givenAtSeconds: Number(givenAt) };
  if (cancelled === true) {
    if (!isAllowedText(cancelReason)) return null;
    return { ...given, cancelled: true, cancelledAtSeconds: Number(cancelledAt), cancelReason };
  }
  // A valid certificate carries no cancel time and no reason.
  if (cancelled !== false || cancelledAt !== BigInt(0) || cancelReason !== '') return null;
  return { ...given, cancelled: false, cancelledAtSeconds: null, cancelReason: null };
}

/* ------------------------------------------------------------------------ */
/* Reading                                                                  */
/* ------------------------------------------------------------------------ */

const address = (value: string): ContractArgument => ({ type: 'address', value });
const text = (value: string): ContractArgument => ({ type: 'string', value });
const certificateNumber = (value: number): ContractArgument => ({ type: 'u32', value: BigInt(value) });

/** The school's name, its wallet and how many certificates it gave: one read, nothing signed. */
export async function readSchool(contractId: string, endpoints?: Endpoints): Promise<SchoolReading> {
  const reading = await readContract(contractId, 'school', [], endpoints);
  if (!reading.ok) return problemOf(reading);
  if (!isRecord(reading.value)) return UNEXPECTED;
  const { name, owner } = reading.value;
  const certificatesGiven = reading.value.certificates_given;
  if (!isAllowedText(name) || !isAddress(owner) || !isCount(certificatesGiven)) return UNEXPECTED;
  return { ok: true, school: { name, owner, certificatesGiven } };
}

/** The certificate with this number, or `null` when no certificate has it: one read, nothing signed. */
export async function readCertificate(contractId: string, number: number, endpoints?: Endpoints): Promise<CertificateReading> {
  if (!isCertificateNumber(number)) return INVALID_VALUE;
  const reading = await readContract(contractId, 'certificate', [certificateNumber(number)], endpoints);
  if (!reading.ok) return problemOf(reading);
  if (reading.value === null) return { ok: true, certificate: null };
  const certificate = certificateFrom(reading.value);
  // The contract answers the certificate that was asked for, never another.
  if (certificate === null || certificate.number !== number) return UNEXPECTED;
  return { ok: true, certificate };
}

/** Every certificate of `wallet` (`G...`), the oldest first, at most 10: one read, nothing signed. */
export async function readWalletCertificates(
  contractId: string,
  wallet: string,
  endpoints?: Endpoints,
): Promise<WalletCertificatesReading> {
  if (!isAccountAddress(wallet)) return INVALID_ADDRESS;
  const reading = await readContract(contractId, 'certificates_of', [address(wallet)], endpoints);
  if (!reading.ok) return problemOf(reading);
  if (!Array.isArray(reading.value) || reading.value.length > MOST_CERTIFICATES_PER_WALLET) return UNEXPECTED;
  const certificates: Certificate[] = [];
  let lastNumber = 0;
  for (const value of reading.value) {
    const certificate = certificateFrom(value);
    // Each one is this wallet's own, and they come the oldest first, so each number is above the one before.
    if (certificate === null || certificate.student !== wallet || certificate.number <= lastNumber) return UNEXPECTED;
    lastNumber = certificate.number;
    certificates.push(certificate);
  }
  return { ok: true, certificates };
}

/* ------------------------------------------------------------------------ */
/* Preparing a give and a cancel                                            */
/* ------------------------------------------------------------------------ */

/**
 * The school's give of a certificate to `student` (`G...`), prepared for the
 * school's wallet `owner` to sign. A wallet that is not the school's answers
 * `needs-another-signature`, before anyone signs.
 */
export async function prepareGive(
  contractId: string,
  owner: string,
  student: string,
  studentName: string,
  course: string,
  endpoints?: Endpoints,
): Promise<PreparedCertificateCall> {
  if (!isAccountAddress(student)) return INVALID_ADDRESS;
  if (!isAllowedText(studentName) || !isAllowedText(course)) return INVALID_VALUE;
  const prepared = await prepareCall(contractId, 'give', [address(student), text(studentName), text(course)], owner, endpoints);
  return prepared.ok ? { ok: true, xdr: prepared.xdr } : problemOf(prepared);
}

/** The school's cancel of certificate `number` with a short `reason`, prepared for the school's wallet `owner` to sign. */
export async function prepareCancel(
  contractId: string,
  owner: string,
  number: number,
  reason: string,
  endpoints?: Endpoints,
): Promise<PreparedCertificateCall> {
  if (!isCertificateNumber(number) || !isAllowedText(reason)) return INVALID_VALUE;
  const prepared = await prepareCall(contractId, 'cancel', [certificateNumber(number), text(reason)], owner, endpoints);
  return prepared.ok ? { ok: true, xdr: prepared.xdr } : problemOf(prepared);
}

/* ------------------------------------------------------------------------ */
/* Sending, then reading once                                               */
/* ------------------------------------------------------------------------ */

type Sent = { readonly ok: true; readonly hash: string } | (CertificateProblem & { readonly hash: string | null });

/**
 * Sends what the wallet signed and waits a bounded time. A change that may
 * still go through is `still-pending` with its `hash`; one refused on the
 * network keeps its `hash` too (it is on the explorer). One the network never
 * took has none.
 */
async function sendSigned(signedXdr: string, endpoints?: Endpoints): Promise<Sent> {
  const sent = await sendCall(signedXdr, endpoints);
  if (sent.ok) return { ok: true, hash: sent.hash };
  const hash = sent.hash ?? null;
  if (sent.status === 'pending') return { ok: false, reason: 'still-pending', hash };
  return { ...problemOf(sent), hash: sent.status === 'failed' ? hash : null };
}

/**
 * Sends a signed give, then reads the student's certificates once and answers
 * the new one: the newest valid one that carries the same student's name and
 * course, with a number above `givenBefore` (how many certificates the school
 * had given before this give, which was also the last number then).
 *
 * The one reading can be from a moment before the give. An older certificate
 * with the same name and course, valid or cancelled, is then all it shows, and
 * it is never answered as the new one: the answer is no certificate.
 */
export async function sendSignedGive(
  signedXdr: string,
  contractId: string,
  student: string,
  studentName: string,
  course: string,
  givenBefore: number,
  onStage: (stage: CertificateStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<CertificateChange> {
  if (!isCount(givenBefore)) return { ...INVALID_VALUE, hash: null };
  onStage('sending');
  const sent = await sendSigned(signedXdr, endpoints);
  if (!sent.ok) return sent;
  onStage('reading');
  const reading = await readWalletCertificates(contractId, student, endpoints);
  const made = reading.ok
    ? reading.certificates.filter(
        (certificate) =>
          certificate.number > givenBefore &&
          !certificate.cancelled &&
          certificate.studentName === studentName &&
          certificate.course === course,
      )
    : [];
  return { ok: true, hash: sent.hash, certificate: made.length > 0 ? made[made.length - 1] : null };
}

/** Sends a signed cancel, then reads the certificate once and answers it as soon as it shows as cancelled. */
export async function sendSignedCancel(
  signedXdr: string,
  contractId: string,
  number: number,
  onStage: (stage: CertificateStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<CertificateChange> {
  onStage('sending');
  const sent = await sendSigned(signedXdr, endpoints);
  if (!sent.ok) return sent;
  onStage('reading');
  const reading = await readCertificate(contractId, number, endpoints);
  const cancelled = reading.ok && reading.certificate !== null && reading.certificate.cancelled;
  return { ok: true, hash: sent.hash, certificate: cancelled ? reading.certificate : null };
}

/* ------------------------------------------------------------------------ */
/* A give and a cancel, from the press to the result                        */
/* ------------------------------------------------------------------------ */

/** Prepares a change, then asks the wallet to sign it: the two steps a give and a cancel share. */
async function prepareAndSign(
  owner: string,
  prepare: () => Promise<PreparedCertificateCall>,
  onStage: (stage: CertificateStage) => void,
): Promise<{ readonly ok: true; readonly signedXdr: string } | (CertificateProblem & { readonly hash: null })> {
  onStage('preparing');
  const prepared = await prepare();
  if (!prepared.ok) return { ...prepared, hash: null };
  onStage('approving');
  const signed = await signWithWallet(prepared.xdr, owner);
  if (!signed.ok) return { ok: false, reason: signed.reason, hash: null };
  return { ok: true, signedXdr: signed.signedXdr };
}

/**
 * The school gives `student` a certificate for `course`: prepared, signed in
 * the school's wallet `owner`, sent, and the new certificate read once.
 * `givenBefore` is how many certificates the school has given so far, as the
 * page last read it (`certificatesGiven`): the new certificate's number is above it.
 */
export async function giveCertificate(
  contractId: string,
  owner: string,
  student: string,
  studentName: string,
  course: string,
  givenBefore: number,
  onStage: (stage: CertificateStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<CertificateChange> {
  if (!isCount(givenBefore)) return { ...INVALID_VALUE, hash: null };
  const signed = await prepareAndSign(owner, () => prepareGive(contractId, owner, student, studentName, course, endpoints), onStage);
  if (!signed.ok) return signed;
  return sendSignedGive(signed.signedXdr, contractId, student, studentName, course, givenBefore, onStage, endpoints);
}

/**
 * The school cancels certificate `number` with a short `reason`: prepared,
 * signed in the school's wallet `owner`, sent, and the certificate read once.
 */
export async function cancelCertificate(
  contractId: string,
  owner: string,
  number: number,
  reason: string,
  onStage: (stage: CertificateStage) => void = NO_STAGES,
  endpoints?: Endpoints,
): Promise<CertificateChange> {
  const signed = await prepareAndSign(owner, () => prepareCancel(contractId, owner, number, reason, endpoints), onStage);
  if (!signed.ok) return signed;
  return sendSignedCancel(signed.signedXdr, contractId, number, onStage, endpoints);
}
