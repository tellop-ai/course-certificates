'use client';

import { AppWindow, CircleAlert, CircleCheck, TriangleAlert, Unplug, UserX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';

import { formatDecimal } from '../lib/format.js';
import { t } from '../lib/i18n/index.js';
import type { Locale } from '../lib/i18n/index.js';
import { connectWallet, freighterStatus, insideTellopPreview } from '../lib/stellar/freighter.ts';
import type { ConnectResult } from '../lib/stellar/freighter.ts';
import { fundWithTestMoney } from '../lib/stellar/friendbot.ts';
import { loadBalances } from '../lib/stellar/horizon.ts';
import type { BalancesResult } from '../lib/stellar/horizon.ts';
import { balanceToStroops, formatTestMoney } from '../lib/stellar/network.ts';
import type { StellarProblem } from '../lib/stellar/network.ts';

import { Slip } from './certificate-slip.tsx';
import { deskView, explorerLink, keepsTestMoney, shortAddress } from './certificates-view.ts';
import { problemWords } from './stellar-problems.ts';
import { waitView, watchChanges } from './wallet-wait.ts';
import type { ChangeWait } from './wallet-wait.ts';

/**
 * The app's wallet card: the school's wallet at the school's desk. It is the
 * kit's wallet card with its send form taken out (this app sends no test XLM)
 * and one thing added: only the school's own wallet is offered the desk.
 *
 * {@link WalletCard} finds things out: whether the page is inside Tellop's
 * preview, whether Varial (once called Freighter) is in this browser, the
 * connected wallet, and its test XLM for the network's fee.
 * {@link WalletCardView} only draws what it is handed, so every state can be
 * drawn and checked without a wallet.
 *
 * The rules it keeps:
 *  - Inside Tellop's preview no wallet can run, so the card only says how to
 *    open the app in a browser, and draws no connect button.
 *  - As the page loads, the one wallet question is `freighterStatus()`, and
 *    only its `available` is used. Nothing else is asked of Varial until the
 *    person presses Connect, and no balance is read before that.
 *  - A browser without Varial gets words and a resting connect button, never a
 *    button that always refuses.
 *  - A wallet that is not the school's is told so and offered no form: its
 *    press could only be refused.
 *  - After a give or a cancel the wallet's test XLM is read once more. If
 *    that reading fails, the forms stay, with the result they show
 *    ({@link balanceAfter}): a give that went through must never leave the page.
 */

const VARIAL_SITE = 'https://varialwallet.com/';

/** The person's wallet, as far as the page has found out. */
export type Wallet =
  /** Not looked yet: the first paint, on the server and in the browser alike. */
  | { readonly kind: 'checking' }
  /** Inside Tellop's preview, where no wallet can run. */
  | { readonly kind: 'preview' }
  /** No Varial in this browser. */
  | { readonly kind: 'missing' }
  /** Varial is here; the person has not connected it on this visit. */
  | { readonly kind: 'ready'; readonly problem: StellarProblem | null }
  /** Waiting for the person to answer Varial. */
  | { readonly kind: 'connecting' }
  | { readonly kind: 'wrong-network'; readonly address: string; readonly busy: boolean }
  | { readonly kind: 'connected'; readonly address: string };

/** The connected wallet's test XLM. */
export type Balance =
  | { readonly kind: 'reading' }
  | { readonly kind: 'not-funded' }
  | { readonly kind: 'funded'; readonly testMoney: string }
  | { readonly kind: 'problem'; readonly reason: StellarProblem };

/** Free test XLM just arrived; `hash` finds it on Stellar Expert. */
export type Funded = { readonly hash: string | null };

/**
 * The wallet's test XLM to show after a reading answered. `again` says that
 * the card already showed a balance and only read it once more (after a give,
 * a cancel or free test XLM): a failed reading then leaves a wallet that has
 * test XLM as it was, so the desk's forms stay on the page.
 */
export function balanceAfter(shown: Balance, answer: BalancesResult, again: boolean): Balance {
  const read: Balance = !answer.ok
    ? { kind: 'problem', reason: answer.reason }
    : answer.state === 'funded'
      ? { kind: 'funded', testMoney: answer.testMoney }
      : { kind: 'not-funded' };
  return keepsTestMoney(shown.kind, read.kind, again) ? shown : read;
}

function afterConnect(answer: ConnectResult): Wallet {
  if (answer.ok) return { kind: 'connected', address: answer.address };
  if (answer.reason === 'wrong-network') return { kind: 'wrong-network', address: answer.address, busy: false };
  if (answer.reason === 'wallet-missing') return { kind: 'missing' };
  if (answer.reason === 'open-in-browser') return { kind: 'preview' };
  return { kind: 'ready', problem: answer.reason };
}

function testMoneyWords(amount: string, locale: Locale): string {
  const stroops = balanceToStroops(amount);
  const readable = stroops === null ? amount : formatDecimal(formatTestMoney(stroops), locale);
  return t('stellar.testMoney', locale, { amount: readable });
}

/**
 * One button's wait (`wallet-wait.ts`): followed while the button is on the
 * page, and ended however its work ends.
 */
export function useWait() {
  const [wait, setWait] = useState<ChangeWait | null>(null);
  const [watch] = useState(() => watchChanges(setWait));
  useEffect(() => {
    watch.start();
    return watch.stop;
  }, [watch]);
  return { wait, run: watch.run };
}

/**
 * A wallet button: its own words at rest; while it works, a working mark and
 * its busy words instead, and under it the lines about Varial.
 */
export function WaitButton(props: {
  readonly wait: ChangeWait | null;
  readonly locale: Locale;
  /** Whether the button rests, as it does while anything at the desk is underway. */
  readonly busy: boolean;
  readonly variant?: 'outline' | 'destructive';
  readonly onClick?: () => void;
  readonly type?: 'submit';
  readonly children: ReactNode;
}) {
  const view = waitView(props.wait, props.locale);
  return (
    <div className="flex flex-col items-start">
      <Button className="h-10 px-5 text-base" disabled={props.busy} onClick={props.onClick} type={props.type} variant={props.variant}>
        {view.working ? (
          <Spinner
            aria-hidden="true"
            aria-label={undefined}
            className="motion-reduce:animate-none"
            data-icon="inline-start"
            role={undefined}
          />
        ) : null}
        {view.step ?? props.children}
      </Button>
      <div aria-atomic="false" role="status">
        {view.lines.map((line) => (
          <p className="cert-wait-line" key={line}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}

/** A link to one change on Stellar Expert. Drawn only outside Tellop's preview, where a link can open. */
export function ExplorerLink({ hash, locale }: { readonly hash: string | null; readonly locale: Locale }) {
  const link = explorerLink(hash, insideTellopPreview());
  if (link === null) return null;
  return (
    <a className="cert-link" href={link} rel="noopener noreferrer" target="_blank">
      {t('wallet.seeOnExplorer', locale)}
    </a>
  );
}

/** What the school's wallet is handed once it is connected and has test XLM. */
export type Desk = {
  /** The connected wallet: the school's own. */
  readonly address: string;
  /** Whether something at the desk is underway: every button rests meanwhile. */
  readonly busy: boolean;
  readonly onBusy: (busy: boolean) => void;
  /** A give or a cancel went through: the wallet paid the network's fee, so its test XLM is read once more. */
  readonly onChanged: () => void;
};

/** Everything {@link WalletCardView} draws from. */
export type WalletCardState = {
  readonly wallet: Wallet;
  readonly balance: Balance;
  readonly connectWait: ChangeWait | null;
  readonly fundingWait: ChangeWait | null;
  readonly fundingProblem: StellarProblem | null;
  readonly funded: Funded | null;
  readonly busy: boolean;
};

/** The card, drawn from `state`. `children` draws the desk's forms for the school's own wallet. */
export function WalletCardView(props: {
  readonly locale: Locale;
  /** The only wallet that gives and cancels: the one named as the owner when the contract was published. */
  readonly schoolWallet: string;
  readonly state: WalletCardState;
  readonly onConnect: () => void;
  readonly onGetTestMoney: (address: string) => void;
  readonly onReadBalance: (address: string) => void;
  readonly children: (address: string) => ReactNode;
}) {
  const { locale, schoolWallet } = props;
  const { wallet, balance, connectWait, fundingWait, fundingProblem, funded, busy } = props.state;
  const desk = wallet.kind === 'connected' ? deskView(schoolWallet, wallet.address, balance.kind) : null;

  return (
    <Card className="cert-wallet-card" data-stellar-wallet-panel="">
      <CardHeader>
        <CardTitle>
          <h3>{t('desk.walletTitle', locale)}</h3>
        </CardTitle>
        <CardDescription>{t('desk.walletIntro', locale)}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {wallet.kind === 'checking' ? (
          <Slip
            icon={<Spinner aria-hidden="true" aria-label={undefined} className="motion-reduce:animate-none" role={undefined} />}
            role="status"
            tone="rest"
          >
            <p>{t('wallet.checking', locale)}</p>
          </Slip>
        ) : null}

        {wallet.kind === 'preview' ? (
          <Slip icon={<AppWindow />} tone="rest">
            <p>{problemWords('open-in-browser', locale)}</p>
          </Slip>
        ) : null}

        {wallet.kind === 'missing' ? (
          <div className="flex flex-col items-start gap-3">
            <Slip icon={<Unplug />} tone="rest">
              <p>{problemWords('wallet-missing', locale)}</p>
            </Slip>
            <div className="flex flex-wrap items-center gap-4">
              <Button className="h-10 px-5 text-base" disabled>
                {t('wallet.connect', locale)}
              </Button>
              <a className="cert-link" href={VARIAL_SITE} rel="noopener noreferrer" target="_blank">
                {t('wallet.getFreighter', locale)}
              </a>
            </div>
          </div>
        ) : null}

        {wallet.kind === 'ready' || wallet.kind === 'connecting' ? (
          <div className="flex flex-col items-start gap-3">
            {wallet.kind === 'ready' && wallet.problem !== null ? (
              <Slip icon={<CircleAlert />} role="alert" tone="alert">
                <p>{problemWords(wallet.problem, locale)}</p>
              </Slip>
            ) : null}
            <WaitButton busy={wallet.kind === 'connecting'} locale={locale} onClick={props.onConnect} wait={connectWait}>
              {t('wallet.connect', locale)}
            </WaitButton>
          </div>
        ) : null}

        {wallet.kind === 'wrong-network' ? (
          <div className="flex flex-col items-start gap-3">
            <dl className="cert-wallet-facts">
              <dt>{t('wallet.address', locale)}</dt>
              <dd title={wallet.address}>{shortAddress(wallet.address)}</dd>
            </dl>
            <Slip icon={<TriangleAlert />} role="alert" tone="alert">
              <p>{t('wallet.wrongNetwork', locale)}</p>
            </Slip>
            <WaitButton busy={wallet.busy} locale={locale} onClick={props.onConnect} variant="outline" wait={connectWait}>
              {t('wallet.checkAgain', locale)}
            </WaitButton>
          </div>
        ) : null}

        {wallet.kind === 'connected' && desk !== null ? (
          <>
            <dl className="cert-wallet-facts">
              <dt>{t('wallet.address', locale)}</dt>
              <dd title={wallet.address}>
                {shortAddress(wallet.address)}
              </dd>
              {desk === 'not-the-school' ? null : (
                <>
                  <dt>{t('wallet.balance', locale)}</dt>
                  <dd>
                    {balance.kind === 'funded' ? testMoneyWords(balance.testMoney, locale) : null}
                    {balance.kind === 'not-funded' ? testMoneyWords('0', locale) : null}
                    {balance.kind === 'reading' ? (
                      <span className="text-muted-foreground" role="status">
                        {t('wallet.balanceReading', locale)}
                      </span>
                    ) : null}
                  </dd>
                </>
              )}
            </dl>

            {desk === 'not-the-school' ? (
              <div className="flex flex-col items-start gap-3">
                <Slip icon={<UserX />} tone="rest">
                  <p title={schoolWallet}>{t('desk.notTheSchool', locale, { school: shortAddress(schoolWallet) })}</p>
                </Slip>
                <WaitButton busy={busy} locale={locale} onClick={props.onConnect} variant="outline" wait={connectWait}>
                  {t('desk.connectAgain', locale)}
                </WaitButton>
              </div>
            ) : null}

            {funded === null || desk === 'not-the-school' ? null : (
              <Slip icon={<CircleCheck />} tone="done">
                <p role="status">{t('wallet.funded', locale)}</p>
                <ExplorerLink hash={funded.hash} locale={locale} />
              </Slip>
            )}

            {desk === 'needs-test-money' ? (
              <div className="flex flex-col items-start gap-3">
                <p className="cert-wallet-line">{t('desk.needsTestMoney', locale)}</p>
                {fundingProblem === null ? null : (
                  <Slip icon={<CircleAlert />} role="alert" tone="alert">
                    <p>{problemWords(fundingProblem, locale)}</p>
                  </Slip>
                )}
                <WaitButton busy={busy} locale={locale} onClick={() => props.onGetTestMoney(wallet.address)} wait={fundingWait}>
                  {t('wallet.getTestMoney', locale)}
                </WaitButton>
              </div>
            ) : null}

            {desk === 'waiting' && balance.kind === 'problem' ? (
              <div className="flex flex-col items-start gap-3">
                <Slip icon={<CircleAlert />} role="alert" tone="alert">
                  <p>{problemWords(balance.reason, locale)}</p>
                </Slip>
                <Button className="h-10 px-5 text-base" onClick={() => props.onReadBalance(wallet.address)} variant="outline">
                  {t('wallet.tryAgain', locale)}
                </Button>
              </div>
            ) : null}

            {desk === 'forms' ? props.children(wallet.address) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * The card with its own state: it looks for Varial as the page loads, connects
 * on a press, reads the school's wallet's test XLM after the connect, and
 * gets free test XLM on a press.
 */
export function WalletCard(props: {
  readonly locale: Locale;
  readonly schoolWallet: string;
  readonly children: (desk: Desk) => ReactNode;
}) {
  const { locale, schoolWallet } = props;
  const [wallet, setWallet] = useState<Wallet>({ kind: 'checking' });
  const [balance, setBalance] = useState<Balance>({ kind: 'reading' });
  const [fundingProblem, setFundingProblem] = useState<StellarProblem | null>(null);
  const [funded, setFunded] = useState<Funded | null>(null);
  const [busy, setBusy] = useState(false);
  const connectWait = useWait();
  const fundingWait = useWait();
  const balanceTurn = useRef(0);

  useEffect(() => {
    if (insideTellopPreview()) {
      setWallet({ kind: 'preview' });
      return undefined;
    }
    let wanted = true;
    void freighterStatus().then((status) => {
      if (wanted) setWallet(status.available ? { kind: 'ready', problem: null } : { kind: 'missing' });
    });
    return () => {
      wanted = false;
    };
  }, []);

  const readBalance = useCallback((address: string, keep: boolean) => {
    balanceTurn.current += 1;
    const turn = balanceTurn.current;
    if (!keep) setBalance({ kind: 'reading' });
    void loadBalances(address).then((answer) => {
      if (turn !== balanceTurn.current) return;
      setBalance((shown) => balanceAfter(shown, answer, keep));
    });
  }, []);

  const connect = async () => {
    setWallet(wallet.kind === 'wrong-network' ? { ...wallet, busy: true } : { kind: 'connecting' });
    setFunded(null);
    setFundingProblem(null);
    const answer = await connectWait.run((onStage) => {
      onStage('connecting');
      return connectWallet();
    });
    const next = afterConnect(answer);
    setWallet(next);
    // Only the school's wallet pays a fee here, so only its test XLM is read.
    if (next.kind === 'connected' && next.address === schoolWallet) readBalance(next.address, false);
  };

  const getTestMoney = async (address: string) => {
    setFundingProblem(null);
    const answer = await fundingWait.run((onStage) => {
      onStage('funding');
      return fundWithTestMoney(address);
    }, setBusy);
    setFundingProblem(answer.ok ? null : answer.reason);
    if (!answer.ok) return;
    if (answer.state === 'funded') setFunded({ hash: answer.hash });
    readBalance(address, true);
  };

  return (
    <WalletCardView
      locale={locale}
      onConnect={() => void connect()}
      onGetTestMoney={(address) => void getTestMoney(address)}
      onReadBalance={(address) => readBalance(address, false)}
      schoolWallet={schoolWallet}
      state={{ wallet, balance, connectWait: connectWait.wait, fundingWait: fundingWait.wait, fundingProblem, funded, busy }}
    >
      {(address) => props.children({ address, busy, onBusy: setBusy, onChanged: () => readBalance(address, true) })}
    </WalletCardView>
  );
}
