import type { ReactNode } from 'react';

/**
 * A slip of paper: one short message with an icon beside it. The page uses it
 * wherever a part rests, an answer found nothing, something needs care before
 * it is tried again, or something went wrong. It only draws what it is handed.
 *
 * `tone` picks the look (`globals.css`, "Slips"):
 *  - `rest`: a part that waits, or an answer that found nothing. Never an error.
 *  - `care`: read this before you go on (gold leaf).
 *  - `alert`: something went wrong (a red edge).
 *  - `done`: a change went through (a green edge and a green icon).
 *
 * `role` is for screen readers and is the caller's choice: `status` for news,
 * `alert` for a problem, none for words that are simply part of the page.
 */
export function Slip(props: {
  readonly tone: 'rest' | 'care' | 'alert' | 'done';
  /** A lucide icon. It only decorates: the words carry the meaning. */
  readonly icon: ReactNode;
  readonly role?: 'status' | 'alert';
  readonly children: ReactNode;
}) {
  return (
    <div className="cert-slip" data-tone={props.tone} role={props.role}>
      <span aria-hidden="true" className="cert-slip-icon">
        {props.icon}
      </span>
      <div className="cert-slip-words">{props.children}</div>
    </div>
  );
}
