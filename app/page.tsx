import { BookOpenText, CalendarClock, Link2Off, PenLine } from 'lucide-react';

import { Badge } from '@/components/ui/badge';

import { getLocale, t } from '../lib/i18n/index.js';
import { loadContractRecord } from '../lib/stellar/server.ts';

import { Slip } from './certificate-slip.tsx';
import { CertificatesArea } from './certificates-area.tsx';

/**
 * The first page: a school's certificates on Stellar's test network.
 *
 * It opens with the name and one sentence about what the app is. Beside them
 * (under them on a phone) is the working part, which starts with a
 * certificate: "Verify a certificate" (before publishing, "What a certificate
 * looks like"), then the guide to publishing and the school's desk
 * (`certificates-area.tsx`). The three facts about the public
 * record and "How it works" in four steps are handed to the working part, so
 * that they are drawn after the certificate and not before it.
 *
 * `data-tellop-app-marker` is what Tellop looks for to know that the page
 * really drew. Keep it on the outermost element of the first page.
 *
 * Whether the contract is published is its record, which Tellop writes when
 * the school publishes. This page reads the record on every request (never
 * imports it: it is not there until then) and hands only the contract's
 * address down. Until it is there the page asks the network for nothing.
 *
 * How it looks is `globals.css` ("The certificates page"): the diploma, in
 * parchment, ink, bottle green and gold, from the names in `tokens.css`.
 */
export const dynamic = 'force-dynamic';

export default async function Page() {
  const locale = getLocale();
  const record = await loadContractRecord('certificates');
  const contractId = record.published ? record.contractId : null;

  return (
    <main className="cert-page" data-tellop-app-marker="ok">
      <div className="cert-shell">
        <header className="cert-header">
          <div className="cert-notice">
            <Badge variant="outline">{t('stellar.testNetwork', locale)}</Badge>
            <p>{t('stellar.testMoneyApp', locale)}</p>
          </div>
          <h1 className="cert-heading">{t('app.title', locale)}</h1>
          <span aria-hidden="true" className="cert-flourish" />
          <p className="cert-lead">{t('app.tagline', locale)}</p>
        </header>

        <CertificatesArea contractId={contractId} locale={locale}>
          <section aria-labelledby="how-title" className="cert-how">
            <ul className="cert-points">
              <li>
                <BookOpenText aria-hidden="true" />
                <span>{t('intro.factRecord', locale)}</span>
              </li>
              <li>
                <PenLine aria-hidden="true" />
                <span>{t('intro.factSchool', locale)}</span>
              </li>
              <li>
                <Link2Off aria-hidden="true" />
                <span>{t('intro.factStays', locale)}</span>
              </li>
            </ul>

            <h2 className="cert-rule-title" id="how-title">
              {t('intro.howTitle', locale)}
            </h2>
            <ol className="cert-steps">
              <li>
                <h3>{t('intro.stepPublishTitle', locale)}</h3>
                <p>{t('intro.stepPublish', locale)}</p>
              </li>
              <li>
                <h3>{t('intro.stepGiveTitle', locale)}</h3>
                <p>{t('intro.stepGive', locale)}</p>
              </li>
              <li>
                <h3>{t('intro.stepVerifyTitle', locale)}</h3>
                <p>{t('intro.stepVerify', locale)}</p>
              </li>
              <li>
                <h3>{t('intro.stepCancelTitle', locale)}</h3>
                <p>{t('intro.stepCancel', locale)}</p>
              </li>
            </ol>
            <Slip icon={<CalendarClock />} tone="rest">
              <p>{t('intro.testNetwork', locale)}</p>
            </Slip>
          </section>
        </CertificatesArea>
      </div>
    </main>
  );
}
