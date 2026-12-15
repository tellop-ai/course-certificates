/**
 * The app's calls to its certificates contract (`lib/stellar/certificates.ts`),
 * against the stand-in RPC service of `tests/fixtures/stellar/fake-network.mjs`.
 *
 * Held here: the school is one read-only read of `school`; a certificate is one
 * read of `certificate(number)`, and a wallet's certificates one read of
 * `certificates_of(wallet)`; every answer's shape is checked, each limit
 * exactly on it and one past it; a number or an address that cannot be one is
 * refused before the network is asked; a give is
 * `give(student, student_name, course)` and a cancel `cancel(number, reason)`,
 * prepared for the school's wallet to sign; the contract's refusals 901 to 906
 * come back with their number; a give or a cancel from a wallet that is not the
 * school's is `needs-another-signature` before anything is signed; and a sent
 * change is read once afterwards, and stays a change that went through when
 * that reading shows nothing yet. A give is handed how many certificates there
 * were before it, and never answers one of those as the new one.
 *
 * Nothing reaches the network, and nothing is written to the console.
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { Address, xdr } from '@stellar/stellar-sdk';

import {
  CERTIFICATE_REFUSALS,
  MOST_CERTIFICATES_PER_WALLET,
  MOST_TEXT_CHARACTERS,
  cancelCertificate,
  countCharacters,
  giveCertificate,
  isAllowedText,
  isCertificateNumber,
  prepareCancel,
  prepareGive,
  readCertificate,
  readSchool,
  readWalletCertificates,
  sendSignedCancel,
  sendSignedGive,
} from '../lib/stellar/certificates.ts';
import { READ_ONLY_SOURCE } from '../lib/stellar/fundraiser.ts';
import {
  CONTRACT_ID,
  ENDPOINTS,
  FRIEND,
  WALLET,
  captureConsole,
  diagnosticContractError,
  installFakeNetwork,
  invocationOf,
  ledgerEntriesForAccount,
  readBack,
  scAddress,
  scBool,
  scU64,
  sendAnswer,
  signAs,
  simulationError,
  simulationSuccess,
  sorobanData,
  sourceAccountSignatureEntry,
  testAccount,
  transactionAnswer,
} from './fixtures/stellar/fake-network.mjs';

const SCHOOL = WALLET.publicKey();
const STUDENT = FRIEND.publicKey();
const OTHER = testAccount(4).publicKey();

const U32_MAX = 4_294_967_295;
/** The latest moment a date can show, in seconds. */
const LATEST_SECONDS = BigInt(8_640_000_000_000);

async function withNetwork(check) {
  const network = installFakeNetwork();
  const quiet = captureConsole();
  try {
    await check(network);
  } finally {
    quiet.restore();
    network.restore();
  }
  assert.deepEqual(quiet.seen, [], 'nothing was written to the console');
  assert.deepEqual(network.unexpected, [], 'every request went to an address the stand-in answers');
}

const xdrOf = (values) => values.map((value) => value.toXDR('base64'));
const scText = (value) => xdr.ScVal.scvString(value);
const scU32 = (value) => xdr.ScVal.scvU32(value);

/** A record as the network gives one: its fields by name, in the order of their names. */
function scRecord(fields) {
  return xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((name) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(name), val: fields[name] })),
  );
}

/** One certificate's fields as the contract answers them; `overrides` replaces a field's value. */
function certificateFields(overrides = {}) {
  return {
    number: scU32(7),
    student: scAddress(STUDENT),
    student_name: scText('Ada Yılmaz'),
    course: scText('Web Design 101'),
    given_at: scU64(1_800_000_000),
    cancelled: scBool(false),
    cancelled_at: scU64(0),
    cancel_reason: scText(''),
    ...overrides,
  };
}

const scCertificate = (overrides) => scRecord(certificateFields(overrides));

/** The same certificate, cancelled. */
const CANCELLED = { cancelled: scBool(true), cancelled_at: scU64(1_800_500_000), cancel_reason: scText('Given to the wrong student') };

/** What the library answers for {@link scCertificate} with no overrides. */
const VALID_CERTIFICATE = Object.freeze({
  number: 7,
  student: STUDENT,
  studentName: 'Ada Yılmaz',
  course: 'Web Design 101',
  givenAtSeconds: 1_800_000_000,
  cancelled: false,
  cancelledAtSeconds: null,
  cancelReason: null,
});

const CANCELLED_CERTIFICATE = Object.freeze({
  ...VALID_CERTIFICATE,
  cancelled: true,
  cancelledAtSeconds: 1_800_500_000,
  cancelReason: 'Given to the wrong student',
});

function schoolFields(overrides = {}) {
  return { name: scText('Lakeside Academy'), owner: scAddress(SCHOOL), certificates_given: scU32(12), ...overrides };
}

/** Answers each read-only simulation by the call it carries, and records what was asked. */
function answerReads(network, answers) {
  const asked = [];
  network.rpc('simulateTransaction', (params) => {
    const simulated = readBack(params.transaction);
    const call = invocationOf(simulated);
    asked.push({ source: simulated.source, signatures: simulated.signatures.length, ...call });
    const answer = answers[call.name];
    assert.ok(answer !== undefined, `no answer written for ${call.name}`);
    return typeof answer === 'function' ? answer(call) : simulationSuccess(answer);
  });
  return asked;
}

