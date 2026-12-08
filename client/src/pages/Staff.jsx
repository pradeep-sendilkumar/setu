import { Fragment, useCallback, useEffect, useState } from 'react';
import { MapContainer, TileLayer, Polyline, CircleMarker } from 'react-leaflet';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { useAuth } from '../auth';
import { useLive } from '../socket';
import { BLOOD_GROUPS, COMPONENTS, groupLabel, fmtDateTime, fmtTime, timeAgo, timeLeft } from '../constants';
import Logo from '../components/Logo';
import LoginBox from '../components/LoginBox';
import { LangSwitch } from '../components/Layout';
import { AlertPill, ErrorBox, Group, Loading, StatusPill } from '../components/Bits';
import StaffDonors from '../components/StaffDonors';

const RARE = ['O-', 'AB-', 'Oh'];

function RequestDetail({ id, bank, onChanged }) {
  const { t, i18n } = useTranslation();
  const [r, setR] = useState(null);
  const [checks, setChecks] = useState([]);
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [alertMode, setAlertMode] = useState('demo');
  const [realOpt, setRealOpt] = useState({ enabled: false });
  useEffect(() => { api.get('/staff/alert-options').then((x) => setRealOpt(x.data)).catch(() => {}); }, []);

  const load = useCallback(() => api.get(`/requests/${id}`).then((res) => setR(res.data)).catch((e) => setError(errorText(e))), [id]);
  useEffect(() => { setChecks([]); setRejecting(false); setError(''); setAlertMode('demo'); load(); }, [load]);
  useLive(['request:update'], load, id);

  const post = async (path, body) => {
    setBusy(true);
    setError('');
    try {
      await api.post(path, body);
      await load();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (!r) return <div className="card"><Loading /></div>;
  const inStock = bank?.stock?.filter((s) => s.group === r.bloodGroup && s.component === r.component).reduce((n, s) => n + s.units, 0);
  const CHECKS = [t('staff.check1'), t('staff.check2'), t('staff.check3')];
  const toggleCheck = (c) => setChecks((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]));

  return (
    <div className="card" style={{ marginTop: 0 }}>
      <div className="spread">
        <h2>{r.code}</h2>
        <span className="row">
          {RARE.includes(r.bloodGroup) && <span className="pill p-red">{t('req.rare').split(':')[0]}</span>}
          {r.alertMode === 'real' && <span className="pill p-blue">📲 {t('alertMode.realShort')}</span>}
          {r.transfusion?.given ? <span className="pill p-ok">✓ {t('alertMode.given')}</span> : <StatusPill status={r.status} />}
        </span>
      </div>
      <table style={{ marginTop: 12 }}>
        <tbody>
          <tr><td className="muted">{t('staff.patient')}</td><td>{r.patient.name} · {r.patient.age} · {r.patient.sex} {r.patient.ward && `· ${r.patient.ward}`}</td></tr>
          <tr><td className="muted">{t('staff.raisedBy')}</td><td>{r.raisedBy?.name || '–'} ({r.relation}) · {r.raisedBy?.phone}</td></tr>
          <tr><td className="muted">{t('staff.requested')}</td><td><Group g={r.bloodGroup} /> {t(`component.${r.component}`)} × {r.units} + {r.backups} backup</td></tr>
          {r.reason && <tr><td className="muted">{t('req.reason')}</td><td>{r.reason}</td></tr>}
          <tr><td className="muted">{t('req.deadline')}</td><td>{fmtDateTime(r.deadline, i18n.language)} ({timeLeft(r.deadline, t)}) {r.emergency && <span className="pill p-red">{t('req.emergency')}</span>}</td></tr>
          <tr><td className="muted">{t('staff.inStockHere')}</td><td><b style={{ color: inStock ? 'var(--ok)' : 'var(--red-d)' }}>{inStock ?? '–'} {t('common.units')}</b></td></tr>
        </tbody>
      </table>

      {r.status === 'pending_verification' && (
        <>
          <h3 style={{ marginTop: 16 }}>{t('staff.offlineCheck')}</h3>
          <div className="stack-sm" style={{ marginTop: 8 }}>
            {CHECKS.map((c) => <label className="check" key={c}><input type="checkbox" checked={checks.includes(c)} onChange={() => toggleCheck(c)} />{c}</label>)}
          </div>
          {rejecting ? (
            <div className="stack-sm" style={{ marginTop: 14 }}>
              <label className="f"><span>{t('staff.rejectReason')}</span><input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></label>
              <div className="row">
                <button className="btn danger" disabled={busy || reason.trim().length < 3} onClick={() => post(`/staff/requests/${id}/reject`, { reason })}>{t('staff.reject')}</button>
                <button className="btn ghost" onClick={() => setRejecting(false)}>{t('common.cancel')}</button>
              </div>
              <p className="muted small">{t('staff.rejectHelp')}</p>
            </div>
          ) : (
            <>
            <div style={{ marginTop: 16 }}>
              <span className="flabel">{t('alertMode.label')}</span>
              <div className="chips">
                <button type="button" className={`chip ${alertMode === 'demo' ? 'on' : ''}`} onClick={() => setAlertMode('demo')}>{t('alertMode.demo')}</button>
                <button type="button" className={`chip ${alertMode === 'real' ? 'on' : ''}`} disabled={!realOpt.enabled} onClick={() => setAlertMode('real')}>📲 {t('alertMode.real')}</button>
              </div>
              <p className="muted small" style={{ marginTop: 4 }}>
                {!realOpt.enabled ? t('alertMode.off') : alertMode === 'real' ? t('alertMode.realHelp', { linked: realOpt.linked, numbers: realOpt.numbers }) : t('alertMode.demoHelp')}
              </p>
            </div>
            <div className="row" style={{ marginTop: 16 }}>
              <button className="btn green" disabled={busy || checks.length < 2} onClick={() => post(`/staff/requests/${id}/verify`, { checks, alertMode })}>{t('staff.verifyStart')}</button>
              <button className="btn danger" onClick={() => setRejecting(true)}>{t('staff.reject')}</button>
            </div>
            </>
          )}
        </>
      )}

      {['searching', 'fulfilled'].includes(r.status) && (
        <>
          <div className="spread small" style={{ margin: '16px 0 6px' }}>
            <span>{t('track.accepted')}</span>
            <b>{r.acceptedCount} / {r.needed}</b>
          </div>
          <div className="prog"><div style={{ width: `${Math.min(100, (r.acceptedCount / r.needed) * 100)}%` }} /></div>
          <div className="row" style={{ marginTop: 14 }}>
            {r.status === 'searching' && !r.search?.exhausted && <button className="btn ghost sm" disabled={busy} onClick={() => post(`/staff/requests/${id}/next-batch`)}>{t('staff.nextBatchNow')}</button>}
            <button className="btn ghost sm" disabled={busy} onClick={() => post(`/staff/requests/${id}/close`)}>{t('staff.closeReq')}</button>
          </div>
          <div className="table-wrap" style={{ marginTop: 12, maxHeight: 260, overflowY: 'auto' }}>
            <table>
              <thead><tr><th>{t('track.donor')}</th><th>Ring</th><th className="num">km</th><th>{t('track.status')}</th><th>{t('staffx.call')}</th></tr></thead>
              <tbody>
                {r.alerts.map((a) => (
                  <tr key={a.id}>
                    <td>#{a.donorCode} · {a.donorName} <div className="muted small">{a.donorPhone}</div>{a.unverifiedDonor && <span className="pill p-warn">{t('staffx.unverified')}</span>}</td>
                    <td>{a.ring + 1} · b{a.batch}</td><td className="num">{a.distanceKm}</td><td><AlertPill a={a} /></td>
                    <td className="small">{a.call && t(`call.${a.call}`) ? `📞 ${t(`call.${a.call}`)}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {r.transfusion?.awaiting && !r.transfusion?.given && (
        <div className="notice ok" style={{ marginTop: 16 }}>
          <b>{t('alertMode.donatedTitle')}</b>
          <p className="small" style={{ margin: '4px 0 10px' }}>{t('alertMode.donatedHelp')}</p>
          <button className="btn green" disabled={busy} onClick={() => post(`/staff/requests/${id}/transfused`, {})}>✓ {t('alertMode.giveBtn')}</button>
        </div>
      )}
      {r.transfusion?.given && <div className="notice ok small" style={{ marginTop: 16 }}>✓ {t('alertMode.givenAt', { at: fmtDateTime(r.transfusion.at, i18n.language) })}</div>}

      <ErrorBox error={error} />
      <h3 style={{ marginTop: 16 }}>{t('track.timeline')}</h3>
      <ul className="tl">
        {r.timeline.slice(-6).map((e, i) => <li key={i}>{e.text}<time>{fmtTime(e.at, i18n.language)}</time></li>)}
      </ul>
    </div>
  );
}

function RequestsView({ view, bank, onCounts }) {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(null);
  const load = useCallback(() => api.get('/staff/requests', { params: { view } }).then((r) => { setData(r.data); onCounts(r.data.counts); }), [view, onCounts]);
  useEffect(() => { setSelected(null); setData(null); load(); }, [load]);
  useLive(['bank:update'], load);

  useEffect(() => {
    if (data && !selected && data.rows[0]) setSelected(data.rows[0].id);
  }, [data, selected]);

  if (!data) return <Loading />;
  if (!data.rows.length) return <div className="card empty">{t('staff.none')}</div>;
  return (
    <div className="grid2" style={{ gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1fr)', alignItems: 'start' }}>
      <div className="table-wrap">
        <table>
          <thead><tr><th>{t('staff.request')}</th><th>{t('group.label')}</th><th>{t('component.label')}</th><th>{t('staff.ward')}</th><th>{t('req.deadline')}</th><th>{view === 'pending' ? t('staff.waiting') : t('track.status')}</th></tr></thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.id} className={`click ${selected === r.id ? 'sel' : ''}`} onClick={() => setSelected(r.id)}>
                <td className="code">{r.code}</td>
                <td><Group g={r.bloodGroup} /></td>
                <td>{t(`component.${r.component}`)} × {r.units}</td>
                <td className="small">{r.patient.ward || '–'}</td>
                <td>{r.emergency ? <span className="pill p-red">{timeLeft(r.deadline, t)}</span> : timeLeft(r.deadline, t)}</td>
                <td>{view === 'pending' ? timeAgo(r.createdAt, t) : <StatusPill status={r.status} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected && <RequestDetail id={selected} bank={bank} onChanged={load} />}
    </div>
  );
}

const ETA_KEY = 'raktsetu_eta_mode';

/** Road route from the donor's registered area to the blood bank (OpenStreetMap). */
function RouteMap({ a }) {
  if (!a.from || !a.to) return null;
  const line = a.eta?.line?.length ? a.eta.line : [a.from, a.to];
  const bounds = [a.from, a.to];
  return (
    <div style={{ height: 260, borderRadius: 10, overflow: 'hidden', marginTop: 8 }}>
      <MapContainer bounds={bounds} boundsOptions={{ padding: [30, 30] }} style={{ height: '100%' }} scrollWheelZoom={false}>
        <TileLayer attribution="&copy; OpenStreetMap contributors" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        <Polyline positions={line} pathOptions={{ color: '#d32f3a', weight: 5, opacity: 0.85, dashArray: a.eta?.line?.length ? null : '8 8' }} />
        <CircleMarker center={a.from} radius={8} pathOptions={{ color: '#fff', weight: 2, fillColor: '#2457a6', fillOpacity: 1 }} />
        <CircleMarker center={a.to} radius={10} pathOptions={{ color: '#fff', weight: 2, fillColor: '#d32f3a', fillOpacity: 1 }} />
      </MapContainer>
    </div>
  );
}

function Arrivals() {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [mode, setModeState] = useState(() => localStorage.getItem(ETA_KEY) || 'estimate');
  const [open, setOpen] = useState(null);
  const setMode = (m) => { setModeState(m); localStorage.setItem(ETA_KEY, m); };
  const load = useCallback(() => api.get('/staff/arrivals', { params: { eta: mode } }).then((r) => setData(r.data)).catch((e) => setError(errorText(e))), [mode]);
  useEffect(() => { load(); }, [load]);
  useLive(['bank:update'], load);
  const post = async (path, body) => {
    setError('');
    try { await api.post(path, body); load(); } catch (e) { setError(errorText(e)); }
  };
  if (!data) return <Loading />;
  const rows = data.rows;
  const useMode = mode === 'road' && data.road ? 'road' : 'estimate';
  return (
    <>
      <div className="row" style={{ marginBottom: 12 }}>
        <span className="flabel" style={{ margin: 0 }}>{t('eta.label')}</span>
        <div className="chips">
          <button type="button" className={`chip ${useMode === 'estimate' ? 'on' : ''}`} onClick={() => setMode('estimate')}>{t('eta.estimate')}</button>
          <button type="button" className={`chip ${useMode === 'road' ? 'on' : ''}`} disabled={!data.road} onClick={() => setMode('road')}>🛣️ {t('eta.road')}</button>
        </div>
        <span className="muted small">{!data.road ? t('eta.off') : useMode === 'road' ? t('eta.roadHelp') : t('eta.estimateHelp')}</span>
      </div>
      <ErrorBox error={error} />
      {!rows.length ? <div className="card empty">{t('staff.none')}</div> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>{t('track.donor')}</th><th>{t('group.label')}</th><th>{t('staff.request')}</th><th>{t('eta.col')}</th><th>{t('track.status')}</th><th></th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <Fragment key={a.id}>
                  <tr>
                    <td>#{a.donor.code} · {a.donor.name}<div className="muted small">{a.donor.phone} · {t('eta.accepted')} {fmtTime(a.respondedAt, i18n.language)}</div></td>
                    <td><Group g={a.donor.bloodGroup} /></td>
                    <td>{a.request.code}<div className="muted small">{t(`component.${a.request.component}`)} · {fmtDateTime(a.request.deadline, i18n.language)}</div></td>
                    <td>
                      {a.eta ? (
                        <>
                          <b>≈ {a.eta.minutes} min</b>
                          <div className="muted small">{a.eta.km} km · {a.eta.source === 'road' ? `🛣️ ${t('eta.byRoad')}` : a.eta.fallback ? t('eta.fallback') : t('eta.estimated')}</div>
                          <button className="btn ghost sm" style={{ marginTop: 4 }} onClick={() => setOpen(open === a.id ? null : a.id)}>🗺️ {open === a.id ? t('common.close') : t('eta.route')}</button>
                        </>
                      ) : <span className="muted small">–</span>}
                    </td>
                    <td><AlertPill a={{ status: 'accepted', role: a.role, arrival: a.arrival }} /></td>
                    <td>
                      {a.role === 'primary' ? (
                        <div className="row">
                          <button className="btn green sm" onClick={() => post(`/staff/alerts/${a.id}/confirm`, { method: 'whole_blood' })}>{t('staff.confirmDonation')}</button>
                          {a.request.component === 'platelets' && a.donor.plateletDonor && <button className="btn green sm" onClick={() => post(`/staff/alerts/${a.id}/confirm`, { method: 'apheresis' })}>{t('staff.apheresis')}</button>}
                          <button className="btn ghost sm" onClick={() => post(`/staff/alerts/${a.id}/release`, { arrival: 'deferred' })}>{t('staff.deferred')}</button>
                          <button className="btn danger sm" onClick={() => post(`/staff/alerts/${a.id}/release`, { arrival: 'no_show' })}>{t('staff.noShow')}</button>
                        </div>
                      ) : <span className="muted small">{t('alertStatus.backup')}</span>}
                    </td>
                  </tr>
                  {open === a.id && <tr><td colSpan={6}><RouteMap a={a} /><p className="muted small" style={{ marginTop: 6 }}>{t('eta.mapNote')}</p></td></tr>}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function StockEditor({ bank, onSaved }) {
  const { t } = useTranslation();
  const groups = BLOOD_GROUPS.filter((g) => g !== 'Oh');
  const initial = () => {
    const m = {};
    for (const g of groups) for (const c of COMPONENTS) m[`${g}|${c}`] = bank.stock.find((s) => s.group === g && s.component === c)?.units ?? 0;
    return m;
  };
  const [vals, setVals] = useState(initial);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try {
      const stock = Object.entries(vals).map(([k, units]) => { const [group, component] = k.split('|'); return { group, component, units: Number(units) || 0 }; });
      const { data } = await api.put('/staff/stock', { stock });
      onSaved(data);
      setMsg(t('staff.stockSaved'));
      setTimeout(() => setMsg(''), 2500);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <p className="muted small">{t('avail.updated')}: {timeAgo(bank.stockUpdatedAt, t)}</p>
      <div className="stock-grid" style={{ marginTop: 12 }}>
        <span />
        {COMPONENTS.map((c) => <b key={c} className="small" style={{ textAlign: 'right' }}>{t(`component.${c}`)}</b>)}
        {groups.map((g) => [
          <Group key={g} g={g} />,
          ...COMPONENTS.map((c) => (
            <input key={`${g}|${c}`} type="number" min="0" aria-label={`${g} ${c}`} value={vals[`${g}|${c}`]} onChange={(e) => setVals({ ...vals, [`${g}|${c}`]: e.target.value })} />
          )),
        ])}
      </div>
      <ErrorBox error={error} />
      <div className="row" style={{ marginTop: 16 }}><button className="btn" onClick={save}>{t('staff.saveStock')}</button>{msg && <span className="pill p-ok">{msg}</span>}</div>
    </div>
  );
}

function Signups() {
  const { t } = useTranslation();
  const [d, setD] = useState(null);
  useEffect(() => { api.get('/staff/signups').then((r) => setD(r.data)); }, []);
  if (!d) return <Loading />;
  const max = Math.max(1, ...d.bySource.map((s) => s.count));
  return (
    <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
      <div className="card" style={{ marginTop: 0 }}>
        <h3>{t('staff.signups')}</h3>
        <div style={{ marginTop: 12 }}>
          {d.bySource.map((s) => (
            <div key={s.source} style={{ marginBottom: 10 }}>
              <div className="spread small"><span>{t(`sources.${s.source}`)}</span><b>{s.count}</b></div>
              <div className="prog"><div style={{ width: `${(s.count / max) * 100}%`, background: 'var(--maroon)' }} /></div>
            </div>
          ))}
        </div>
      </div>
      <div className="card" style={{ marginTop: 0 }}>
        <h3>{t('staff.byGroup')}</h3>
        <table style={{ marginTop: 10 }}>
          <thead><tr><th>{t('group.label')}</th><th className="num">{t('staff.count')}</th><th className="num">{t('staff.availableNow')}</th></tr></thead>
          <tbody>{d.byGroup.map((g) => <tr key={g.group}><td><Group g={g.group} /></td><td className="num">{g.count}</td><td className="num">{g.available}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

/** Real alert phones (Telegram): is each listed number ready, and if not, why? */
function RealPhones() {
  const { t, i18n } = useTranslation();
  const [d, setD] = useState(null);
  const [test, setTest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/staff/telegram-check').then((r) => setD(r.data)).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const sendTest = async () => {
    setBusy(true); setError(''); setTest(null);
    try { setTest((await api.post('/staff/telegram-test')).data.results); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  if (!d) return error ? <ErrorBox error={error} /> : <Loading />;
  return (
    <div className="stack-sm">
      {!d.enabled && <div className="notice red">{t('phones.off')}</div>}
      {d.enabled && (d.bot.ok
        ? <div className="notice ok">✓ {t('phones.botOk', { name: d.bot.username })}</div>
        : <div className="notice red">✗ {t('phones.botBad')} <span className="small">({d.bot.error})</span></div>)}
      {d.enabled && (
        <div className="card">
          <div className="spread">
            <h2>{t('phones.title', { n: d.numbers.length })}</h2>
            <div className="row">
              <button className="btn ghost sm" onClick={load}>⟳ {t('phones.refresh')}</button>
              <button className="btn sm" disabled={busy || !d.numbers.some((n) => n.linked)} onClick={sendTest}>📲 {t('phones.test')}</button>
            </div>
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead><tr><th>{t('phones.phone')}</th><th>{t('group.label')}</th><th>{t('phones.verified')}</th><th>{t('phones.linked')}</th><th>{t('phones.status')}</th></tr></thead>
              <tbody>
                {d.numbers.map((n) => (
                  <tr key={n.phone}>
                    <td>{n.phone}<div className="muted small">{n.name || '–'}</div></td>
                    <td>{n.bloodGroup ? <Group g={n.bloodGroup} /> : '–'}</td>
                    <td>{n.verified ? '✓' : '✗'}</td>
                    <td>{n.linked ? '✓' : '✗'}</td>
                    <td>{n.ready ? <span className="pill p-ok">✓ {t('phones.ready')}</span> : n.problems.map((p) => <div key={p} className="small" style={{ color: 'var(--red-d)' }}>✗ {t(`phones.p_${p}`, { date: n.nextEligible ? fmtDateTime(n.nextEligible, i18n.language) : '' })}</div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {test && (
            <div className="stack-sm" style={{ marginTop: 12 }}>
              {test.length === 0 && <div className="notice warn small">{t('phones.noneLinked')}</div>}
              {test.map((r) => <div key={r.phone} className={`notice small ${r.ok ? 'ok' : 'red'}`}>{r.phone}: {r.ok ? `✓ ${t('phones.sent')}` : `✗ ${r.error}`}</div>)}
            </div>
          )}
          <ErrorBox error={error} />
          <p className="muted small" style={{ marginTop: 12 }}>{t('phones.help')}</p>
        </div>
      )}
    </div>
  );
}

function SmsLog() {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const load = useCallback(() => api.get('/staff/messages').then((r) => setRows(r.data)).catch(() => setRows([])), []);
  useEffect(() => { load(); const id = setInterval(load, 4000); return () => clearInterval(id); }, [load]);
  if (!rows) return <Loading />;
  if (!rows.length) return <div className="card empty">{t('staff.none')}</div>;
  return (
    <div className="stack-sm">
      {rows.map((m, i) => (
        <div key={i} className="card" style={{ marginTop: 0, padding: 14 }}>
          <div className="spread small muted"><span>{{ sms: '📱 SMS', call: '📞 Call', whatsapp: '💬 WhatsApp' }[m.channel] || '📱'} → {m.to}{m.ok === false ? ' · failed' : ''}</span><span>{timeAgo(m.at, t)}</span></div>
          <p style={{ marginTop: 6, fontSize: 14 }}>{m.text}</p>
        </div>
      ))}
    </div>
  );
}

const TABS = ['pending', 'active', 'arrivals', 'checkups', 'stock', 'signups', 'phones', 'sms'];
const TAB_LABEL = { pending: 'staff.toVerify', active: 'staff.active', arrivals: 'staff.arrivals', checkups: 'staffx.checkups', stock: 'staff.stock', signups: 'staff.signups', phones: 'phones.tab', sms: 'staffx.messages' };

export default function Staff() {
  const { t } = useTranslation();
  const { user, loading, signOut } = useAuth();
  const [tab, setTab] = useState('pending');
  const [bank, setBank] = useState(null);
  const [counts, setCounts] = useState({});

  useEffect(() => {
    if (user && ['staff', 'admin'].includes(user.role)) api.get('/staff/bank').then((r) => setBank(r.data));
  }, [user]);

  if (loading) return <Loading />;
  if (!user) return <div className="wrap" style={{ display: 'flex', justifyContent: 'center' }}><LoginBox title={t('staff.console')} /></div>;
  if (!['staff', 'admin'].includes(user.role)) {
    return (
      <div className="wrap" style={{ maxWidth: 520 }}>
        <div className="notice red">{t('staff.notStaff')}</div>
        <button className="btn ghost" style={{ marginTop: 12 }} onClick={signOut}>{t('nav.logout')}</button>
      </div>
    );
  }

  return (
    <div className="staff">
      <aside className="sb">
        <div className="brand"><Logo light /></div>
        <div className="bank">{t('staff.console').toUpperCase()} · {bank?.name}</div>
        {TABS.map((k) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {t(TAB_LABEL[k])}
            {k === 'pending' && counts.pending > 0 && <i>{counts.pending}</i>}
            {k === 'active' && counts.active > 0 && <i>{counts.active}</i>}
          </button>
        ))}
        <button onClick={signOut} style={{ marginTop: 24, opacity: 0.8 }}>{t('nav.logout')}</button>
      </aside>
      <div className="staff-main">
        <div className="spread">
          <h1>{t(TAB_LABEL[tab])}</h1>
          <LangSwitch />
        </div>
        {tab === 'pending' && <p className="muted" style={{ margin: '4px 0 16px' }}>{t('staff.onlyHere', { hospital: bank?.hospitalName || '' })}</p>}
        <div style={{ marginTop: 16 }}>
          {tab === 'pending' && <RequestsView view="pending" bank={bank} onCounts={setCounts} />}
          {tab === 'active' && <RequestsView view="active" bank={bank} onCounts={setCounts} />}
          {tab === 'arrivals' && <Arrivals />}
          {tab === 'stock' && bank && <StockEditor bank={bank} onSaved={setBank} />}
          {tab === 'checkups' && <StaffDonors />}
          {tab === 'signups' && <Signups />}
          {tab === 'phones' && <RealPhones />}
          {tab === 'sms' && <SmsLog />}
        </div>
      </div>
    </div>
  );
}
