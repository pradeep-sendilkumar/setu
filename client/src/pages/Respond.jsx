import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { groupLabel, fmtDateTime } from '../constants';
import { ErrorBox, Loading } from '../components/Bits';

const OUTCOME_STYLE = { accepted: 'ok', backup: 'ok', declined: 'blue', not_needed: 'blue', cancelled: 'blue', already_answered: 'warn' };
const OUTCOME_KEY = { accepted: 'accepted', backup: 'backup', declined: 'declined', not_needed: 'notNeeded', cancelled: 'cancelled', already_answered: 'alreadyAnswered' };

/** Opened from the SMS link: answer without logging in. */
export default function Respond() {
  const { token } = useParams();
  const { t, i18n } = useTranslation();
  const [a, setA] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get(`/r/${token}`).then((r) => setA(r.data)).catch(() => setError(t('respond.invalid')));
  }, [token, t]);

  const act = async (action) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/r/${token}`, { action });
      setOutcome(data.outcome);
      setA(data.alert);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !a) return <div className="wrap" style={{ maxWidth: 520 }}><ErrorBox error={error} /></div>;
  if (!a) return <Loading />;
  const r = a.request;
  const open = ['searching', 'fulfilled'].includes(r.status);
  const canAnswer = a.status === 'sent' && open && !outcome;
  const canCancel = a.status === 'accepted' && (a.arrival === 'expected' || (a.role === 'backup' && !a.arrival)) && open;
  const shownOutcome = outcome || (a.status === 'closed' || (a.status === 'sent' && !open) ? 'not_needed' : !canAnswer && a.status !== 'sent' && !canCancel ? 'already_answered' : null);

  return (
    <div className="wrap" style={{ maxWidth: 520 }}>
      <div className="card" style={{ textAlign: 'center' }}>
        <span className="pill p-ok">✓ {t('respond.verified')}</span>
        <p className="muted" style={{ marginTop: 14 }}>{t('respond.title')} · {r.code}</p>
        <div style={{ fontSize: 52, fontWeight: 800, color: 'var(--red-d)', lineHeight: 1.1, marginTop: 6 }}>{groupLabel(r.bloodGroup)}</div>
        <p style={{ fontWeight: 700 }}>{t(`component.${r.component}`)} · {r.units} {t('common.units')}</p>
        <p className="muted" style={{ marginTop: 6 }}>{r.hospital}<br />{t('track.neededBy', { date: fmtDateTime(r.deadline, i18n.language) })}</p>

        {shownOutcome && <div className={`notice ${OUTCOME_STYLE[shownOutcome]}`} style={{ marginTop: 18 }}>{t(`respond.${OUTCOME_KEY[shownOutcome]}`)}</div>}
        {(outcome === 'accepted' || canCancel) && a.role === 'primary' && (
          <p className="small" style={{ marginTop: 12 }}>{t('donor.goTo', { bank: r.bank?.name, date: fmtDateTime(r.deadline, i18n.language) })}</p>
        )}

        {canAnswer && (
          <div className="stack-sm" style={{ marginTop: 20 }}>
            <h2>{t('respond.question')}</h2>
            <button className="btn green block" disabled={busy} onClick={() => act('accept')}>{t('donor.canDonate')}</button>
            <button className="btn ghost block" disabled={busy} onClick={() => act('decline')}>{t('donor.notThisTime')}</button>
          </div>
        )}
        {canCancel && (
          <button className="btn danger block" style={{ marginTop: 16 }} disabled={busy} onClick={() => act('cancel')}>{t('donor.cantCome')}</button>
        )}
        <ErrorBox error={error} />
        <p className="muted small" style={{ marginTop: 18 }}>⚠ {t('respond.noMoney')}</p>
      </div>
    </div>
  );
}
