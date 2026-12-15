'use client';

import { CircleAlert, CircleCheck, DoorClosed, FileX2, Hourglass, Megaphone } from 'lucide-react';
import { useId, useState } from 'react';
import type { FormEvent } from 'react';

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { cancelCertificate, giveCertificate } from '../lib/stellar/certificates.ts';

import { CertificateSheet, sheetOf } from './certificate-sheet.tsx';
import { Slip } from './certificate-slip.tsx';
import { buttonStage, checkCancel, checkGive, clearsForm, deskOutcome, givenAfter, offersCancel } from './certificates-view.ts';
import type { CancelCheck, DeskOutcome, GiveCheck, SchoolView } from './certificates-view.ts';
import { changeProblemWords, countWords, numberProblemWords, textProblemWords, walletProblemWords } from './certificates-words.ts';
import { problemWords } from './stellar-problems.ts';
import { ExplorerLink, WaitButton, WalletCard, useWait } from './wallet-card.tsx';
import type { Desk } from './wallet-card.tsx';

/**
 * The school's desk: where the school's own wallet gives a certificate and
 * cancels one. Everybody sees the desk and the note that what is written
 * here is public; only the school's wallet is offered the two forms
 * (`wallet-card.tsx` decides that).
 *
 * A give and a cancel each go the same way: what was typed is checked here
 * first (`certificates-view.ts`), then the library prepares the change, the
 * wallet asks the school to approve it, it is sent, and the certificate is
 * read once (`lib/stellar/certificates.ts`). The button says which step it
 * waits for, and every button at the desk rests meanwhile.
 *
 * A give cannot be taken back, so the desk is careful with one that went
 * through: the form is cleared, the result stays under it, and where the
 * result could not be read yet the words say how to look it up before
 * anything is tried again.
 */

/** What is written at the desk is public and cannot be erased: said above the forms, always. */
export function PublicNote({ locale }: { readonly locale: Locale }) {
  return (
    <aside className="cert-public-note">
      <Megaphone aria-hidden="true" />
      <div>
        <p className="cert-public-title">{t('desk.publicTitle', locale)}</p>
        <p>{t('desk.publicBody', locale)}</p>
      </div>
    </aside>
  );
}

/**
 * The wallet card's place while the desk is closed: the card's title, why it
 * is closed (`why`), and what will open here. It has nothing to press.
 */
function ClosedDesk({ locale, why }: { readonly locale: Locale; readonly why: string }) {
  return (
    <div className="cert-closed-desk">
      <DoorClosed aria-hidden="true" />
      <div className="cert-closed-words">
        <h3>{t('desk.walletTitle', locale)}</h3>
        <p>{why}</p>
        <p className="cert-closed-next">{t('desk.walletIntro', locale)}</p>
      </div>
    </div>
  );
}

/** How a give or a cancel ended: the certificate itself, a status, or the reason it did not go ahead. */
export function OutcomeView(props: { readonly locale: Locale; readonly outcome: DeskOutcome | null; readonly schoolName: string }) {
  const { locale, outcome } = props;
  if (outcome === null) return null;
  if (outcome.kind === 'failed') {
    return (
      <Slip icon={<CircleAlert />} tone="alert">
        <p role="alert">{changeProblemWords(outcome, locale)}</p>
        <ExplorerLink hash={outcome.hash} locale={locale} />
      </Slip>
    );
  }
  if (outcome.kind === 'may-still-go-through') {
    return (
      <Slip icon={<Hourglass />} role="status" tone="care">
        <p>{problemWords('still-pending', locale)}</p>
        <p>
          {outcome.what === 'give'
            ? t('desk.pendingGive', locale, { wallet: outcome.lookup })
            : t('desk.pendingCancel', locale, { number: outcome.lookup })}
        </p>
        <ExplorerLink hash={outcome.hash} locale={locale} />
      </Slip>
    );
  }
  const { certificate } = outcome;
  if (certificate === null) {
    return (
      <Slip icon={<Hourglass />} role="status" tone="care">
        <p>
          {outcome.what === 'give'
            ? t('desk.givenUnread', locale, { wallet: outcome.lookup })
            : t('desk.cancelledUnread', locale, { number: outcome.lookup })}
        </p>
        <ExplorerLink hash={outcome.hash} locale={locale} />
      </Slip>
    );
  }
  const number = String(certificate.number);
  return (
    <div className="cert-done">
      <Slip icon={<CircleCheck />} tone="done">
        <p role="status">{outcome.what === 'give' ? t('desk.given', locale, { number }) : t('desk.cancelled', locale, { number })}</p>
        <ExplorerLink hash={outcome.hash} locale={locale} />
      </Slip>
      <CertificateSheet locale={locale} sheet={sheetOf(certificate, props.schoolName, locale)} />
    </div>
  );
}

