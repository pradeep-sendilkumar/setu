// Staff page: today's donor check-ups, verifying donors, and registering walk-in donors.
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { BLOOD_GROUPS, TALUKS, groupLabel, fmtTime, fmtDateTime, toLocalInput } from '../constants';
import { ErrorBox, Group, Loading } from './Bits';
import { OtpModeChoice } from './LoginBox';

const inDays = (n) => toLocalInput(Date.now() + n * 86400000).slice(0, 10);

/** Tested group + fit / not fit (reason, re-check date). */
function ResultFields({ value, onChange, selfReported }) {
  const { t } = useTranslation();
  const set = (k, v) => onChange({ ...value, [k]: v });
  return (
    <div className="stack-sm">
      {selfReported && <p className="small muted">{t('staffx.selfReported')}: <Group g={selfReported} /></p>}
      <div><span className="flabel">{t('staffx.testedGroup')}</span>
        <div className="chips">{BLOOD_GROUPS.map((g) => <button type="button" key={g} className={`chip ${value.testedGroup === g ? 'on' : ''}`} onClick={() => set('testedGroup', g)}>{groupLabel(g)}</button>)}</div>
      </div>
      <div className="chips">
        <button type="button" className={`chip ${value.fit ? 'on' : ''}`} onClick={() => set('fit', true)}>✓ {t('staffx.fit')}</button>
        <button type="button" className={`chip ${value.fit === false ? 'on' : ''}`} onClick={() => set('fit', false)}>{t('staffx.notFit')}</button>
      </div>
      {value.fit === false && (
        <div className="form-grid">
          <label className="f"><span>{t('staffx.reason')}</span><input value={value.reason || ''} onChange={(e) => set('reason', e.target.value)} /></label>
          <label className="f"><span>{t('staffx.recheck')}</span><input type="date" min={inDays(1)} value={value.recheckAt || ''} onChange={(e) => set('recheckAt', e.target.value)} /></label>
        </div>
      )}
    </div>
  );
}

const emptyResult = (g) => ({ testedGroup: g || '', fit: null, reason: '', recheckAt: '' });
const resultBody = (r) => ({ testedGroup: r.testedGroup, fit: r.fit, ...(r.fit ? {} : { reason: r.reason, recheckAt: r.recheckAt }) });
const resultReady = (r) => r.testedGroup && (r.fit === true || (r.fit === false && r.reason?.trim().length >= 3 && r.recheckAt));

function VerifyDonor({ donor, onSaved }) {
  const { t } = useTranslation();
  const [result, setResult] = useState(emptyResult(donor.verification?.selfReportedGroup || donor.bloodGroup));
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try {
      const { data } = await api.post(`/staff/donors/${donor.id}/verify`, resultBody(result));
      setMsg(data.changedGroup ? t('staffx.groupChanged', { from: groupLabel(data.changedGroup.from), to: groupLabel(data.changedGroup.to) }) : '');
      onSaved?.(data.donor);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3>{t('staffx.verifyTitle')}: #{donor.code} · {donor.name}</h3>
      <p className="muted small" style={{ margin: '4px 0 10px' }}>{donor.phone} · {donor.taluk}</p>
      <ResultFields value={result} onChange={setResult} selfReported={donor.verification?.selfReportedGroup || donor.bloodGroup} />
      <ErrorBox error={error} />
      {msg && <div className="notice warn small" style={{ marginTop: 8 }}>{msg}</div>}
      <button className="btn green" style={{ marginTop: 12 }} disabled={!resultReady(result)} onClick={save}>{t('staffx.saveResult')}</button>
    </div>
  );
}

