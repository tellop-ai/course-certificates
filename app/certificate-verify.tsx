'use client';

import { Award, CircleAlert, SearchX } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { readCertificate, readWalletCertificates } from '../lib/stellar/certificates.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';

import { ExampleCertificates } from './certificate-guide.tsx';
import { CertificateSheet, sheetOf } from './certificate-sheet.tsx';
import { Slip } from './certificate-slip.tsx';
import { numberView, readLookup, walletView } from './certificates-view.ts';
import type { SchoolView, VerifyView } from './certificates-view.ts';
import { lookupProblemWords, schoolWords, walletCountWords } from './certificates-words.ts';
import { problemWords } from './stellar-problems.ts';

/**
 * "Verify a certificate": anyone types a certificate's number or a wallet
 * address and sees the certificate, valid or cancelled. It only reads the
 * public record, one question for each press, so it needs no wallet and
 * works the same for everybody.
 *
 * Before the contract is published there is nothing to read, so the section
 * is "What a certificate looks like": two example certificates, and no form
 * that could only fail. Its heading and its words say that they are examples,
 * and tell nobody to type where there is no field yet.
 */

/** A published contract that could not be read, in words. A cleared test network gets a second line. */
export function ReadingProblem({ locale, reason }: { readonly locale: Locale; readonly reason: StellarProblem }) {
  return (
    <Slip icon={<CircleAlert />} role="alert" tone="alert">
      <p>{problemWords(reason, locale)}</p>
      {reason === 'contract-not-found' ? <p>{t('verify.cleared', locale)}</p> : null}
    </Slip>
  );
}

/** What a press of Verify found. `schoolName` is printed on each certificate. */
export function VerifyResult(props: { readonly locale: Locale; readonly view: VerifyView; readonly schoolName: string }) {
  const { locale, view, schoolName } = props;
  switch (view.kind) {
    case 'idle':
    case 'typed-problem':
    case 'reading':
      return null;
    case 'certificate':
      return <CertificateSheet locale={locale} sheet={sheetOf(view.certificate, schoolName, locale)} />;
    case 'no-certificate':
      return (
        <Slip icon={<SearchX />} tone="rest">
          <p>{t('verify.notFound', locale, { number: String(view.number) })}</p>
        </Slip>
      );
    case 'wallet':
      if (view.certificates.length === 0) {
        return (
          <Slip icon={<SearchX />} tone="rest">
            <p>{walletCountWords(0, locale)}</p>
          </Slip>
        );
      }
      return (
        <div className="flex flex-col gap-4">
          <p className="cert-count-line">{walletCountWords(view.certificates.length, locale)}</p>
          <div className="cert-sheets">
            {view.certificates.map((certificate) => (
              <CertificateSheet key={certificate.number} locale={locale} sheet={sheetOf(certificate, schoolName, locale)} />
            ))}
          </div>
        </div>
      );
    case 'problem':
      return <ReadingProblem locale={locale} reason={view.reason} />;
  }
}

/**
 * Where a certificate will show, before a press found one: an empty frame in
 * the shape of a certificate, with one line that says what comes next.
 */
function BlankSheet({ locale }: { readonly locale: Locale }) {
  return (
    <div className="cert-blank">
      <span aria-hidden="true" className="cert-seal">
        <Award />
      </span>
      <p>{t('verify.blank', locale)}</p>
    </div>
  );
}

/** Whether a press of Verify has an answer to show: until then the empty frame holds its place. */
function hasAnswer(view: VerifyView): boolean {
  return view.kind !== 'idle' && view.kind !== 'typed-problem' && view.kind !== 'reading';
}

