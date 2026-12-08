import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { useAuth } from '../auth';
import { fmtDate, fmtDateTime } from '../constants';
import { ErrorBox } from './Bits';

const dayLabel = (d, lang) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString(lang === 'kn' ? 'kn-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const timeLabel = (iso, lang) => new Date(iso).toLocaleTimeString(lang === 'kn' ? 'kn-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit' });

function Booking({ onDone }) {
  const { t, i18n } = useTranslation();
  const { update } = useAuth();
  const [banks, setBanks] = useState([]);
  const [days, setDays] = useState([]);
  const [bank, setBank] = useState('');
  const [day, setDay] = useState('');
  const [slots, setSlots] = useState(null);
  const [slot, setSlot] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/bloodbanks').then((r) => { setBanks(r.data); if (r.data[0]) setBank(r.data[0].id); });
    api.get('/me/checkup/days').then((r) => { setDays(r.data); setDay(r.data[0]); });
  }, []);
  useEffect(() => {
    if (!bank || !day) return;
    setSlots(null);
    setSlot('');
    api.get('/me/checkup/slots', { params: { bank, date: day } }).then((r) => setSlots(r.data)).catch((e) => setError(errorText(e)));
  }, [bank, day]);

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/me/donor/checkup', { bloodBank: bank, at: slot });
      update(data);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-sm" style={{ marginTop: 14 }}>
      <label className="f">
        <span>{t('verify.chooseBank')}</span>
        <select value={bank} onChange={(e) => setBank(e.target.value)}>{banks.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.taluk}</option>)}</select>
      </label>
      <div><span className="flabel">{t('verify.chooseDay')}</span>
        <div className="chips">{days.map((d) => <button type="button" key={d} className={`chip ${day === d ? 'on' : ''}`} onClick={() => setDay(d)}>{dayLabel(d, i18n.language)}</button>)}</div>
      </div>
      <div><span className="flabel">{t('verify.chooseTime')}</span>
        {slots === null ? <span className="muted small">{t('common.loading')}</span> : slots.length === 0 ? <span className="muted small">{t('verify.noSlots')}</span> : (
          <div className="chips">{slots.map((s) => <button type="button" key={s} className={`chip ${slot === s ? 'on' : ''}`} onClick={() => setSlot(s)}>{timeLabel(s, i18n.language)}</button>)}</div>
        )}
      </div>
      <ErrorBox error={error} />
      <div className="row">
        <button className="btn" disabled={!slot || busy} onClick={confirm}>{t('verify.confirm')}</button>
        <button className="btn ghost" onClick={onDone}>{t('common.cancel')}</button>
      </div>
    </div>
  );
}

/** Donor's verification status: pending → book a check-up → verified (or not eligible now). */
export default function Verification({ donor }) {
  const { t, i18n } = useTranslation();
  const { update } = useAuth();
  const [booking, setBooking] = useState(false);
  const [banks, setBanks] = useState({});
  const [error, setError] = useState('');
  const v = donor.verification || { status: 'pending' };

  useEffect(() => {
    api.get('/bloodbanks').then((r) => setBanks(Object.fromEntries(r.data.map((b) => [b.id, b.name]))));
  }, []);

  const cancel = async () => {
    try {
      const { data } = await api.delete('/me/donor/checkup');
      update(data);
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (v.status === 'verified') {
    return (
      <div className="notice ok" style={{ marginTop: 16 }}>
        <b>{t('verify.verifiedTitle')}</b> {t('verify.verifiedText', { bank: banks[v.bloodBank] || '' })}
      </div>
    );
  }
  const canBookAgain = v.status !== 'not_eligible' || !v.recheckAt || new Date(v.recheckAt) <= new Date();
  return (
    <div className="card" style={{ marginTop: 16, borderColor: '#f3ddb0', background: '#fffaf0' }}>
      {v.status === 'scheduled' ? (
        <>
          <h2>📅 {t('verify.scheduledTitle')}</h2>
          <p style={{ marginTop: 6 }}>{t('verify.scheduledText', { bank: banks[v.bloodBank] || '', date: fmtDateTime(v.appointmentAt, i18n.language) })}</p>
          <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={cancel}>{t('verify.cancel')}</button>
        </>
      ) : v.status === 'not_eligible' ? (
        <>
          <h2>{t('verify.notEligibleTitle')}</h2>
          <p style={{ marginTop: 6 }}>{t('verify.notEligibleText', { reason: v.reason || '', date: fmtDate(v.recheckAt, i18n.language) })}</p>
        </>
      ) : (
        <>
          <h2>🩺 {t('verify.pendingTitle')}</h2>
          <p className="muted" style={{ marginTop: 6 }}>{t('verify.pendingText')}</p>
        </>
      )}
      {v.status !== 'scheduled' && canBookAgain && (booking ? <Booking onDone={() => setBooking(false)} /> : <button className="btn" style={{ marginTop: 12 }} onClick={() => setBooking(true)}>{t('verify.book')}</button>)}
      <ErrorBox error={error} />
    </div>
  );
}