const UNEXPECTED = { ok: false, reason: 'unexpected-answer' };
const INVALID_VALUE = { ok: false, reason: 'invalid-value' };
const INVALID_ADDRESS = { ok: false, reason: 'invalid-address' };

/* ------------------------------------------------------------------------ */
/* The limits and the refusals are the contract's own                       */
/* ------------------------------------------------------------------------ */

test('the library’s limits and refusal numbers are the ones the contract is written with', async () => {
  const contract = await readFile(new URL('../contracts/certificates/src/lib.rs', import.meta.url), 'utf8');
  const constant = (name) => Number(new RegExp(`const ${name}: u32 = (\\d+);`).exec(contract)?.[1]);
  assert.equal(constant('MOST_CHARACTERS'), MOST_TEXT_CHARACTERS);
  assert.equal(constant('MOST_PER_WALLET'), MOST_CERTIFICATES_PER_WALLET);
  // Every refusal the contract names, with its number, and no other.
  const refusals = Object.fromEntries(
    [...contract.matchAll(/^\s+([A-Z][A-Za-z]+) = (9\d\d),$/gm)].map(([, name, number]) => [
      `${name[0].toLowerCase()}${name.slice(1)}`,
      Number(number),
    ]),
  );
  assert.deepEqual(refusals, { ...CERTIFICATE_REFUSALS });
  assert.equal(Object.keys(refusals).length, 7);
});

test('a text is counted in characters, so a Turkish letter is one, and 1 to 64 are allowed', () => {
  assert.equal(countCharacters(''), 0);
  assert.equal(countCharacters('Ayşegül Öztürk'), 14);
  assert.equal(countCharacters('🎓'), 1);
  for (const allowed of ['A', 'n'.repeat(63), 'n'.repeat(64), 'ş'.repeat(64), '🎓'.repeat(64)]) {
    assert.equal(isAllowedText(allowed), true, `${countCharacters(allowed)} characters`);
  }
  for (const refused of ['', 'n'.repeat(65), 'ş'.repeat(65), '🎓'.repeat(65), 'n'.repeat(100_000), 64, null, undefined, ['A']]) {
    assert.equal(isAllowedText(refused), false);
  }
  // The contract refuses a text that starts with the invisible mark U+FEFF, because readers drop it there. Inside a text it counts as a character.
  assert.equal(isAllowedText('\uFEFF'), false);
  assert.equal(isAllowedText('\uFEFFAda'), false);
  assert.equal(isAllowedText('A\uFEFFda'), true);
  assert.equal(countCharacters('A\uFEFFda'), 4);
});

test('a certificate’s number is a whole number from 1 up', () => {
  for (const allowed of [1, 2, U32_MAX]) assert.equal(isCertificateNumber(allowed), true, String(allowed));
  for (const refused of [0, -1, 1.5, U32_MAX + 1, Number.NaN, Number.POSITIVE_INFINITY, '7', BigInt(7), null]) {
    assert.equal(isCertificateNumber(refused), false, String(refused));
  }
});

/* ------------------------------------------------------------------------ */
/* Reading the school                                                       */
/* ------------------------------------------------------------------------ */

test('the school is one read-only read of its name, its wallet and its count', async () => {
  await withNetwork(async (network) => {
    const asked = answerReads(network, { school: scRecord(schoolFields()) });
    assert.deepEqual(await readSchool(CONTRACT_ID, ENDPOINTS), {
      ok: true,
      school: { name: 'Lakeside Academy', owner: SCHOOL, certificatesGiven: 12 },
    });
    assert.equal(asked.length, 1);
    assert.equal(asked[0].contract, CONTRACT_ID);
    assert.equal(asked[0].name, 'school');
    assert.equal(asked[0].source, READ_ONLY_SOURCE, 'a read is never sent from a person’s wallet');
    assert.equal(asked[0].signatures, 0);
    assert.deepEqual(asked[0].args, []);
    assert.equal(network.requests.length, 1);
  });
});

test('the school’s answer is checked for its shape, each limit exactly on it and one past it', async () => {
  const accepted = [
    [{ name: scText('A') }, 'name', 'A'],
    [{ name: scText('n'.repeat(64)) }, 'name', 'n'.repeat(64)],
    [{ name: scText('Ş'.repeat(64)) }, 'name', 'Ş'.repeat(64)],
    [{ certificates_given: scU32(0) }, 'certificatesGiven', 0],
    [{ certificates_given: scU32(1) }, 'certificatesGiven', 1],
    [{ certificates_given: scU32(U32_MAX) }, 'certificatesGiven', U32_MAX],
    // An owner that is a contract is a shape the contract allows; no wallet ever equals it.
    [{ owner: scAddress(CONTRACT_ID) }, 'owner', CONTRACT_ID],
  ];
  for (const [override, field, value] of accepted) {
    await withNetwork(async (network) => {
      answerReads(network, { school: scRecord(schoolFields(override)) });
      const reading = await readSchool(CONTRACT_ID, ENDPOINTS);
      assert.equal(reading.ok, true, JSON.stringify(Object.keys(override)));
      assert.equal(reading.school[field], value);
    });
  }
  const { name: _name, ...withoutName } = schoolFields();
  const refused = [
    scRecord(schoolFields({ name: scText('') })),
    scRecord(schoolFields({ name: scText('n'.repeat(65)) })),
    scRecord(schoolFields({ name: scU32(7) })),
    scRecord(schoolFields({ owner: scText('the school') })),
    scRecord(schoolFields({ owner: xdr.ScVal.scvVoid() })),
    // A `u64` comes back as a `bigint`, not a number: not the contract this page expects.
    scRecord(schoolFields({ certificates_given: scU64(5) })),
    scRecord(schoolFields({ certificates_given: xdr.ScVal.scvI32(-1) })),
    scRecord(withoutName),
    xdr.ScVal.scvVec([scText('Lakeside Academy'), scAddress(SCHOOL), scU32(12)]),
    scText('Lakeside Academy'),
    xdr.ScVal.scvVoid(),
  ];
  for (const answer of refused) {
    await withNetwork(async (network) => {
      answerReads(network, { school: answer });
      assert.deepEqual(await readSchool(CONTRACT_ID, ENDPOINTS), UNEXPECTED);
    });
  }
});