type FormProps = {
  readonly locale: Locale;
  readonly contractId: string;
  readonly schoolName: string;
  readonly desk: Desk;
};

/**
 * The school gives a certificate: the student's wallet address, the student's
 * name and the course. `given` is how many certificates the school has given
 * so far, as far as the desk knows: the new one's number is above it.
 * `onGiven` is told how many there are after a give went through, and
 * `onUnsure` that a give was sent and may still go through.
 */
export function GiveForm(
  props: FormProps & { readonly given: number; readonly onGiven: (given: number) => void; readonly onUnsure: () => void },
) {
  const { locale, contractId, desk, given } = props;
  const ids = useId();
  const [student, setStudent] = useState('');
  const [studentName, setStudentName] = useState('');
  const [course, setCourse] = useState('');
  const [refused, setRefused] = useState<Extract<GiveCheck, { ok: false }> | null>(null);
  const [outcome, setOutcome] = useState<DeskOutcome | null>(null);
  const { wait, run } = useWait();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (desk.busy) return;
    const check = checkGive(student, studentName, course);
    setOutcome(null);
    setRefused(check.ok ? null : check);
    if (!check.ok) return;
    const change = await run(
      (onStage) =>
        giveCertificate(contractId, desk.address, check.student, check.studentName, check.course, given, (stage) =>
          onStage(buttonStage(stage)),
        ),
      desk.onBusy,
    );
    const ended = deskOutcome('give', change, check.student);
    setOutcome(ended);
    if (ended.kind === 'may-still-go-through') props.onUnsure();
    if (clearsForm(change)) {
      setStudent('');
      setStudentName('');
      setCourse('');
    }
    if (change.ok) {
      desk.onChanged();
      props.onGiven(givenAfter(given, change.certificate));
    }
  };

  const studentProblem = refused === null || refused.student === null ? null : walletProblemWords(refused.student, locale);
  const nameProblem =
    refused === null || refused.studentName.ok
      ? null
      : textProblemWords('student-name', refused.studentName.problem, refused.studentName.count, locale);
  const courseProblem =
    refused === null || refused.course.ok ? null : textProblemWords('course', refused.course.problem, refused.course.count, locale);

  return (
    <form className="cert-form" data-kind="give" noValidate onSubmit={submit}>
      <h4 className="cert-form-title">{t('desk.giveTitle', locale)}</h4>
      <Field data-invalid={studentProblem !== null}>
        <FieldLabel htmlFor={`${ids}-student`}>{t('desk.student', locale)}</FieldLabel>
        <Input
          aria-invalid={studentProblem !== null}
          autoCapitalize="characters"
          autoComplete="off"
          className="h-10 md:text-base"
          disabled={wait !== null}
          id={`${ids}-student`}
          onChange={(event) => setStudent(event.target.value)}
          spellCheck={false}
          value={student}
        />
        <FieldDescription>{t('desk.studentHint', locale)}</FieldDescription>
        {studentProblem === null ? null : <FieldError>{studentProblem}</FieldError>}
      </Field>
      <Field data-invalid={nameProblem !== null}>
        <FieldLabel htmlFor={`${ids}-name`}>{t('desk.studentName', locale)}</FieldLabel>
        <Input
          aria-invalid={nameProblem !== null}
          autoComplete="off"
          className="h-10 md:text-base"
          disabled={wait !== null}
          id={`${ids}-name`}
          onChange={(event) => setStudentName(event.target.value)}
          value={studentName}
        />
        <FieldDescription>
          {t('desk.studentNameHint', locale)} {countWords(studentName, locale)}
        </FieldDescription>
        {nameProblem === null ? null : <FieldError>{nameProblem}</FieldError>}
      </Field>
      <Field data-invalid={courseProblem !== null}>
        <FieldLabel htmlFor={`${ids}-course`}>{t('desk.course', locale)}</FieldLabel>
        <Input
          aria-invalid={courseProblem !== null}
          autoComplete="off"
          className="h-10 md:text-base"
          disabled={wait !== null}
          id={`${ids}-course`}
          onChange={(event) => setCourse(event.target.value)}
          value={course}
        />
        <FieldDescription>{countWords(course, locale)}</FieldDescription>
        {courseProblem === null ? null : <FieldError>{courseProblem}</FieldError>}
      </Field>
      <WaitButton busy={desk.busy} locale={locale} type="submit" wait={wait}>
        {t('desk.giveAction', locale)}
      </WaitButton>
      <OutcomeView locale={locale} outcome={outcome} schoolName={props.schoolName} />
    </form>
  );
}

