import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { useAuth } from '../auth';
import { useLive } from '../socket';
import { BLOOD_GROUPS, TALUKS, JOIN_SOURCES, groupLabel, fmtDate, fmtDateTime } from '../constants';
import LoginBox from '../components/LoginBox';
import { AlertPill, Countdown, ErrorBox, Group, Loading, Toggle } from '../components/Bits';
import Verification from '../components/Verification';
import PulseCheck from '../components/PulseCheck';

function RegisterForm({ user, onDone }) {
  const { t } = useTranslation();
  const d = user.donor;
  const [f, setF] = useState({
    name: user.name || '',
    sex: user.sex || '',
    bloodGroup: d?.bloodGroup || '',
    taluk: d?.taluk || 'Mandya',
    location: null,
    plateletDonor: d?.plateletDonor || false,
    dengueStandby: d?.dengueStandby || false,
    lastDonationAt: d?.lastDonationAt ? d.lastDonationAt.slice(0, 10) : '',
    joinedVia: d?.joinedVia || 'website',
    preScreenOk: !!d,
    consent: !!d,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const locate = () => {
    if (!navigator.geolocation) return setError('Location is not available on this device');
    navigator.geolocation.getCurrentPosition(
      (p) => set('location', { lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }),
      () => setError('Could not get your location. Your taluk will be used instead.')
    );
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = { ...f, lastDonationAt: f.lastDonationAt || null, location: f.location || undefined };
      const { data } = await api.put('/me/donor', body);
      onDone(data);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card" onSubmit={submit}>
      <h2>{d ? t('donor.update') : t('donor.registerTitle')}</h2>
      {!d && <p className="muted small" style={{ margin: '6px 0 0' }}>{t('donor.registerLead')}</p>}
      <div className="form-grid" style={{ marginTop: 16 }}>
        <label className="f"><span>{t('donor.name')}</span><input value={f.name} onChange={(e) => set('name', e.target.value)} required /></label>
        <div><span className="flabel">{t('req.sex')}</span>
          <div className="chips">{[['F', 'female'], ['M', 'male'], ['O', 'other']].map(([v, k]) => <button type="button" key={v} className={`chip ${f.sex === v ? 'on' : ''}`} onClick={() => set('sex', v)}>{t(`req.${k}`)}</button>)}</div>
        </div>
        <div className="full"><span className="flabel">{t('group.label')}</span>
          <div className="chips">{BLOOD_GROUPS.map((g) => <button type="button" key={g} className={`chip ${f.bloodGroup === g ? 'on' : ''}`} onClick={() => set('bloodGroup', g)}>{groupLabel(g)}</button>)}</div>
        </div>
        <label className="f"><span>{t('donor.taluk')}</span><select value={f.taluk} onChange={(e) => set('taluk', e.target.value)}>{TALUKS.map((x) => <option key={x}>{x}</option>)}</select></label>
        <div>
          <span className="flabel">&nbsp;</span>
          <button type="button" className="btn ghost" onClick={locate}>{f.location ? `✓ ${t('donor.locationSet')}` : t('donor.useLocation')}</button>
          <div className="muted small" style={{ marginTop: 4 }}>{t('donor.locationHelp')}</div>
        </div>
        <label className="f"><span>{t('donor.lastDonation')}</span><input type="date" max={new Date().toISOString().slice(0, 10)} value={f.lastDonationAt} onChange={(e) => set('lastDonationAt', e.target.value)} /></label>
        <label className="f"><span>{t('donor.joinedVia')}</span><select value={f.joinedVia} onChange={(e) => set('joinedVia', e.target.value)}>{JOIN_SOURCES.filter((s) => s !== 'blood_bank_counter').map((s) => <option key={s} value={s}>{t(`sources.${s}`)}</option>)}</select></label>
        <label className="check full"><input type="checkbox" checked={f.plateletDonor} onChange={(e) => set('plateletDonor', e.target.checked)} />{t('donor.plateletDonor')}</label>
        {f.plateletDonor && <label className="check full"><input type="checkbox" checked={f.dengueStandby} onChange={(e) => set('dengueStandby', e.target.checked)} />{t('donor.dengueStandby')}</label>}
        <label className="check full"><input type="checkbox" checked={f.preScreenOk} onChange={(e) => set('preScreenOk', e.target.checked)} />{t('donor.preScreen')}</label>
        <label className="check full"><input type="checkbox" checked={f.consent} onChange={(e) => set('consent', e.target.checked)} />{t('donor.consent')}</label>
      </div>
      <div style={{ marginTop: 16 }}><ErrorBox error={error} /></div>
      <button className="btn" style={{ marginTop: 12 }} disabled={busy || !f.name || !f.sex || !f.bloodGroup || !f.preScreenOk || !f.consent}>{d ? t('donor.update') : t('donor.register')}</button>
    </form>
  );
}

function OpenAlert({ a, onAnswer }) {
  const { t, i18n } = useTranslation();
  const r = a.request;
  return (
    <div className="card alert-card spread">
      <div>
        <span className="pill p-red">{t('donor.newAlert', { km: a.distanceKm })}</span>
        {r.emergency && <span className="pill p-red" style={{ marginLeft: 6 }}>{t('req.emergency')}</span>}
        <h2 style={{ marginTop: 8 }}>{t('donor.needAt', { group: groupLabel(r.bloodGroup), component: t(`component.${r.component}`), hospital: r.hospital })}</h2>
        <p className="muted small" style={{ marginTop: 4 }}>{t('donor.alertMeta', { date: fmtDateTime(r.deadline, i18n.language), batch: a.batch })}</p>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn green" onClick={() => onAnswer(a.id, 'accept')}>{t('donor.canDonate')}</button>
          <button className="btn ghost" onClick={() => onAnswer(a.id, 'decline')}>{t('donor.notThisTime')}</button>
        </div>
        {r.nextBatchAt && <div className="muted small" style={{ marginTop: 8 }}>{t('donor.nextIn')} <Countdown to={r.nextBatchAt} /></div>}
      </div>
    </div>
  );
}

function AcceptedAlert({ a, onAnswer }) {
  const { t, i18n } = useTranslation();
  const [confirm, setConfirm] = useState(false);
  const r = a.request;
  const backup = a.role === 'backup';
  return (
    <div className="card" style={{ borderColor: backup ? '#d9c8f0' : '#bfe3cd', background: backup ? '#faf7fe' : '#f5fbf7' }}>
      <div className="spread">
        <div>
          <h2>{backup ? t('donor.backupTitle') : t('donor.acceptedTitle')}</h2>
          <p style={{ marginTop: 6 }}>{backup ? t('donor.backupText') : t('donor.goTo', { bank: r.bank?.name, date: fmtDateTime(r.deadline, i18n.language) })}</p>
          <p className="muted small" style={{ marginTop: 4 }}>{r.code} · {groupLabel(r.bloodGroup)} {t(`component.${r.component}`)} · {r.bank?.address}</p>
        </div>
        <div className="row">
          {r.bank?.location && <a className="btn ghost" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${r.bank.location[1]},${r.bank.location[0]}`}>{t('common.directions')}</a>}
          {!confirm && <button className="btn danger" onClick={() => setConfirm(true)}>{t('donor.cantCome')}</button>}
        </div>
      </div>
      {confirm && (
        <div className="notice warn spread" style={{ marginTop: 12 }}>
          <span>{t('donor.confirmCantCome')}</span>
          <span className="row"><button className="btn danger sm" onClick={() => onAnswer(a.id, 'cancel')}>{t('donor.cantCome')}</button><button className="btn ghost sm" onClick={() => setConfirm(false)}>{t('common.close')}</button></span>
        </div>
      )}
    </div>
  );
}

function Dashboard({ user, onEdit }) {
  const { t, i18n } = useTranslation();
  const { update, refresh } = useAuth();
  const [alerts, setAlerts] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const d = user.donor;

  const load = useCallback(() => {
    api.get('/donor/alerts').then((r) => setAlerts(r.data)).catch((e) => setError(errorText(e)));
    api.get('/donor/history').then((r) => setHistory(r.data)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  useLive(['alerts:update'], load);
  useLive(['profile:update'], refresh);

  const answer = async (id, action) => {
    setError('');
    try {
      await api.post(`/alerts/${id}/respond`, { action });
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const setSwitch = async (patch) => {
    const { data } = await api.patch('/me/donor', patch);
    update(data);
  };

  const open = (alerts || []).filter((a) => a.status === 'sent' && ['searching', 'fulfilled'].includes(a.request?.status));
  const mine = (alerts || []).filter((a) => a.status === 'accepted' && (a.arrival === 'expected' || (a.role === 'backup' && !a.arrival)) && ['searching', 'fulfilled'].includes(a.request?.status));

  const next = d.nextEligibleAt ? new Date(d.nextEligibleAt) : null;
  const daysLeft = next ? Math.ceil((next - Date.now()) / 86400000) : 0;
  const gap = user.sex === 'M' ? 90 : 120;
  const verified = d.verification?.status === 'verified';
  const pct = next && daysLeft > 0 ? Math.round(((gap - daysLeft) / gap) * 100) : 100;

  return (
    <>
      <div className="spread">
        <div>
          <h1>{t('donor.hello', { name: user.name?.split(' ')[0] || '' })}</h1>
          <p className="muted" style={{ marginTop: 4 }}>
            {t('donor.id')} #{d.code} · <Group g={d.bloodGroup} /> · {d.taluk} · {user.phoneMasked}{' '}
            {d.verification?.status === 'verified' ? <span className="pill p-ok">✓ {t('verify.badgeVerified')}</span> : <span className="pill p-warn">{t('verify.badgePending')}</span>}
          </p>
        </div>
        <button className="btn ghost sm" onClick={onEdit}>{t('donor.update')}</button>
      </div>
      <ErrorBox error={error} />
      {user.activeRole === 'patient' && <div className="notice blue" style={{ marginTop: 14 }}>{t('donor.switchToPatient')}</div>}
      <Verification donor={d} />

      <div style={{ marginTop: 16 }}>
        {open.map((a) => <OpenAlert key={a.id} a={a} onAnswer={answer} />)}
        {mine.map((a) => <AcceptedAlert key={a.id} a={a} onAnswer={answer} />)}
      </div>

      <div className="kpis">
        <div className="card">
          <span className="muted">{t('donor.available')}</span>
          <div className="row" style={{ marginTop: 10 }}>
            <Toggle on={d.available} onChange={(v) => setSwitch({ available: v })} label={t('donor.available')} />
            <b style={{ color: d.available ? 'var(--ok)' : 'var(--mut)' }}>{d.available ? t('donor.on') : t('donor.off')}</b>
          </div>
          <p className="muted small" style={{ marginTop: 8 }}>{t('donor.availableHelp')}</p>
        </div>
        <div className="card"><span className="muted">{t('donor.donations')}</span><b className="big">{history.length}</b></div>
        <div className="card"><span className="muted">{t('donor.lastDonationCard')}</span><b className="big" style={{ fontSize: 20 }}>{fmtDate(d.lastDonationAt, i18n.language)}</b></div>
        <div className="card">
          <span className="muted">{t('donor.responseRate')}</span>
          <b className="big">{d.alertsSent ? Math.round((d.alertsAnswered / d.alertsSent) * 100) + '%' : '–'}</b>
          <span className="muted small">{t('donor.answered', { a: d.alertsAnswered || 0, s: d.alertsSent || 0 })}</span>
        </div>
      </div>

      <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(300px,1fr))', marginTop: 16 }}>
        <div className="card row" style={{ marginTop: 0, alignItems: 'center', flexWrap: 'nowrap' }}>
          {/* Not checked by a blood bank yet: never say "you can donate now" */}
          <div className="ringprog" style={{ background: verified ? `conic-gradient(var(--ok) 0 ${pct}%, #eee ${pct}% 100%)` : '#f1dfa9' }}>
            <div><b style={{ fontSize: 26, color: !verified ? 'var(--warn)' : daysLeft > 0 ? 'var(--ink)' : 'var(--ok)' }}>{!verified ? '!' : daysLeft > 0 ? daysLeft : '✓'}</b></div>
          </div>
          <div>
            {!verified ? (
              <>
                <h3 style={{ color: 'var(--warn)' }}>{t('donor.checkupFirst')}</h3>
                <p className="muted small" style={{ marginTop: 4 }}>{t('donor.checkupFirstText')}</p>
              </>
            ) : daysLeft > 0 ? (
              <>
                <h3>{t('donor.eligibleOn')}</h3>
                <p style={{ fontSize: 20, fontWeight: 800, color: 'var(--maroon)', marginTop: 4 }}>{fmtDate(next, i18n.language)}</p>
                <p className="muted small" style={{ marginTop: 4 }}>{t('donor.daysToGo', { n: daysLeft })}</p>
                {d.plateletDonor && d.nextPlateletEligibleAt && new Date(d.nextPlateletEligibleAt) < next && (
                  <p className="muted small" style={{ marginTop: 4 }}>{t('donor.plateletSooner', { date: fmtDate(d.nextPlateletEligibleAt, i18n.language) })}</p>
                )}
              </>
            ) : (
              <h3 style={{ color: 'var(--ok)' }}>{t('donor.eligibleNow')}</h3>
            )}
          </div>
        </div>

        <div className="card" style={{ marginTop: 0 }}>
          <h3>{t('donor.helped')} ❤️</h3>
          {history.length === 0 ? <p className="muted small" style={{ marginTop: 10 }}>{t('donor.noDonations')}</p> : (
            <table style={{ marginTop: 10 }}>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}><td>{fmtDate(h.donatedAt, i18n.language)}</td><td>{h.bank}</td><td><span className={`pill ${h.used ? 'p-ok' : 'p-blue'}`}>{h.used ? t('donor.used') : t('donor.inStock')}</span></td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card" style={{ marginTop: 0 }}>
          <h3>{t('donor.commitments')}</h3>
          {d.plateletDonor && (
            <div className="notice warn row" style={{ marginTop: 10, flexWrap: 'nowrap' }}>
              <Toggle on={d.dengueStandby} onChange={(v) => setSwitch({ dengueStandby: v })} label={t('donor.standby')} />
              <span>{t('donor.standby')}</span>
            </div>
          )}
          <div className="notice" style={{ marginTop: 10, background: '#f4f0fa' }}>
            <span className="pill p-purple">{t('donor.thal')}</span>
            <p className="small" style={{ marginTop: 6 }}>{t('donor.thalSoon')}</p>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 18 }}><PulseCheck /></div>

      <h2 style={{ marginTop: 26 }}>{t('donor.recentAlerts')}</h2>
      {!alerts ? <Loading /> : alerts.length === 0 ? <p className="muted" style={{ marginTop: 8 }}>{t('donor.noAlerts')}</p> : (
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>{t('staff.request')}</th><th>{t('group.label')}</th><th>{t('dir.hospital')}</th><th className="num">{t('track.distance')}</th><th>{t('track.status')}</th></tr></thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.id}>
                  <td><span className="code">{a.request?.code}</span><div className="muted small">{fmtDateTime(a.createdAt, i18n.language)}</div></td>
                  <td><Group g={a.request?.bloodGroup} /> <span className="small">{t(`component.${a.request?.component}`)}</span></td>
                  <td>{a.request?.hospital}</td>
                  <td className="num">{a.distanceKm} km</td>
                  <td><AlertPill a={a} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function Donate() {
  const { user, loading, update } = useAuth();
  const [editing, setEditing] = useState(false);
  if (loading) return <Loading />;
  return (
    <div className="wrap">
      {!user ? (
        <div style={{ display: 'flex', justifyContent: 'center' }}><LoginBox /></div>
      ) : !user.donor || editing ? (
        <RegisterForm user={user} onDone={(u) => { update(u); setEditing(false); }} />
      ) : (
        <Dashboard user={user} onEdit={() => setEditing(true)} />
      )}
    </div>
  );
}