test('a contract that no longer answers is named as such, and so is a network that cannot be reached', async () => {
  const reads = [
    () => readSchool(CONTRACT_ID, ENDPOINTS),
    () => readCertificate(CONTRACT_ID, 7, ENDPOINTS),
    () => readWalletCertificates(CONTRACT_ID, STUDENT, ENDPOINTS),
  ];
  for (const read of reads) {
    await withNetwork(async (network) => {
      // The test network was cleared: nothing is at the address any more.
      network.rpc('simulateTransaction', () => simulationError('Error(Storage, MissingValue)'));
      assert.deepEqual(await read(), { ok: false, reason: 'contract-not-found' });
    });
    await withNetwork(async (network) => {
      network.rpc('simulateTransaction', () => Promise.reject(new TypeError('fetch failed')));
      assert.deepEqual(await read(), { ok: false, reason: 'unreachable' });
    });
    await withNetwork(async (network) => {
      // A read refused with a number of its own: that number travels, never a made-up one.
      const ownerNotSet = 2100;
      network.rpc('simulateTransaction', () => simulationError(`Error(Contract, #${ownerNotSet})`));
      assert.deepEqual(await read(), { ok: false, reason: 'call-refused', code: ownerNotSet });
    });
  }
  await withNetwork(async (network) => {
    assert.deepEqual(await readSchool(SCHOOL, ENDPOINTS), { ok: false, reason: 'not-a-contract-address' });
    assert.equal(network.requests.length, 0);
  });
});

/* ------------------------------------------------------------------------ */
/* Reading one certificate                                                  */
/* ------------------------------------------------------------------------ */

test('a certificate is one read by its number: valid, cancelled, or no certificate at all', async () => {
  await withNetwork(async (network) => {
    const asked = answerReads(network, { certificate: scCertificate() });
    assert.deepEqual(await readCertificate(CONTRACT_ID, 7, ENDPOINTS), { ok: true, certificate: VALID_CERTIFICATE });
    assert.equal(asked.length, 1);
    assert.equal(asked[0].source, READ_ONLY_SOURCE);
    assert.equal(asked[0].signatures, 0);
    assert.deepEqual(xdrOf(asked[0].args), xdrOf([scU32(7)]));
  });
  await withNetwork(async (network) => {
    answerReads(network, { certificate: scCertificate(CANCELLED) });
    assert.deepEqual(await readCertificate(CONTRACT_ID, 7, ENDPOINTS), { ok: true, certificate: CANCELLED_CERTIFICATE });
  });
  await withNetwork(async (network) => {
    // The contract answers nothing for a number that no certificate has: an ordinary answer, not a problem.
    answerReads(network, { certificate: xdr.ScVal.scvVoid() });
    assert.deepEqual(await readCertificate(CONTRACT_ID, 7, ENDPOINTS), { ok: true, certificate: null });
  });
});

test('a number that cannot be a certificate’s is refused before the network is asked', async () => {
  await withNetwork(async (network) => {
    for (const number of [0, -1, 1.5, U32_MAX + 1, Number.NaN, '7', undefined]) {
      assert.deepEqual(await readCertificate(CONTRACT_ID, number, ENDPOINTS), INVALID_VALUE, String(number));
    }
    assert.equal(network.requests.length, 0);
  });
  // Exactly the first and the last number a certificate can have.
  for (const number of [1, U32_MAX]) {
    await withNetwork(async (network) => {
      const asked = answerReads(network, { certificate: scCertificate({ number: scU32(number) }) });
      const reading = await readCertificate(CONTRACT_ID, number, ENDPOINTS);
      assert.equal(reading.ok && reading.certificate.number, number);
      assert.deepEqual(xdrOf(asked[0].args), xdrOf([scU32(number)]));
    });
  }
});