/** The school cancels a certificate by its number, with a short reason that everyone can read. */
export function CancelForm(props: FormProps & { readonly onCancelled: () => void }) {
  const { locale, contractId, desk } = props;
  const ids = useId();
  const [number, setNumber] = useState('');
  const [reason, setReason] = useState('');
  const [refused, setRefused] = useState<Extract<CancelCheck, { ok: false }> | null>(null);
  const [outcome, setOutcome] = useState<DeskOutcome | null>(null);
  const { wait, run } = useWait();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (desk.busy) return;
    const check = checkCancel(number, reason);
    setOutcome(null);
    setRefused(check.ok ? null : check);
    if (!check.ok) return;
    const change = await run(
      (onStage) => cancelCertificate(contractId, desk.address, check.number, check.reason, (stage) => onStage(buttonStage(stage))),
      desk.onBusy,
    );
    setOutcome(deskOutcome('cancel', change, String(check.number)));
    if (clearsForm(change)) {
      setNumber('');
      setReason('');
    }
    if (change.ok) {
      desk.onChanged();
      props.onCancelled();
    }
  };

  const numberProblem = refused === null || refused.number === null ? null : numberProblemWords(refused.number, locale);
  const reasonProblem =
    refused === null || refused.reason.ok ? null : textProblemWords('reason', refused.reason.problem, refused.reason.count, locale);

  return (
    <form className="cert-form" data-kind="cancel" noValidate onSubmit={submit}>
      <h4 className="cert-form-title">{t('desk.cancelTitle', locale)}</h4>
      <p className="cert-form-intro">{t('desk.cancelIntro', locale)}</p>
      <Field data-invalid={numberProblem !== null}>
        <FieldLabel htmlFor={`${ids}-number`}>{t('desk.cancelNumber', locale)}</FieldLabel>
        <Input
          aria-invalid={numberProblem !== null}
          autoComplete="off"
          className="h-10 md:text-base"
          disabled={wait !== null}
          id={`${ids}-number`}
          inputMode="numeric"
          onChange={(event) => setNumber(event.target.value)}
          value={number}
        />
        {numberProblem === null ? null : <FieldError>{numberProblem}</FieldError>}
      </Field>
      <Field data-invalid={reasonProblem !== null}>
        <FieldLabel htmlFor={`${ids}-reason`}>{t('desk.cancelReason', locale)}</FieldLabel>
        <Input
          aria-invalid={reasonProblem !== null}
          autoComplete="off"
          className="h-10 md:text-base"
          disabled={wait !== null}
          id={`${ids}-reason`}
          onChange={(event) => setReason(event.target.value)}
          value={reason}
        />
        <FieldDescription>
          {t('desk.cancelReasonHint', locale)} {countWords(reason, locale)}
        </FieldDescription>
        {reasonProblem === null ? null : <FieldError>{reasonProblem}</FieldError>}
      </Field>
      <WaitButton busy={desk.busy} locale={locale} type="submit" variant="destructive" wait={wait}>
        {t('desk.cancelAction', locale)}
      </WaitButton>
      <OutcomeView locale={locale} outcome={outcome} schoolName={props.schoolName} />
    </form>
  );
}