/** The one field and its button, for a school whose record was read. */
function VerifyForm(props: { readonly locale: Locale; readonly contractId: string; readonly schoolName: string }) {
  const { locale, contractId } = props;
  const ids = useId();
  const [typed, setTyped] = useState('');
  const [view, setView] = useState<VerifyView>({ kind: 'idle' });
  const turn = useRef(0);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (view.kind === 'reading') return;
    const lookup = readLookup(typed);
    if (lookup.kind === 'problem') {
      setView({ kind: 'typed-problem', problem: lookup.problem });
      return;
    }
    turn.current += 1;
    const mine = turn.current;
    setView({ kind: 'reading' });
    const next =
      lookup.kind === 'number'
        ? numberView(lookup.number, await readCertificate(contractId, lookup.number))
        : walletView(lookup.wallet, await readWalletCertificates(contractId, lookup.wallet));
    if (mine === turn.current) setView(next);
  };

  const reading = view.kind === 'reading';
  const typedProblem = view.kind === 'typed-problem' ? lookupProblemWords(view.problem, locale) : null;

  return (
    <>
      <form className="cert-verify-form" noValidate onSubmit={submit}>
        <Field data-invalid={typedProblem !== null}>
          <FieldLabel htmlFor={`${ids}-lookup`}>{t('verify.field', locale)}</FieldLabel>
          <Input
            aria-invalid={typedProblem !== null}
            autoComplete="off"
            className="h-10 md:text-base"
            id={`${ids}-lookup`}
            onChange={(event) => setTyped(event.target.value)}
            spellCheck={false}
            value={typed}
          />
          <FieldDescription>{t('verify.fieldHint', locale)}</FieldDescription>
          {typedProblem === null ? null : <FieldError>{typedProblem}</FieldError>}
        </Field>
        <Button className="h-10 self-start px-5 text-base" disabled={reading} type="submit">
          {reading ? (
            <Spinner
              aria-hidden="true"
              aria-label={undefined}
              className="motion-reduce:animate-none"
              data-icon="inline-start"
              role={undefined}
            />
          ) : null}
          {reading ? t('verify.reading', locale) : t('verify.action', locale)}
        </Button>
      </form>
      {/* The answer's place. The live region stays in the page while it is empty, so a screen reader hears each answer. */}
      <div className="cert-verify-answer">
        <div aria-live="polite" className="cert-verify-result">
          <VerifyResult locale={locale} schoolName={props.schoolName} view={view} />
        </div>
        {hasAnswer(view) ? null : <BlankSheet locale={locale} />}
      </div>
    </>
  );
}

/**
 * The whole section. `onRetry` reads the school's record again after a
 * problem. `changes` counts the gives and cancels made at the desk on this
 * visit: after each one the field starts afresh, so no result from before it
 * stays on the page.
 */
export function VerifySection(props: {
  readonly locale: Locale;
  readonly contractId: string | null;
  readonly school: SchoolView;
  readonly onRetry: () => void;
  readonly changes: number;
}) {
  const { locale, contractId, school } = props;
  const examples = school.kind === 'not-published';
  return (
    <section aria-labelledby="verify-title" className="cert-section cert-verify">
      <header className="cert-section-head">
        <h2 id="verify-title">{examples ? t('sample.title', locale) : t('verify.title', locale)}</h2>
        <p>{examples ? t('sample.note', locale) : t('verify.intro', locale)}</p>
      </header>

      {examples ? <ExampleCertificates locale={locale} /> : null}

      {school.kind === 'reading' ? (
        <Slip
          icon={<Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" role={undefined} />}
          role="status"
          tone="rest"
        >
          <p>{t('verify.schoolReading', locale)}</p>
        </Slip>
      ) : null}

      {school.kind === 'problem' ? (
        <div className="flex flex-col items-start gap-3">
          <ReadingProblem locale={locale} reason={school.reason} />
          <Button className="h-10 px-5 text-base" onClick={props.onRetry} variant="outline">
            {t('wallet.tryAgain', locale)}
          </Button>
        </div>
      ) : null}

      {school.kind === 'ready' && contractId !== null ? (
        <>
          <div className="cert-school-line">
            <span aria-hidden="true" className="cert-tally">
              {school.school.certificatesGiven}
            </span>
            <p>{schoolWords(school.school, locale)}</p>
          </div>
          <VerifyForm contractId={contractId} key={props.changes} locale={locale} schoolName={school.school.name} />
        </>
      ) : null}
    </section>
  );
}
