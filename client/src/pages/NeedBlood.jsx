import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { useAuth } from '../auth';
import { useLive } from '../socket';
import { BLOOD_GROUPS, COMPONENTS, groupLabel, fmtDateTime, toLocalInput } from '../constants';
import LoginBox from '../components/LoginBox';
import SlipScan from '../components/SlipScan';
import { ErrorBox, Group, Loading, StatusPill, Toggle } from '../components/Bits';

const RARE = ['O-', 'AB-', 'Oh'];
const REASONS = ['Surgery', 'Accident / trauma', 'Delivery / pregnancy', 'Dengue · low platelets', 'Thalassaemia', 'Cancer treatment', 'Anaemia', 'Other'];

function newForm() {
  return {
    patient: { name: '', age: '', sex: 'F', ward: '' },
    relation: '',
    bloodBank: '',
    bloodGroup: '',
    component: 'packed_red_cells',
    units: 1,
    deadline: toLocalInput(Date.now() + 12 * 3600 * 1000),
    emergency: false,
    reason: '',
  };
}

function RequestForm({ onCreated }) {
  const { t, i18n } = useTranslation();
  const [banks, setBanks] = useState([]);
  const [f, setF] = useState(newForm);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ai, setAi] = useState(new Set()); // fields filled from the slip photo

  // Fill the form from the slip photo; the person checks every field before submitting
  const fromSlip = (x) => {
    setF((cur) => ({
      ...cur,
      patient: { ...cur.patient, ...(x.patientName && { name: x.patientName }), ...(x.age != null && { age: String(x.age) }), ...(x.sex && { sex: x.sex }), ...(x.ward && { ward: x.ward }) },
      ...(x.bloodBank && { bloodBank: x.bloodBank }),
      ...(x.bloodGroup && { bloodGroup: x.bloodGroup }),
      ...(x.component && { component: x.component }),
      ...(x.units && { units: x.units }),
      ...(x.deadline && { deadline: toLocalInput(new Date(x.deadline).getTime()) }),
      ...(x.reason && { reason: x.reason }),
      ...(x.emergency && { emergency: true }),
    }));
    setAi(new Set(Object.keys(x)));
  };
  const mark = (k) => (ai.has(k) ? 'ai-filled' : '');
  const unmark = (k) => ai.has(k) && setAi((s) => { const n = new Set(s); n.delete(k); return n; });

  useEffect(() => {
    api.get('/bloodbanks').then((r) => setBanks(r.data));
  }, []);

  const set = (k, v) => { unmark(k); setF((x) => ({ ...x, [k]: v })); };
  const setP = (k, v) => { unmark({ name: 'patientName' }[k] || k); setF((x) => ({ ...x, patient: { ...x.patient, [k]: v } })); };
  const bank = banks.find((b) => b.id === f.bloodBank);

  const step1ok = f.patient.name.trim().length >= 2 && f.patient.age !== '' && f.patient.sex;
  const step2ok = f.bloodBank && f.bloodGroup && f.component && f.units >= 1 && f.deadline;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const body = {
        ...f,
        relation: f.relation || 'self',
        patient: { ...f.patient, age: Number(f.patient.age) },
        units: Number(f.units),
        deadline: new Date(f.deadline).toISOString(),
      };
      const { data } = await api.post('/requests', body);
      onCreated(data);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const steps = [t('req.step1'), t('req.step2'), t('req.step3')];
  return (
    <div>
      <div className="stepper">
        {steps.map((s, i) => (
          <div key={s} className={i + 1 < step ? 'done' : i + 1 === step ? 'cur' : ''}><i>{i + 1 < step ? '✓' : i + 1}</i>{s}</div>
        ))}
      </div>
      <div className="card">
        {step === 1 && <SlipScan onRead={fromSlip} />}
        {step === 1 && (
          <div className="form-grid">
            <label className={`f full ${mark('patientName')}`}><span>{t('req.patientName')}</span><input value={f.patient.name} onChange={(e) => setP('name', e.target.value)} autoFocus /></label>
            <label className={`f ${mark('age')}`}><span>{t('req.age')}</span><input type="number" min="0" max="120" value={f.patient.age} onChange={(e) => setP('age', e.target.value)} /></label>
            <div className={mark('sex')}><span className="flabel">{t('req.sex')}</span>
              <div className="chips">{[['F', 'female'], ['M', 'male'], ['O', 'other']].map(([v, k]) => <button type="button" key={v} className={`chip ${f.patient.sex === v ? 'on' : ''}`} onClick={() => setP('sex', v)}>{t(`req.${k}`)}</button>)}</div>
            </div>
            <label className="f"><span>{t('req.relation')}</span><input value={f.relation} onChange={(e) => set('relation', e.target.value)} placeholder="Son / daughter / spouse / self" /></label>
            <label className={`f ${mark('ward')}`}><span>{t('req.ward')}</span><input value={f.patient.ward} onChange={(e) => setP('ward', e.target.value)} /></label>
          </div>
        )}

        {step === 2 && (
          <div className="form-grid">
            {ai.size > 0 && <p className="full notice ai small">✨ {t('scan.checkAll')}</p>}
            <label className={`f full ${mark('bloodBank')}`}><span>{t('req.hospital')}</span>
              <select value={f.bloodBank} onChange={(e) => set('bloodBank', e.target.value)}>
                <option value="">{t('req.chooseHospital')}</option>
                {banks.map((b) => <option key={b.id} value={b.id}>{b.hospitalName}</option>)}
              </select>
              <small className="muted">{t('req.hospitalHelp')}</small>
            </label>
            <div className={`full ${mark('bloodGroup')}`}><span className="flabel">{t('group.label')}</span>
              <div className="chips">{BLOOD_GROUPS.map((g) => <button type="button" key={g} className={`chip ${f.bloodGroup === g ? 'on' : ''}`} onClick={() => set('bloodGroup', g)}>{groupLabel(g)}</button>)}</div>
              {RARE.includes(f.bloodGroup) && <p className="notice blue small" style={{ marginTop: 8 }}>{f.bloodGroup === 'Oh' ? t('req.bombay') + ' ' : ''}{t('req.rare')}</p>}
            </div>
            <div className={`full ${mark('component')}`}><span className="flabel">{t('component.label')}</span>
              <div className="chips">{COMPONENTS.map((c) => <button type="button" key={c} className={`chip ${f.component === c ? 'on' : ''}`} onClick={() => set('component', c)}>{t(`component.${c}`)}</button>)}</div>
            </div>
            <label className={`f ${mark('units')}`}><span>{t('req.unitsNeeded')}</span><input type="number" min="1" max="10" value={f.units} onChange={(e) => set('units', e.target.value)} /></label>
            <div className={`f ${mark('deadline')}`}>
              <span className="flabel">{t('req.deadline')}</span>
              <input type="datetime-local" aria-label={t('req.deadline')} min={toLocalInput(Date.now() + 30 * 60000)} value={f.deadline} onChange={(e) => set('deadline', e.target.value)} />
              <div className="chips" style={{ marginTop: 8 }}>
                {[3, 6, 12, 24, 48].map((h) => (
                  <button type="button" key={h} className="chip" style={{ padding: '5px 10px', minHeight: 32, fontSize: 13 }} onClick={() => set('deadline', toLocalInput(Date.now() + h * 3600000))}>
                    {t('req.inHours', { n: h })}
                  </button>
                ))}
              </div>
              {f.deadline && (
                <div className="small" style={{ marginTop: 6, color: new Date(f.deadline) < Date.now() + 30 * 60000 ? 'var(--red-d)' : 'var(--ok)' }}>
                  {new Date(f.deadline).toLocaleString(i18n.language === 'kn' ? 'kn-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}
                  {new Date(f.deadline) < Date.now() + 30 * 60000 ? ` · ${t('req.tooSoon')}` : ''}
                </div>
              )}
            </div>
            <label className={`f ${mark('reason')}`}><span>{t('req.reason')}</span>
              <select value={f.reason} onChange={(e) => set('reason', e.target.value)}><option value="">–</option>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
            </label>
            <div className="full notice warn row" style={{ flexWrap: 'nowrap' }}>
              <Toggle on={f.emergency} onChange={(v) => set('emergency', v)} label={t('req.emergency')} />
              <span><b>{t('req.emergency')}?</b> {t('req.emergencyHelp')}</span>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="stack-sm">
            <p className="notice warn small">{t('req.reviewText')}</p>
            <table>
              <tbody>
                <tr><td className="muted">{t('req.patientName')}</td><td>{f.patient.name} · {f.patient.age} · {t(`req.${{ F: 'female', M: 'male', O: 'other' }[f.patient.sex]}`)}</td></tr>
                <tr><td className="muted">{t('dir.hospital')}</td><td>{bank?.hospitalName}</td></tr>
                <tr><td className="muted">{t('staff.requested')}</td><td><Group g={f.bloodGroup} /> {t(`component.${f.component}`)} × {f.units}</td></tr>
                <tr><td className="muted">{t('req.deadline')}</td><td>{fmtDateTime(f.deadline, i18n.language)} {f.emergency && <span className="pill p-red">{t('req.emergency')}</span>}</td></tr>
              </tbody>
            </table>
          </div>
        )}

        <ErrorBox error={error} />
        <div className="spread" style={{ marginTop: 20 }}>
          {step > 1 ? <button className="btn ghost" onClick={() => setStep(step - 1)}>‹ {t('common.back')}</button> : <span />}
          {step < 3 ? (
            <button className="btn" disabled={step === 1 ? !step1ok : !step2ok} onClick={() => setStep(step + 1)}>{t('common.continue')} ›</button>
          ) : (
            <button className="btn" disabled={busy} onClick={submit}>{t('req.submit')}</button>
          )}
        </div>
      </div>
    </div>
  );
}

function MyRequests() {
  const { t, i18n } = useTranslation();
  const [rows, setRows] = useState(null);
  const load = useCallback(() => api.get('/requests/mine').then((r) => setRows(r.data)).catch(() => setRows([])), []);
  useEffect(() => { load(); }, [load]);
  useLive(['myrequests:update'], load);
  if (!rows) return <Loading />;
  if (!rows.length) return <p className="muted">{t('req.noneYet')}</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>{t('staff.request')}</th><th>{t('group.label')}</th><th>{t('dir.hospital')}</th><th>{t('req.deadline')}</th><th>{t('track.status')}</th><th></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="code">{r.code}</td>
              <td><Group g={r.bloodGroup} /> <span className="small">{t(`component.${r.component}`)} × {r.units}</span></td>
              <td>{r.bank?.hospitalName}</td>
              <td>{fmtDateTime(r.deadline, i18n.language)}</td>
              <td><StatusPill status={r.status} /></td>
              <td><Link className="btn ghost sm" to={`/requests/${r.id}`}>→</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function NeedBlood() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  if (loading) return <Loading />;

  return (
    <div className="wrap">
      <div className="crumb">{t('nav.needBlood')} › {t('req.newRequest')}</div>
      <h1>{t('req.title')}</h1>
      <div className="grid2" style={{ marginTop: 6 }}>
        <div>{user ? <RequestForm onCreated={(r) => navigate(`/requests/${r.id}`)} /> : <div style={{ marginTop: 16 }}><LoginBox /></div>}</div>
        <div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3>{t('req.nextTitle')}</h3>
            <ol className="small" style={{ paddingLeft: 18, margin: '10px 0 0', lineHeight: 1.7 }}>
              {[1, 2, 3, 4].map((n) => <li key={n}>{t(`req.next${n}`)}</li>)}
            </ol>
          </div>
          <div className="card" style={{ background: 'var(--red-l)', borderColor: '#f6c9ce' }}>
            <h3 style={{ color: 'var(--red-d)' }}>{t('req.privacyTitle')}</h3>
            <p className="small" style={{ marginTop: 6 }}>{t('req.privacyText')}</p>
          </div>
        </div>
      </div>
      {user && (
        <section style={{ marginTop: 28 }}>
          <h2 style={{ marginBottom: 10 }}>{t('req.mine')}</h2>
          <MyRequests />
        </section>
      )}
    </div>
  );
}