test('a certificate’s answer is checked for its shape, each limit exactly on it and one past it', async () => {
  const accepted = [
    [{ student_name: scText('A') }, 'studentName', 'A'],
    [{ student_name: scText('ğ'.repeat(64)) }, 'studentName', 'ğ'.repeat(64)],
    [{ course: scText('C') }, 'course', 'C'],
    [{ course: scText('c'.repeat(64)) }, 'course', 'c'.repeat(64)],
    [{ given_at: scU64(0) }, 'givenAtSeconds', 0],
    [{ given_at: scU64(LATEST_SECONDS) }, 'givenAtSeconds', Number(LATEST_SECONDS)],
    // The contract takes any address as the student, a contract's too.
    [{ student: scAddress(CONTRACT_ID) }, 'student', CONTRACT_ID],
    [{ ...CANCELLED, cancel_reason: scText('R') }, 'cancelReason', 'R'],
    [{ ...CANCELLED, cancel_reason: scText('ö'.repeat(64)) }, 'cancelReason', 'ö'.repeat(64)],
    [{ ...CANCELLED, cancelled_at: scU64(0) }, 'cancelledAtSeconds', 0],
    [{ ...CANCELLED, cancelled_at: scU64(LATEST_SECONDS) }, 'cancelledAtSeconds', Number(LATEST_SECONDS)],
  ];
  for (const [override, field, value] of accepted) {
    await withNetwork(async (network) => {
      answerReads(network, { certificate: scCertificate(override) });
      const reading = await readCertificate(CONTRACT_ID, 7, ENDPOINTS);
      assert.equal(reading.ok, true, JSON.stringify(Object.keys(override)));
      assert.equal(reading.certificate[field], value);
    });
  }
  const { course: _course, ...withoutCourse } = certificateFields();
  const refused = [
    // Another certificate than the one asked for.
    scCertificate({ number: scU32(8) }),
    scCertificate({ number: scU32(0) }),
    scCertificate({ number: scU64(7) }),
    scCertificate({ student: scText(STUDENT.toLowerCase()) }),
    scCertificate({ student_name: scText('') }),
    scCertificate({ student_name: scText('ğ'.repeat(65)) }),
    scCertificate({ course: scText('') }),
    scCertificate({ course: scText('c'.repeat(65)) }),
    scCertificate({ course: scU32(1) }),
    // A `u32` comes back as a number, not a `bigint`: not the contract this page expects.
    scCertificate({ given_at: scU32(1_800_000_000) }),
    scCertificate({ given_at: scU64(LATEST_SECONDS + BigInt(1)) }),
    scCertificate({ cancelled: scU32(0) }),
    // A valid certificate with a cancel time or a reason, and a cancelled one without a reason.
    scCertificate({ cancelled_at: scU64(1) }),
    scCertificate({ cancel_reason: scText('Reason') }),
    scCertificate({ ...CANCELLED, cancel_reason: scText('') }),
    scCertificate({ ...CANCELLED, cancel_reason: scText('r'.repeat(65)) }),
    scCertificate({ ...CANCELLED, cancelled_at: scU64(LATEST_SECONDS + BigInt(1)) }),
    // Bytes that are not text, which the contract refuses to write: they read as 256 marks, and a lone U+FEFF as no text at all.
    scCertificate({ student_name: scText(Buffer.from([0x41, ...new Array(255).fill(0x80)])) }),
    scCertificate({ course: scText(Buffer.from(new Array(64).fill(0xff).concat(new Array(192).fill(0x80)))) }),
    scCertificate({ ...CANCELLED, cancel_reason: scText(Buffer.from([0xef, 0xbb, 0xbf])) }),
    scRecord(withoutCourse),
    xdr.ScVal.scvVec([scCertificate()]),
    scU32(7),
    scBool(true),
  ];
  for (const answer of refused) {
    await withNetwork(async (network) => {
      answerReads(network, { certificate: answer });
      assert.deepEqual(await readCertificate(CONTRACT_ID, 7, ENDPOINTS), UNEXPECTED);
    });
  }
});

/* ------------------------------------------------------------------------ */
/* Reading a wallet's certificates                                          */
/* ------------------------------------------------------------------------ */

const scList = (certificates) => xdr.ScVal.scvVec(certificates);

/** `count` certificates of the student, numbered from `first` up. */
function scCertificates(count, first = 1) {
  return Array.from({ length: count }, (_, at) => scCertificate({ number: scU32(first + at) }));
}

test('a wallet’s certificates are one read, the oldest first', async () => {
  await withNetwork(async (network) => {
    const asked = answerReads(network, {
      certificates_of: scList([scCertificate({ number: scU32(3), ...CANCELLED }), scCertificate()]),
    });
    assert.deepEqual(await readWalletCertificates(CONTRACT_ID, STUDENT, ENDPOINTS), {
      ok: true,
      certificates: [{ ...CANCELLED_CERTIFICATE, number: 3 }, VALID_CERTIFICATE],
    });
    assert.equal(asked.length, 1);
    assert.equal(asked[0].source, READ_ONLY_SOURCE);
    assert.equal(asked[0].signatures, 0);
    assert.deepEqual(xdrOf(asked[0].args), xdrOf([scAddress(STUDENT)]));
    assert.equal(network.requests.length, 1);
  });
  await withNetwork(async (network) => {
    // A wallet with no certificate from this school: an empty list, an ordinary answer.
    answerReads(network, { certificates_of: scList([]) });
    assert.deepEqual(await readWalletCertificates(CONTRACT_ID, OTHER, ENDPOINTS), { ok: true, certificates: [] });
  });
});

