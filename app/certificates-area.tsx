'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import type { Locale } from '../lib/i18n/index.js';

import { SchoolDesk } from './certificate-desk.tsx';
import { PublishGuide } from './certificate-guide.tsx';
import { VerifySection } from './certificate-verify.tsx';
import { schoolView } from './certificates-view.ts';
import { useSchoolReading } from './school-reading.ts';

/**
 * The working part of the first page: "Verify a certificate" first, then the
 * school's desk. `contractId` is the published contract's address, or `null`
 * before the school publishes it (`page.tsx` reads it from the contract's
 * record).
 *
 * `children` is what the first page says about itself ("How it works"). It
 * is drawn right after "Verify a certificate", so a person meets a certificate
 * first and the explanation second; on a wide window the page's grid puts it
 * beside the certificate (`globals.css`, "The page's shape").
 *
 * The school's record is read once as the page loads, and only when the
 * contract is published (`school-reading.ts`). Everything else waits for a
 * press. What each part shows is decided in `certificates-view.ts`.
 *
 * After a give or a cancel goes through at the desk, what "Verify a
 * certificate" last found may be out of date (a certificate shown as valid
 * was just cancelled), so that result is cleared; and a give adds one to the
 * school's record, so the record is read once more.
 */
export function CertificatesArea({
  contractId,
  locale,
  children,
}: {
  readonly contractId: string | null;
  readonly locale: Locale;
  readonly children?: ReactNode;
}) {
  const { reading, refresh, retry } = useSchoolReading(contractId);
  const [changes, setChanges] = useState(0);
  const school = schoolView(contractId, reading);
  const changed = (what: 'give' | 'cancel') => {
    setChanges((count) => count + 1);
    if (what === 'give') refresh();
  };
  return (
    <>
      <VerifySection changes={changes} contractId={contractId} locale={locale} onRetry={retry} school={school} />
      {children}
      {school.kind === 'not-published' ? <PublishGuide locale={locale} /> : null}
      <SchoolDesk contractId={contractId} locale={locale} onChanged={changed} school={school} />
    </>
  );
}
