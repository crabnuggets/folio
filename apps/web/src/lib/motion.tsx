import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

/** Motion runs only where the browser says the person has not asked for less of it. */
export const prefersMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches);

export const exitMs = 220;

/** Keeps something mounted for its exit animation after `open` turns false. */
export function usePresence(open: boolean, ms = exitMs) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) { setMounted(true); return; }
    if (!prefersMotion()) { setMounted(false); return; }
    const timer = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(timer);
  }, [open, ms]);
  // Without motion there is nothing to play, so a closed layer goes in the same commit.
  const keep = open || mounted && prefersMotion();
  return { mounted: keep, closing: !open && keep };
}

/** The last value that was set, so a closing layer can keep showing what it showed. */
export function useLast<T>(value: T | null | undefined) {
  const last = useRef(value);
  if (value != null) last.current = value;
  return value ?? last.current;
}

const Closing = createContext(false);
/** True while the nearest Presence plays its exit animation. */
export const useClosing = () => useContext(Closing);

export function Presence({ open, children }: { open: boolean; children: ReactNode }) {
  const { mounted, closing } = usePresence(open);
  return mounted ? <Closing.Provider value={closing}>{children}</Closing.Provider> : null;
}

/** Opens downwards, clipping only while it moves so focus rings and pop-ups stay visible.
 * On close the content leaves at once and an empty tinted block of the same size folds away,
 * so no control is ever shown twice or stays reachable while it goes. */
export function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  const { mounted, closing } = usePresence(open);
  const [moving, setMoving] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const shape = useRef<{ height: number; top: string; bottom: string; radius: string }>(undefined);
  // The ghost copies the panel's last laid-out size.
  useLayoutEffect(() => {
    const panel = box.current?.firstElementChild;
    if (!open || !panel) return;
    const style = getComputedStyle(panel);
    shape.current = { height: panel.getBoundingClientRect().height, top: style.marginTop, bottom: style.marginBottom, radius: style.borderRadius };
  });
  // Ready to clip again before the next open paints.
  useEffect(() => { if (!open) setMoving(true); }, [open]);
  if (!mounted) return null;
  if (closing) {
    const ghost = shape.current;
    if (!ghost) return null;
    const total = ghost.height + parseFloat(ghost.top) + parseFloat(ghost.bottom);
    return <div className="reveal is-closing" aria-hidden="true" style={{ '--h': `${total}px` } as CSSProperties}><div className="reveal-ghost" style={{ height: ghost.height, marginTop: ghost.top, marginBottom: ghost.bottom, borderRadius: ghost.radius }} /></div>;
  }
  return <div ref={box} className={`reveal${moving ? ' is-moving' : ''}`} onAnimationEnd={event => { if (event.target === event.currentTarget) setMoving(false); }}>{children}</div>;
}

/** Briefly rings a field whose value changed without the person typing it. */
export function flash(element: HTMLElement | null | undefined) {
  if (!element?.animate || !prefersMotion()) return;
  element.animate([
    { boxShadow: '0 0 0 0 currentcolor' },
    { boxShadow: '0 0 0 3px currentcolor', offset: .35 },
    { boxShadow: '0 0 0 0 transparent' },
  ], { duration: 900, easing: 'ease-out' });
}

/** Counts a minor-unit amount towards its new value. Holds when the target is undefined. */
export function useCountUp(target: string | undefined) {
  const [shown, setShown] = useState(target ?? '0');
  const from = useRef(Number(target ?? 0));
  useEffect(() => {
    if (target === undefined) return;
    const goal = Number(target);
    if (!prefersMotion() || !Number.isSafeInteger(goal) || !Number.isSafeInteger(from.current) || goal === from.current) { from.current = goal; setShown(target); return; }
    const origin = from.current, start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.max(0, Math.min(1, (now - start) / 440)), eased = 1 - (1 - progress) ** 3;
      from.current = progress < 1 ? Math.round(origin + (goal - origin) * eased) : goal;
      setShown(progress < 1 ? String(from.current) : target);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return target !== undefined && !prefersMotion() ? target : shown;
}