function WalkIn({ phone: initialPhone }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ phone: initialPhone || '', name: '', sex: 'M', taluk: 'Mandya', lang: 'kn', consent: false });
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [result, setResult] = useState(emptyResult(''));
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');
  const [otpOpts, setOtpOpts] = useState({ demo: true, real: false });
  const [mode, setMode] = useState('demo');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    api.get('/auth/otp/options').then((r) => { setOtpOpts(r.data); setMode(r.data.demo ? 'demo' : 'real'); }).catch(() => {});
  }, []);

  const sendOtp = async () => {
    setError('');
    try {
      const { data } = await api.post('/staff/donors/walkin/otp', { phone: f.phone, mode });
      setSent(data);
      if (data.demoCode) setCode(data.demoCode);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const register = async () => {
    setError('');
    try {
      const { data } = await api.post('/staff/donors/walkin', { ...f, code, ...resultBody(result) });
      setDone(data);
    } catch (e) {
      setError(errorText(e));
    }
  };
  if (done) return <div className="notice ok" style={{ marginTop: 12 }}>✓ {t('staffx.registered', { code: done.donor.code })} · <Group g={done.donor.bloodGroup} /> · {t(`verify.${done.donor.verification.status === 'verified' ? 'badgeVerified' : 'notEligibleTitle'}`)}</div>;

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h3>{t('staffx.walkinTitle')}</h3>
      <p className="muted small" style={{ margin: '4px 0 12px' }}>{t('staffx.walkinHelp')}</p>
      <div className="form-grid">
        <label className="f"><span>{t('login.phone')}</span><input type="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} disabled={!!sent} /></label>
        <div><span className="flabel">&nbsp;</span><button className="btn ghost" onClick={sendOtp} disabled={f.phone.replace(/\D/g, '').length < 10}>{t('staffx.sendOtp')}</button></div>
      </div>
      {!sent && otpOpts.demo && otpOpts.real && <div style={{ marginTop: 10 }}><OtpModeChoice mode={mode} setMode={setMode} /></div>}
      {sent && (
        <div className="stack-sm" style={{ marginTop: 12 }}>
          {sent.demoCode && <div className="notice warn small">{t('login.demoCode', { code: sent.demoCode })}</div>}
          <div className="form-grid">
            <label className="f"><span>{t('staffx.donorOtp')}</span><input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
            <label className="f"><span>{t('donor.name')}</span><input value={f.name} onChange={(e) => set('name', e.target.value)} /></label>
            <div><span className="flabel">{t('req.sex')}</span>
              <div className="chips">{[['F', 'female'], ['M', 'male'], ['O', 'other']].map(([v, k]) => <button type="button" key={v} className={`chip ${f.sex === v ? 'on' : ''}`} onClick={() => set('sex', v)}>{t(`req.${k}`)}</button>)}</div>
            </div>
            <label className="f"><span>{t('donor.taluk')}</span><select value={f.taluk} onChange={(e) => set('taluk', e.target.value)}>{TALUKS.map((x) => <option key={x}>{x}</option>)}</select></label>
            <label className="f"><span>Language / ಭಾಷೆ</span><select value={f.lang} onChange={(e) => set('lang', e.target.value)}><option value="kn">ಕನ್ನಡ</option><option value="en">English</option></select></label>
          </div>
          <ResultFields value={result} onChange={setResult} />
          <label className="check"><input type="checkbox" checked={f.consent} onChange={(e) => set('consent', e.target.checked)} />{t('staffx.consent')}</label>
          <button className="btn green" disabled={code.length !== 6 || f.name.trim().length < 2 || !f.consent || !resultReady(result)} onClick={register}>{t('staffx.registerVerify')}</button>
        </div>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

export default function StaffDonors() {
  const { t, i18n } = useTranslation();
  const [date, setDate] = useState(''); // '' = all upcoming check-ups
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const [phone, setPhone] = useState('');
  const [lookup, setLookup] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api.get('/staff/checkups', { params: { date: date || 'upcoming' } }).then((r) => setData(r.data)).catch((e) => setError(errorText(e))), [date]);
  useEffect(() => { load(); }, [load]);

  const find = async (e) => {
    e.preventDefault();
    setError('');
    setLookup(null);
    try {
      const { data } = await api.get('/staff/donors/lookup', { params: { phone } });
      setLookup(data);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,1fr)', alignItems: 'start' }}>
      <div>
        <div className="spread">
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <button className={`chip ${!date ? 'on' : ''}`} onClick={() => setDate('')}>{t('staffx.upcoming')}</button>
            <label className="f" style={{ width: 190 }}><span>{t('staffx.date')}</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          </div>
          {data && <span className="pill p-warn">{t('staffx.pendingCount', { n: data.pending })}</span>}
        </div>
        {!data ? <Loading /> : data.rows.length === 0 ? <div className="card empty">{t('staffx.noCheckups')}</div> : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead><tr><th>{t('staff.slot')}</th><th>{t('track.donor')}</th><th>{t('staffx.selfReported')}</th><th></th></tr></thead>
              <tbody>
                {data.rows.map((d) => (
                  <tr key={d.id} className={`click ${selected?.id === d.id ? 'sel' : ''}`} onClick={() => setSelected(d)}>
                    <td style={{ whiteSpace: 'nowrap' }}>{date ? fmtTime(d.verification.appointmentAt, i18n.language) : fmtDateTime(d.verification.appointmentAt, i18n.language)}</td>
                    <td>#{d.code} · {d.name}<div className="muted small">{d.phone} · {d.taluk}</div></td>
                    <td><Group g={d.verification.selfReportedGroup || d.bloodGroup} /></td>
                    <td>{d.verification.status === 'verified' ? <span className="pill p-ok">{t('staffx.verified')}</span> : <button className="btn sm">{t('staffx.verifyTitle')}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {selected && <VerifyDonor key={selected.id} donor={selected} onSaved={() => load()} />}
      </div>

      <div>
        <form className="card" style={{ marginTop: 0 }} onSubmit={find}>
          <h3>{t('staffx.lookupTitle')}</h3>
          <div className="row" style={{ marginTop: 10, flexWrap: 'nowrap' }}>
            <input type="tel" placeholder="98XXX XXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button className="btn" disabled={phone.replace(/\D/g, '').length < 10}>{t('staffx.lookup')}</button>
          </div>
        </form>
        <ErrorBox error={error} />
        {lookup && lookup.found && lookup.isDonor && (
          lookup.donor.verification.status === 'verified'
            ? <div className="notice ok" style={{ marginTop: 12 }}>#{lookup.donor.code} · {lookup.donor.name} · <Group g={lookup.donor.bloodGroup} /> · ✓ {t('staffx.verified')}</div>
            : <VerifyDonor key={lookup.donor.id} donor={lookup.donor} onSaved={(d) => setLookup({ ...lookup, donor: d })} />
        )}
        {lookup && (!lookup.found || !lookup.isDonor) && (
          <>
            <div className="notice blue small" style={{ marginTop: 12 }}>{lookup.found ? t('staffx.notDonor') : t('staffx.notFound')}</div>
            <WalkIn key={phone} phone={phone} />
          </>
        )}
        {!lookup && <WalkIn />}
      </div>
    </div>
  );
}
