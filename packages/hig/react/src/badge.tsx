"use client";
import React from 'react';
export type BadgeTone='neutral'|'positive'|'negative'|'warning'|'info';
export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>{/** Explicit meaning; never inferred from text or a number's sign. */tone?:BadgeTone;/** A 6px status dot in the label colour on the leading edge, hidden from assistive technology. */dot?:boolean}
/** A quiet status label. The host owns announcements and may supply typography or an accessible name. */
export const Badge=/* @__PURE__ */ React.forwardRef<HTMLSpanElement,BadgeProps>(function Badge({children,tone='neutral',dot,className,...props},ref){const accent=['positive','negative','warning','info'].includes(tone)?tone:undefined;return <span {...props} ref={ref} className={['hig-badge',className].filter(Boolean).join(' ')} data-tone={accent}>{dot&&<span className='hig-badge-dot' aria-hidden='true'/>}{children}</span>;});
