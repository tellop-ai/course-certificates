import { Award } from 'lucide-react';

import { Badge } from '@/components/ui/badge';

import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import type { Certificate } from '../lib/stellar/certificates.ts';

import { dayWords } from './certificates-words.ts';

/**
 * One certificate, drawn as a diploma: the school, the student's name large,
 * the course, its number, the day it was given, the student's wallet, a seal
 * and a stamp that says "Valid" or "Cancelled". A cancelled one keeps
 * everything it had and adds the day and the school's reason: nothing on a
 * certificate is ever erased.
 *
 * It only draws what it is handed. The school's name, the student's name, the
 * course and the reason were typed by a person, so each is drawn as plain
 * text, never as HTML. How it looks is `globals.css` ("The certificate"): the
 * sheet lies wide where it has room and stands tall where it has not.
 *
 * The stamp is the one mark of the state. A screen reader hears it too, as
 * "State: Valid" (the label is visually hidden), and it comes before the
 * facts. The seal is for the eye only (`aria-hidden`).
 */

/** What a certificate shows, with its days already in words. */
export type Sheet = {
  readonly schoolName: string;
  readonly number: number;
  readonly studentName: string;
  readonly course: string;
  /** The day it was given, in words. */
  readonly givenOn: string;
  /** The student's wallet address, as it is shown. */
  readonly wallet: string;
  /** The day and the reason of the cancel; `null` while the certificate is valid. */
  readonly cancelled: { readonly on: string; readonly reason: string } | null;
};

/** The sheet for a certificate read from the contract, given by the school named `schoolName`. */
export function sheetOf(certificate: Certificate, schoolName: string, locale: Locale): Sheet {
  const cancelled =
    certificate.cancelled && certificate.cancelledAtSeconds !== null && certificate.cancelReason !== null
      ? { on: dayWords(certificate.cancelledAtSeconds, locale), reason: certificate.cancelReason }
      : null;
  return {
    schoolName,
    number: certificate.number,
    studentName: certificate.studentName,
    course: certificate.course,
    givenOn: dayWords(certificate.givenAtSeconds, locale),
    wallet: certificate.student,
    cancelled,
  };
}

/** `example` marks a sheet that shows made-up words, so nobody takes it for a real certificate. */
export function CertificateSheet(props: { readonly locale: Locale; readonly sheet: Sheet; readonly example?: boolean }) {
  const { locale, sheet } = props;
  const title = t('certificate.title', locale, { number: String(sheet.number) });
  return (
    <article aria-label={title} className="cert-sheet" data-state={sheet.cancelled === null ? 'valid' : 'cancelled'}>
      <div className="cert-sheet-body">
        <div className="cert-sheet-top">
          {props.example === true ? (
            <Badge className="cert-example" variant="secondary">
              {t('certificate.example', locale)}
            </Badge>
          ) : null}
          <p className="cert-title">{title}</p>
        </div>

        <p className="cert-school">{sheet.schoolName}</p>
        <span aria-hidden="true" className="cert-ornament">
          <span />
        </span>

        <p className="cert-label">{t('certificate.givenTo', locale)}</p>
        <p className="cert-name">{sheet.studentName}</p>
        <p className="cert-label">{t('certificate.forCourse', locale)}</p>
        <p className="cert-course">{sheet.course}</p>

        <div className="cert-bottom">
          <div className="cert-mark">
            <span aria-hidden="true" className="cert-seal">
              <Award />
            </span>
            <p className="cert-stamp">
              <span className="sr-only">{`${t('certificate.state', locale)}: `}</span>
              {sheet.cancelled === null ? t('certificate.valid', locale) : t('certificate.cancelled', locale)}
            </p>
          </div>

          <dl className="cert-facts">
            <div>
              <dt>{t('certificate.givenOn', locale)}</dt>
              <dd>{sheet.givenOn}</dd>
            </div>
            {sheet.cancelled === null ? null : (
              <>
                <div>
                  <dt>{t('certificate.cancelledOn', locale)}</dt>
                  <dd>{sheet.cancelled.on}</dd>
                </div>
                <div className="cert-fact-wide">
                  <dt>{t('certificate.reason', locale)}</dt>
                  <dd>{sheet.cancelled.reason}</dd>
                </div>
              </>
            )}
            <div className="cert-fact-wide">
              <dt>{t('certificate.wallet', locale)}</dt>
              <dd className="break-all">{sheet.wallet}</dd>
            </div>
          </dl>
        </div>

        <p className="cert-foot">{t('certificate.foot', locale)}</p>
        <span aria-hidden="true" className="cert-hatch" />
      </div>
    </article>
  );
}