test('a wallet’s list holds at most 10 certificates, each that wallet’s own, each number above the one before', async () => {
  for (const count of [1, 9, 10]) {
    await withNetwork(async (network) => {
      answerReads(network, { certificates_of: scList(scCertificates(count)) });
      const reading = await readWalletCertificates(CONTRACT_ID, STUDENT, ENDPOINTS);
      assert.equal(reading.ok, true, `${count} certificates`);
      assert.deepEqual(reading.certificates.map((certificate) => certificate.number), Array.from({ length: count }, (_, at) => at + 1));
    });
  }
  const refused = [
    scList(scCertificates(11)),
    // One of them is another wallet's.
    scList([scCertificate({ number: scU32(1) }), scCertificate({ number: scU32(2), student: scAddress(OTHER) })]),
    // The same number twice, and a newer one before an older one.
    scList([scCertificate(), scCertificate()]),
    scList([scCertificate({ number: scU32(8) }), scCertificate()]),
    scList([scCertificate(), scU32(8)]),
    scList([scCertificate({ course: scText('') })]),
    scCertificate(),
    xdr.ScVal.scvVoid(),
  ];
  for (const answer of refused) {
    await withNetwork(async (network) => {
      answerReads(network, { certificates_of: answer });
      assert.deepEqual(await readWalletCertificates(CONTRACT_ID, STUDENT, ENDPOINTS), UNEXPECTED);
    });
  }
});

test('an address that is not a wallet’s is refused before the network is asked', async () => {
  await withNetwork(async (network) => {
    for (const wallet of [CONTRACT_ID, STUDENT.toLowerCase(), '', `${STUDENT.slice(0, -1)}A`, 7, undefined]) {
      assert.deepEqual(await readWalletCertificates(CONTRACT_ID, wallet, ENDPOINTS), INVALID_ADDRESS, String(wallet));
    }
    assert.equal(network.requests.length, 0);
  });
});

/* ------------------------------------------------------------------------ */
/* Preparing a give and a cancel                                            */
/* ------------------------------------------------------------------------ */

/** Answers the wallet's lookup and a successful simulation, recording what was simulated. */
function answerPrepare(network, { wallet = WALLET, signatureEntries, simulate } = {}) {
  const simulated = [];
  network.rpc('getLedgerEntries', () => ledgerEntriesForAccount(wallet));
  network.rpc('simulateTransaction', (params) => {
    const transaction = readBack(params.transaction);
    simulated.push(transaction);
    if (simulate !== undefined) return simulate();
    const { name, args } = invocationOf(transaction);
    const entries = signatureEntries === undefined ? [sourceAccountSignatureEntry(CONTRACT_ID, name, args)] : signatureEntries(name, args);
    return simulationSuccess(xdr.ScVal.scvVoid(), { authEntries: entries });
  });
  return simulated;
}

const sentNothing = (network) => !network.requests.some((request) => request.json.method === 'sendTransaction');

test('a give is give(student, student_name, course), prepared for the school’s wallet to sign', async () => {
  await withNetwork(async (network) => {
    const simulated = answerPrepare(network);
    const prepared = await prepareGive(CONTRACT_ID, SCHOOL, STUDENT, 'Ada Yılmaz', 'Web Design 101', ENDPOINTS);
    assert.equal(prepared.ok, true, JSON.stringify(prepared));
    assert.equal(simulated[0].source, SCHOOL);
    const change = readBack(prepared.xdr);
    assert.equal(change.source, SCHOOL, 'the school signs and pays the small fee');
    assert.equal(change.signatures.length, 0, 'nothing is signed here');
    const call = invocationOf(change);
    assert.equal(call.contract, CONTRACT_ID);
    assert.equal(call.name, 'give');
    assert.deepEqual(xdrOf(call.args), xdrOf([scAddress(STUDENT), scText('Ada Yılmaz'), scText('Web Design 101')]));
  });
});

test('a cancel is cancel(number, reason), prepared for the school’s wallet to sign', async () => {
  await withNetwork(async (network) => {
    answerPrepare(network);
    const prepared = await prepareCancel(CONTRACT_ID, SCHOOL, 7, 'Given to the wrong student', ENDPOINTS);
    assert.equal(prepared.ok, true, JSON.stringify(prepared));
    const change = readBack(prepared.xdr);
    assert.equal(change.source, SCHOOL);
    assert.equal(change.signatures.length, 0);
    const call = invocationOf(change);
    assert.equal(call.name, 'cancel');
    assert.deepEqual(xdrOf(call.args), xdrOf([scU32(7), scText('Given to the wrong student')]));
  });
});