/**
 * The two forms, for the school's own wallet. Before the school's first
 * certificate there is nothing to cancel, so the cancel form rests and says so.
 */
export function DeskForms(
  props: FormProps & {
    /** How many certificates the school has given, as far as the desk knows. */
    readonly given: number;
    /** A give sent from here may still go through, so there may be one more. */
    readonly giveUnsure: boolean;
    readonly onGiven: (given: number) => void;
    readonly onUnsure: () => void;
    readonly onCancelled: () => void;
  },
) {
  const { locale, contractId, schoolName, desk } = props;
  return (
    <div className="cert-forms">
      <GiveForm
        contractId={contractId}
        desk={desk}
        given={props.given}
        locale={locale}
        onGiven={props.onGiven}
        onUnsure={props.onUnsure}
        schoolName={schoolName}
      />
      {offersCancel(props.given, props.giveUnsure) ? (
        <CancelForm contractId={contractId} desk={desk} locale={locale} onCancelled={props.onCancelled} schoolName={schoolName} />
      ) : (
        <div className="cert-form" data-kind="cancel">
          <h4 className="cert-form-title">{t('desk.cancelTitle', locale)}</h4>
          <Slip icon={<FileX2 />} tone="rest">
            <p>{t('desk.cancelNothing', locale)}</p>
          </Slip>
        </div>
      )}
    </div>
  );
}

/**
 * The desk as a whole. `contractId` is the published contract's address;
 * `school` is the school's record as far as the page knows it. Until the
 * record is read there is no school to act for, so the desk rests and says why.
 */
export function SchoolDesk(props: {
  readonly locale: Locale;
  readonly contractId: string | null;
  readonly school: SchoolView;
  /** A give or a cancel went through: what the page read before may be out of date. */
  readonly onChanged: (what: 'give' | 'cancel') => void;
}) {
  const { locale, contractId, school, onChanged } = props;
  // How many certificates there are after the gives made here. It counts at once, before the school's record is read again.
  const [givenHere, setGivenHere] = useState(0);
  const [giveUnsure, setGiveUnsure] = useState(false);
  return (
    <section aria-labelledby="desk-title" className="cert-section cert-desk">
      <header className="cert-section-head">
        <h2 className="cert-rule-title" id="desk-title">
          {t('desk.title', locale)}
        </h2>
        <p>{t('desk.intro', locale)}</p>
      </header>

      <div className="cert-desk-body">
        <PublicNote locale={locale} />

        {school.kind === 'not-published' ? <ClosedDesk locale={locale} why={t('desk.notPublished', locale)} /> : null}
        {school.kind === 'reading' || school.kind === 'problem' ? (
          <ClosedDesk locale={locale} why={t('desk.resting', locale)} />
        ) : null}

        {school.kind === 'ready' && contractId !== null ? (
          <WalletCard locale={locale} schoolWallet={school.school.owner}>
            {(desk) => (
              <DeskForms
                contractId={contractId}
                desk={desk}
                given={Math.max(school.school.certificatesGiven, givenHere)}
                giveUnsure={giveUnsure}
                locale={locale}
                onCancelled={() => onChanged('cancel')}
                onGiven={(given) => {
                  setGivenHere((last) => Math.max(last, given));
                  onChanged('give');
                }}
                onUnsure={() => setGiveUnsure(true)}
                schoolName={school.school.name}
              />
            )}
          </WalletCard>
        ) : null}
      </div>
    </section>
  );
}
