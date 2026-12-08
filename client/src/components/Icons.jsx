// Small inline icons (no icon library needed)
const s = { width: 22, height: 22, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
export const DropIcon = (p) => (
  <svg viewBox="0 0 24 24" {...s} {...p}><path d="M12 2.5S5 10 5 15a7 7 0 0 0 14 0c0-5-7-12.5-7-12.5Z" /></svg>
);
export const ChartIcon = (p) => (
  <svg viewBox="0 0 24 24" {...s} {...p}><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></svg>
);
export const HospitalIcon = (p) => (
  <svg viewBox="0 0 24 24" {...s} {...p}><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M12 8v6M9 11h6" /></svg>
);
export const UserIcon = (p) => (
  <svg viewBox="0 0 24 24" {...s} {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
);
export const CalendarIcon = (p) => (
  <svg viewBox="0 0 24 24" {...s} {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
);