test('a give or a cancel with a text or a number the contract would refuse is refused before the network is asked', async () => {
  await withNetwork(async (network) => {
    for (const name of ['', 'n'.repeat(65), 'ş'.repeat(65)]) {
      assert.deepEqual(await prepareGive(CONTRACT_ID, SCHOOL, STUDENT, name, 'Course', ENDPOINTS), INVALID_VALUE);
      assert.deepEqual(await prepareGive(CONTRACT_ID, SCHOOL, STUDENT, 'Ada', name, ENDPOINTS), INVALID_VALUE);
      assert.deepEqual(await prepareCancel(CONTRACT_ID, SCHOOL, 7, name, ENDPOINTS), INVALID_VALUE);
    }
    for (const number of [0, -1, 1.5, U32_MAX + 1]) {
      assert.deepEqual(await prepareCancel(CONTRACT_ID, SCHOOL, number, 'Reason', ENDPOINTS), INVALID_VALUE, String(number));
    }
    // The student is a wallet: a contract's address, or a mistyped one, is not.
    for (const student of [CONTRACT_ID, '', `${STUDENT.slice(0, -1)}A`]) {
      assert.deepEqual(await prepareGive(CONTRACT_ID, SCHOOL, student, 'Ada', 'Course', ENDPOINTS), INVALID_ADDRESS);
    }
    assert.equal(network.requests.length, 0);
  });
  // Exactly on each limit, the call is prepared.
  for (const prepare of [
    () => prepareGive(CONTRACT_ID, SCHOOL, STUDENT, 'A', 'C', ENDPOINTS),
    () => prepareGive(CONTRACT_ID, SCHOOL, STUDENT, 'ş'.repeat(64), 'ç'.repeat(64), ENDPOINTS),
    () => prepareCancel(CONTRACT_ID, SCHOOL, 1, 'R', ENDPOINTS),
    () => prepareCancel(CONTRACT_ID, SCHOOL, U32_MAX, 'ö'.repeat(64), ENDPOINTS),
  ]) {
    await withNetwork(async (network) => {
      answerPrepare(network);
      assert.equal((await prepare()).ok, true);
    });
  }
});

test('the contract’s refusals 901 to 906 come back with their number, before anything is signed', async () => {
  for (const code of [901, 902, 903, 904, 905, 906]) {
    for (const [label, prepare] of [
      ['give', () => prepareGive(CONTRACT_ID, SCHOOL, STUDENT, 'Ada', 'Course', ENDPOINTS)],
      ['cancel', () => prepareCancel(CONTRACT_ID, SCHOOL, 7, 'Reason', ENDPOINTS)],
    ]) {
      await withNetwork(async (network) => {
        answerPrepare(network, { simulate: () => simulationError(`Error(Contract, #${code})`) });
        assert.deepEqual(await prepare(), { ok: false, reason: 'call-refused', code }, `${label} ${code}`);
        assert.ok(sentNothing(network), 'nothing was sent');
      });
    }
  }
});

test('a give or a cancel on a record that needs restoring is contract-archived, before anything is signed', async () => {
  const restore = { restorePreamble: { minResourceFee: '1000', transactionData: sorobanData('1000').toXDR('base64') } };
  for (const prepare of [
    () => prepareGive(CONTRACT_ID, SCHOOL, STUDENT, 'Ada', 'Course', ENDPOINTS),
    () => prepareCancel(CONTRACT_ID, SCHOOL, 7, 'Reason', ENDPOINTS),
  ]) {
    await withNetwork(async (network) => {
      answerPrepare(network, { simulate: () => ({ ...simulationSuccess(xdr.ScVal.scvVoid()), ...restore }) });
      assert.deepEqual(await prepare(), { ok: false, reason: 'contract-archived' });
    });
  }
});

/** An entry asking `address` itself to sign `name`, as the network gives one when another wallet must sign. */
function addressSignatureEntry(address, name, args) {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: new xdr.Int64(7),
        signatureExpirationLedger: 0,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: sourceAccountSignatureEntry(CONTRACT_ID, name, args).rootInvocation(),
  });
}

test('a give or a cancel from a wallet that is not the school’s is needs-another-signature, and the wallet is never asked', async () => {
  // The contract asks the school's wallet to sign every give and cancel: from any other wallet, that is another signature.
  const schoolMustSign = (name, args) => [addressSignatureEntry(SCHOOL, name, args)];
  const refused = { ok: false, reason: 'needs-another-signature' };
  await withNetwork(async (network) => {
    answerPrepare(network, { wallet: FRIEND, signatureEntries: schoolMustSign });
    assert.deepEqual(await prepareGive(CONTRACT_ID, STUDENT, STUDENT, 'Ada', 'Course', ENDPOINTS), refused);
    assert.deepEqual(await prepareCancel(CONTRACT_ID, STUDENT, 7, 'Reason', ENDPOINTS), refused);
  });
  for (const change of [
    (onStage) => giveCertificate(CONTRACT_ID, STUDENT, STUDENT, 'Ada', 'Course', 6, onStage, ENDPOINTS),
    (onStage) => cancelCertificate(CONTRACT_ID, STUDENT, 7, 'Reason', onStage, ENDPOINTS),
  ]) {
    await withNetwork(async (network) => {
      answerPrepare(network, { wallet: FRIEND, signatureEntries: schoolMustSign });
      const stages = [];
      assert.deepEqual(await change((stage) => stages.push(stage)), { ...refused, hash: null });
      assert.deepEqual(stages, ['preparing'], 'the wallet was never asked to approve');
      assert.deepEqual(network.requests.map((request) => request.json.method), ['getLedgerEntries', 'simulateTransaction']);
    });
  }
});

