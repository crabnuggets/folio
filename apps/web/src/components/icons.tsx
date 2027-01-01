import type { ReactNode } from 'react';

// Outline icons on a 24px grid with round caps, drawn in currentColor.
function Icon({ size = 18, stroke = 2, children }: { size?: number; stroke?: number; children: ReactNode }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
}
export const ChevronLeft = () => <Icon><path d="m15 6-6 6 6 6" /></Icon>;
export const ChevronRight = ({ size = 18 }: { size?: number }) => <Icon size={size} stroke={2.4}><path d="m9 6 6 6-6 6" /></Icon>;
export const Check = ({ size = 15 }: { size?: number }) => <Icon size={size} stroke={2.4}><path d="m5 12.5 4.5 4.5L19 7.5" /></Icon>;
export const Alert = () => <Icon size={15}><path d="M12 8v5M12 16.5h.01" /><circle cx="12" cy="12" r="9" /></Icon>;
export const Close = ({ size = 18 }: { size?: number }) => <Icon size={size}><path d="M6 6l12 12M18 6 6 18" /></Icon>;
export const Plus = () => <Icon size={16} stroke={2.4}><path d="M12 5v14M5 12h14" /></Icon>;
export const More = () => <Icon><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="2.6" /></Icon>;
export const Undo = () => <Icon><path d="M9 5 4 10l5 5" /><path d="M4 10h10a6 6 0 0 1 6 6v2" /></Icon>;
export const Redo = () => <Icon><path d="m15 5 5 5-5 5" /><path d="M20 10H10a6 6 0 0 0-6 6v2" /></Icon>;
export const Repeat = () => <Icon size={13}><path d="M17 3l3 3-3 3" /><path d="M4 11V9a3 3 0 0 1 3-3h13" /><path d="M7 21l-3-3 3-3" /><path d="M20 13v2a3 3 0 0 1-3 3H4" /></Icon>;
export const Moon = () => <Icon><path d="M20.8 13A9 9 0 0 1 11 3.2 9 9 0 1 0 20.8 13Z" /></Icon>;
export const Sun = () => <Icon><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5" /></Icon>;
export const Tag = () => <Icon size={13}><path d="M3 11.5V4h7.5L21 14.5 13.5 22 3 11.5Z" /><path d="M7.5 8h.01" strokeWidth="2.6" /></Icon>;
export const Categories = () => <Icon><path d="M3 11.5V4h7.5L21 14.5 13.5 22 3 11.5Z" /><path d="M7.5 8h.01" strokeWidth="2.6" /></Icon>;
export const Chart = () => <Icon><path d="M4 6h9M4 12h16M4 18h6" strokeWidth="3" /></Icon>;
export const Explain = () => <Icon><path d="M4 6h16M4 12h16M4 18h10" /></Icon>;
export const Sections = () => <Icon><path d="M4 5h16v5H4zM4 14h7v5H4zM15 14h5v5h-5z" /></Icon>;
export const Download = () => <Icon><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></Icon>;
export const Upload = () => <Icon><path d="M12 15V4M7 8l5-5 5 5M5 20h14" /></Icon>;
export const Key = () => <Icon><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8M16 7l3 3" /></Icon>;
export const SignOut = () => <Icon><path d="M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H9" /></Icon>;
export const Devices = () => <Icon><path d="M12 18H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h15a1 1 0 0 1 1 1v1" /><rect x="15" y="10" width="6" height="10" rx="1.5" /></Icon>;
export const YearGrid = () => <Icon><path d="M5 7h.01M9.67 7h.01M14.33 7h.01M19 7h.01M5 12h.01M9.67 12h.01M14.33 12h.01M19 12h.01M5 17h.01M9.67 17h.01M14.33 17h.01M19 17h.01" strokeWidth="2.9" /></Icon>;
export const ChevronDown = () => <Icon stroke={2.4}><path d="m6 9 6 6 6-6" /></Icon>;
export const ArrowRight = () => <Icon size={16}><path d="M5 12h14M13 6l6 6-6 6" /></Icon>;
export const ArrowLeft = () => <Icon><path d="M19 12H5M11 6l-6 6 6 6" /></Icon>;
export const Table = () => <Icon><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M3.5 10h17M3.5 15h17M10 4.5v15" /></Icon>;
