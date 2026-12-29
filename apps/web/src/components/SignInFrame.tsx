import type { ReactNode, Ref } from 'react';

/** The mark's two sheets and dot at page size. The front sheet holds the page; `head` is a header drawn above them.
 * The back sheet's angle is the `--fan` property on `leaves`. */
export function SignInFrame({ head, leaves, children }: { head?: ReactNode; leaves?: Ref<HTMLElement>; children: ReactNode }) {
  return <div className="login-page">
    {head}
    <main className="login-leaves" ref={leaves}><div className="login-leaf">{children}</div></main>
  </div>;
}
