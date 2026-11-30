import type { ReactNode } from 'react';

/** A sign-in card under a row of section tabs, as if pulled from the binder. */
export function SignInFrame({ children }: { children: ReactNode }) {
  return <main className="login-page"><div className="login-stack">
    <div className="login-tabs" aria-hidden="true">{[84, 64, 104, 76, 56].map((width, index) => <span key={index} className={`tone-${index}`} style={{ width, height: [26, 20, 32, 24, 18][index] }} />)}</div>
    <div className="login-card">{children}</div>
  </div></main>;
}
