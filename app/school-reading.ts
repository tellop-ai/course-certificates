import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { readSchool } from '../lib/stellar/certificates.ts';
import type { SchoolReading } from '../lib/stellar/certificates.ts';

import { keptSchoolReading } from './certificates-view.ts';

/**
 * The school's record as last read, shared by the pieces of the page that show
 * it: "Verify a certificate" and the school's desk. It follows the kit's own
 * way of sharing a published contract's reading.
 *
 * One reading for the whole page as it loads: one question to the network,
 * shared by the two mounts React makes on purpose while the app is being
 * built. After the school gives a certificate, the desk asks for a fresh
 * reading; the old one stays on the page until the new one arrives, and stays
 * if the new one fails.
 *
 * Nothing is read on the server and nothing before the contract is published:
 * the first paint, there and in the browser alike, is "being read". A problem
 * is an answer like any other, never an error in the console.
 */

type Shelf = {
  reading: SchoolReading | null;
  underway: boolean;
  /** Read again once the reading underway ends: it may have started before a give. */
  again: boolean;
  readonly listeners: Set<() => void>;
};

const shelves = new Map<string, Shelf>();

function shelfFor(contractId: string): Shelf {
  let shelf = shelves.get(contractId);
  if (shelf === undefined) {
    shelf = { reading: null, underway: false, again: false, listeners: new Set() };
    shelves.set(contractId, shelf);
  }
  return shelf;
}

function tell(shelf: Shelf): void {
  for (const listener of [...shelf.listeners]) listener();
}

/** Reads the school. `keep` leaves the last good reading in place if this one fails. */
function startReading(contractId: string, keep: boolean): void {
  const shelf = shelfFor(contractId);
  shelf.underway = true;
  void readSchool(contractId)
    .catch((): SchoolReading => ({ ok: false, reason: 'unexpected-answer' }))
    .then((answer) => {
      shelf.underway = false;
      shelf.reading = keptSchoolReading(shelf.reading, answer, keep);
      tell(shelf);
      if (shelf.again) {
        shelf.again = false;
        startReading(contractId, true);
      }
    });
}

const nothingToWatch = () => () => {};

export type SharedSchoolReading = {
  /** The school as last read; `null` while the first reading is underway, or with nothing published. */
  readonly reading: SchoolReading | null;
  /** Read again after a give, keeping what is on the page meanwhile. */
  readonly refresh: () => void;
  /** Read again after a problem, showing "being read" meanwhile. */
  readonly retry: () => void;
};

/**
 * The school of the published contract `contractId`, read once when the piece
 * mounts. `null` for a contract that is not published: nothing is read then.
 */
export function useSchoolReading(contractId: string | null): SharedSchoolReading {
  const subscribe = useCallback(
    (listener: () => void) => {
      if (contractId === null) return nothingToWatch();
      const shelf = shelfFor(contractId);
      shelf.listeners.add(listener);
      return () => {
        shelf.listeners.delete(listener);
      };
    },
    [contractId],
  );
  const reading = useSyncExternalStore(
    subscribe,
    () => (contractId === null ? null : shelfFor(contractId).reading),
    () => null,
  );

  useEffect(() => {
    if (contractId === null) return;
    const shelf = shelfFor(contractId);
    // A reading already here or underway is shared, never asked for twice.
    if (shelf.reading === null && !shelf.underway) startReading(contractId, false);
  }, [contractId]);

  const refresh = useCallback(() => {
    if (contractId === null) return;
    const shelf = shelfFor(contractId);
    if (shelf.underway) shelf.again = true;
    else startReading(contractId, true);
  }, [contractId]);

  const retry = useCallback(() => {
    if (contractId === null) return;
    const shelf = shelfFor(contractId);
    if (shelf.underway) return;
    shelf.reading = null;
    tell(shelf);
    startReading(contractId, false);
  }, [contractId]);

  return { reading, refresh, retry };
}