test('a prepared give or cancel waits for the wallet, and without one nothing is sent', async () => {
  // These checks run in Node, where no Varial can be: the wallet step answers that, and nothing goes out.
  for (const [label, change] of [
    ['give', (onStage) => giveCertificate(CONTRACT_ID, SCHOOL, STUDENT, 'Ada', 'Course', 6, onStage, ENDPOINTS)],
    ['cancel', (onStage) => cancelCertificate(CONTRACT_ID, SCHOOL, 7, 'Reason', onStage, ENDPOINTS)],
  ]) {
    await withNetwork(async (network) => {
      answerPrepare(network);
      const stages = [];
      assert.deepEqual(await change((stage) => stages.push(stage)), { ok: false, reason: 'wallet-missing', hash: null }, label);
      assert.deepEqual(stages, ['preparing', 'approving'], label);
      assert.ok(sentNothing(network), `${label}: nothing was sent`);
    });
  }
  await withNetwork(async (network) => {
    // A change the contract would refuse stops at the first step, with the contract's number.
    answerPrepare(network, { simulate: () => simulationError('Error(Contract, #903)') });
    const stages = [];
    const change = await giveCertificate(CONTRACT_ID, SCHOOL, STUDENT, 'Ada', 'Course', 6, (stage) => stages.push(stage), ENDPOINTS);
    assert.deepEqual(change, { ok: false, reason: 'call-refused', code: 903, hash: null });
    assert.deepEqual(stages, ['preparing']);
  });
});

/* ------------------------------------------------------------------------ */
/* Sending, then reading once                                               */
/* ------------------------------------------------------------------------ */

/** A change prepared against the stand-in and signed by the school's wallet, for the test network. */
async function signedBySchool(prepare) {
  const setup = installFakeNetwork();
  try {
    answerPrepare(setup);
    const prepared = await prepare();
    assert.equal(prepared.ok, true);
    return { signedXdr: signAs(WALLET, prepared.xdr), hash: readBack(prepared.xdr).hash().toString('hex') };
  } finally {
    setup.restore();
  }
}

const signedGive = () => signedBySchool(() => prepareGive(CONTRACT_ID, SCHOOL, STUDENT, 'Ada Yılmaz', 'Web Design 101', ENDPOINTS));
const signedCancel = () => signedBySchool(() => prepareCancel(CONTRACT_ID, SCHOOL, 7, 'Given to the wrong student', ENDPOINTS));

/** The network takes the signed change and confirms it at the second look. */
function confirmSent(network, signedXdr, hash) {
  network.rpc('sendTransaction', (params) => {
    assert.equal(params.transaction, signedXdr);
    return sendAnswer('PENDING', hash);
  });
  const answers = ['NOT_FOUND', 'SUCCESS'];
  network.rpc('getTransaction', () => transactionAnswer(answers.shift(), hash));
}

const methodsOf = (network) => network.requests.map((request) => request.json.method);

test('a sent give is confirmed, then the student’s certificates are read once and the new one is answered', async () => {
  const { signedXdr, hash } = await signedGive();
  // The school had given 6 certificates before this give, so the new one's number is above 6.
  const send = (onStage, givenBefore = 6) =>
    sendSignedGive(signedXdr, CONTRACT_ID, STUDENT, 'Ada Yılmaz', 'Web Design 101', givenBefore, onStage, ENDPOINTS);
  await withNetwork(async (network) => {
    confirmSent(network, signedXdr, hash);
    // The student has an older certificate for the same course, another course, and the new one: the newest match is it.
    const asked = answerReads(network, {
      certificates_of: scList([
        scCertificate({ number: scU32(2) }),
        scCertificate({ number: scU32(5), course: scText('Data Basics') }),
        scCertificate({ number: scU32(7) }),
      ]),
    });
    const stages = [];
    assert.deepEqual(await send((stage) => stages.push(stage)), { ok: true, hash, certificate: VALID_CERTIFICATE });
    assert.deepEqual(stages, ['sending', 'reading']);
    assert.deepEqual(asked.map((call) => call.name), ['certificates_of'], 'one reading, never a second');
    assert.deepEqual(xdrOf(asked[0].args), xdrOf([scAddress(STUDENT)]));
    assert.deepEqual(methodsOf(network), ['sendTransaction', 'getTransaction', 'getTransaction', 'simulateTransaction']);
  });
  const notShownYet = [
    // The reading is from a moment before the give: the new certificate is not in it yet.
    simulationSuccess(scList([scCertificate({ number: scU32(5), course: scText('Data Basics') })])),
    simulationSuccess(scList([])),
    // The same student already had this course, cancelled or still valid (a give again after a cancel by mistake).
    // An older certificate is never answered as the new one: the school would read a cancelled one as a failed give.
    simulationSuccess(scList([scCertificate({ number: scU32(3), ...CANCELLED })])),
    simulationSuccess(scList([scCertificate({ number: scU32(3) })])),
    // Exactly the last number there was before the give.
    simulationSuccess(scList([scCertificate({ number: scU32(3) }), scCertificate({ number: scU32(6) })])),
    // A certificate above that number, but cancelled already: not what a give makes.
    simulationSuccess(scList([scCertificate({ number: scU32(7), ...CANCELLED })])),
    // The reading failed, or is not this contract's answer.
    simulationError('Error(Storage, MissingValue)'),
    simulationSuccess(scU32(7)),
  ];
  for (const answer of notShownYet) {
    await withNetwork(async (network) => {
      confirmSent(network, signedXdr, hash);
      answerReads(network, { certificates_of: () => answer });
      // It went through all the same: the page never offers to give it again.
      assert.deepEqual(await send(undefined), { ok: true, hash, certificate: null });
    });
  }
  await withNetwork(async (network) => {
    confirmSent(network, signedXdr, hash);
    network.rpc('simulateTransaction', () => Promise.reject(new TypeError('fetch failed')));
    assert.deepEqual(await send(undefined), { ok: true, hash, certificate: null });
  });
  // The count before the give, exactly on the new number and one on each side: 7 is new after 6, and not after 7 or 8.
  for (const [givenBefore, certificate] of [
    [0, VALID_CERTIFICATE],
    [6, VALID_CERTIFICATE],
    [7, null],
    [8, null],
  ]) {
    await withNetwork(async (network) => {
      confirmSent(network, signedXdr, hash);
      answerReads(network, { certificates_of: scList([scCertificate({ number: scU32(7) })]) });
      assert.deepEqual(await send(undefined, givenBefore), { ok: true, hash, certificate }, `after ${givenBefore}`);
    });
  }
});

