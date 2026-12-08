import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { groupLabel } from '../constants';

export const Group = ({ g }) => <span className="bg">{groupLabel(g)}</span>;

const STATUS_PILL = {
  pending_verification: 'p-warn', searching: 'p-blue', fulfilled: 'p-ok', completed: 'p-ok', rejected: 'p-red', cancelled: 'p-grey', expired: 'p-grey',
};
export function StatusPill({ status }) {
  const { t } = useTranslation();
  return <span className={`pill ${STATUS_PILL[status] || 'p-grey'}`}>{t(`status.${status}`)}</span>;
}

export function AlertPill({ a }) {
  const { t } = useTranslation();
  if (a.status === 'accepted') {
    if (a.arrival && a.arrival !== 'expected') return <span className={`pill ${a.arrival === 'donated' ? 'p-ok' : 'p-grey'}`}>{t(`arrival.${a.arrival}`)}</span>;
    return <span className={`pill ${a.role === 'backup' ? 'p-purple' : 'p-ok'}`}>{t(a.role === 'backup' ? 'alertStatus.backup' : 'alertStatus.accepted')}</span>;
  }
  const cls = { sent: 'p-warn', declined: 'p-grey', closed: 'p-grey' }[a.status];
  return <span className={`pill ${cls}`}>{t(`alertStatus.${a.status}`)}</span>;
}

export function Toggle({ on, onChange, label, disabled }) {
  return <button type="button" className={`toggle ${on ? 'on' : ''}`} role="switch" aria-checked={!!on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} />;
}

/** Counts down to `to` as m:ss */
export function Countdown({ to }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!to) return null;
  const s = Math.max(0, Math.round((new Date(to).getTime() - now) / 1000));
  return <span className="countdown">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

export function Loading() {
  const { t } = useTranslation();
  return <div className="empty">{t('common.loading')}</div>;
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return <div className="notice red" role="alert">{error}</div>;
}
