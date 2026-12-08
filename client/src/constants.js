export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-', 'Oh'];
export const COMPONENTS = ['whole_blood', 'packed_red_cells', 'platelets', 'plasma'];
export const TALUKS = ['Mandya', 'Maddur', 'Srirangapatna', 'Pandavapura', 'Nagamangala', 'Malavalli', 'K.R. Pet'];
export const JOIN_SOURCES = ['blood_bank_counter', 'blood_bank_qr', 'camp', 'college', 'local_group', 'recipient_family', 'whatsapp_group', 'sms_invite', 'website'];
export const RING_COLORS = ['#1E8A4C', '#D32F3A', '#8A7F84', '#5E1424'];

export const groupLabel = (g) => (g === 'Oh' ? 'Bombay (Oh)' : g?.replace('-', '−'));

const LOCALE = { en: 'en-IN', kn: 'kn-IN' };
export const fmtDateTime = (d, lang = 'en') =>
  d ? new Date(d).toLocaleString(LOCALE[lang] || 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–';
export const fmtDate = (d, lang = 'en') => (d ? new Date(d).toLocaleDateString(LOCALE[lang] || 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
export const fmtTime = (d, lang = 'en') => (d ? new Date(d).toLocaleTimeString(LOCALE[lang] || 'en-IN', { hour: 'numeric', minute: '2-digit' }) : '–');

export function timeAgo(d, t) {
  if (!d) return t('common.never');
  const mins = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  if (mins < 1) return t('common.justNow');
  if (mins < 60) return t('common.minAgo', { n: mins });
  const h = Math.round(mins / 60);
  if (h < 48) return t('common.hAgo', { n: h });
  return t('common.dAgo', { n: Math.round(h / 24) });
}

export function timeLeft(d, t) {
  const mins = Math.round((new Date(d).getTime() - Date.now()) / 60000);
  if (mins <= 0) return t('common.overdue');
  if (mins < 60) return t('common.minLeft', { n: mins });
  return t('common.hLeft', { n: Math.round(mins / 60) });
}

/** Local datetime string for <input type="datetime-local"> */
export function toLocalInput(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