test('a give needs the count of certificates before it, and without one nothing is asked or sent', async () => {
  const { signedXdr } = await signedGive();
  await withNetwork(async (network) => {
    for (const givenBefore of [-1, 1.5, U32_MAX + 1, Number.NaN, '6', BigInt(6), null, undefined]) {
      const refused = { ...INVALID_VALUE, hash: null };
      assert.deepEqual(await giveCertificate(CONTRACT_ID, SCHOOL, STUDENT, 'Ada', 'Course', givenBefore, undefined, ENDPOINTS), refused, String(givenBefore));
      assert.deepEqual(
        await sendSignedGive(signedXdr, CONTRACT_ID, STUDENT, 'Ada Yılmaz', 'Web Design 101', givenBefore, undefined, ENDPOINTS),
        refused,
        String(givenBefore),
      );
    }
    assert.equal(network.requests.length, 0);
  });
});

test('a sent cancel is confirmed, then the certificate is read once and answered when it shows as cancelled', async () => {
  const { signedXdr, hash } = await signedCancel();
  const send = (onStage) => sendSignedCancel(signedXdr, CONTRACT_ID, 7, onStage, ENDPOINTS);
  await withNetwork(async (network) => {
    confirmSent(network, signedXdr, hash);
    const asked = answerReads(network, { certificate: scCertificate(CANCELLED) });
    const stages = [];
    assert.deepEqual(await send((stage) => stages.push(stage)), { ok: true, hash, certificate: CANCELLED_CERTIFICATE });
    assert.deepEqual(stages, ['sending', 'reading']);
    assert.deepEqual(asked.map((call) => call.name), ['certificate'], 'one reading, never a second');
    assert.deepEqual(xdrOf(asked[0].args), xdrOf([scU32(7)]));
  });
  const notShownYet = [
    // The reading is from a moment before the cancel: the certificate still shows as valid.
    simulationSuccess(scCertificate()),
    simulationSuccess(xdr.ScVal.scvVoid()),
    simulationError('Error(Storage, MissingValue)'),
  ];
  for (const answer of notShownYet) {
    await withNetwork(async (network) => {
      confirmSent(network, signedXdr, hash);
      answerReads(network, { certificate: () => answer });
      assert.deepEqual(await send(undefined), { ok: true, hash, certificate: null });
    });
  }
});

test('a change that did not go through keeps its reference only where it is or may be on the network, and nothing is read', async () => {
  const give = await signedGive();
  const cancel = await signedCancel();
  for (const [label, { signedXdr, hash }, send] of [
    ['give', give, (xdrText, onStage) => sendSignedGive(xdrText, CONTRACT_ID, STUDENT, 'Ada Yılmaz', 'Web Design 101', 6, onStage, ENDPOINTS)],
    ['cancel', cancel, (xdrText, onStage) => sendSignedCancel(xdrText, CONTRACT_ID, 7, onStage, ENDPOINTS)],
  ]) {
    await withNetwork(async (network) => {
      // Refused on the network with the contract's number: it is on the explorer too.
      network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
      network.rpc('getTransaction', () =>
        transactionAnswer('FAILED', hash, { diagnosticEventsXdr: [diagnosticContractError(905).toXDR('base64')] }),
      );
      const stages = [];
      assert.deepEqual(await send(signedXdr, (stage) => stages.push(stage)), { ok: false, reason: 'call-refused', code: 905, hash }, label);
      assert.deepEqual(stages, ['sending'], 'nothing is read after a change that did not go through');
    });
    await withNetwork(async (network) => {
      // Never confirmed within the wait: it may still go through, so it keeps its reference.
      network.rpc('sendTransaction', () => sendAnswer('PENDING', hash));
      network.rpc('getTransaction', () => transactionAnswer('NOT_FOUND', hash));
      assert.deepEqual(await send(signedXdr), { ok: false, reason: 'still-pending', hash }, label);
      assert.ok(!methodsOf(network).includes('simulateTransaction'));
    });
    await withNetwork(async (network) => {
      // The network did not take it: nothing to see on the explorer.
      network.rpc('sendTransaction', () => sendAnswer('TRY_AGAIN_LATER', hash));
      assert.deepEqual(await send(signedXdr), { ok: false, reason: 'busy', hash: null }, label);
    });
    await withNetwork(async (network) => {
      assert.deepEqual(await send(''), { ok: false, reason: 'not-a-transaction', hash: null }, label);
      assert.equal(network.requests.length, 0);
    });
  }
});
