import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { useAuth } from '../auth';
import { useLive } from '../socket';
import { groupLabel, fmtDateTime, fmtTime, timeLeft } from '../constants';
import RingMap from '../components/RingMap';
import LoginBox from '../components/LoginBox';
import { AlertPill, Countdown, ErrorBox, Loading, StatusPill } from '../components/Bits';

export default function RequestTrack() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const { user, loading } = useAuth();
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(() => {
    if (!user) return;
    api.get(`/requests/${id}`).then((res) => { setR(res.data); setError(''); }).catch((e) => setError(errorText(e)));
  }, [id, user]);
  useEffect(() => { load(); }, [load]);
  useLive(['request:update'], load, user ? id : null);

  if (loading) return <Loading />;
  if (!user) return <div className="wrap"><LoginBox /></div>;
  if (error && !r) return <div className="wrap"><ErrorBox error={error} /></div>;
  if (!r) return <Loading />;

  const cancel = async () => {
    try {
      await api.post(`/requests/${id}/cancel`);
      setConfirming(false);
      load();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const open = ['pending_verification', 'searching', 'fulfilled'].includes(r.status);
  const accepted = r.alerts.filter((a) => a.status === 'accepted' && !['no_show', 'deferred', 'cancelled_by_donor'].includes(a.arrival));
  const rings = r.search?.rings || [];
  const ringIndex = r.search?.ringIndex ?? 0;
  const lastBatch = r.search?.batch || 0;

  return (
    <div className="wrap">
      <div className="crumb">{t('nav.myRequests')} › {r.code}</div>
      <div className="spread" style={{ alignItems: 'flex-end' }}>
        <div>
          <h1>
            {groupLabel(r.bloodGroup)} {t(`component.${r.component}`)} · {r.units} {t('common.units')}{' '}
            {r.transfusion?.given ? <span className="pill p-ok">✓ {t('alertMode.given')}</span> : <StatusPill status={r.status} />} {r.emergency && <span className="pill p-red">{t('req.emergency')}</span>}
          </h1>
          {r.transfusion?.given && <p className="notice ok" style={{ marginTop: 10 }}>❤️ {t('alertMode.familyGiven')}</p>}
          <p className="muted" style={{ marginTop: 4 }}>
            {r.bank?.hospitalName} · {t('track.neededBy', { date: fmtDateTime(r.deadline, i18n.language) })} ({timeLeft(r.deadline, t)})
          </p>
        </div>
        {open && !confirming && <button className="btn danger" onClick={() => setConfirming(true)}>{t('track.cancelReq')}</button>}
      </div>
      {confirming && (
        <div className="notice warn spread" style={{ marginTop: 12 }}>
          <span>{t('track.confirmCancel')}</span>
          <span className="row"><button className="btn danger sm" onClick={cancel}>{t('track.cancelReq')}</button><button className="btn ghost sm" onClick={() => setConfirming(false)}>{t('common.close')}</button></span>
        </div>
      )}
      <ErrorBox error={error} />

      {r.status === 'pending_verification' && <div className="notice blue" style={{ marginTop: 16 }}>{t('track.waitingVerify', { hospital: r.bank?.hospitalName })}</div>}
      {r.status === 'rejected' && <div className="notice red" style={{ marginTop: 16 }}>{t('status.rejected')}: {r.verification?.rejectReason}</div>}

      <div className="grid2" style={{ marginTop: 18, gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }}>
        <div className="card">
          <div className="spread">
            <h2>{t('track.search')}</h2>
            <div className="legend">
              <span><i style={{ background: '#1E8A4C' }} />{t('track.legendAccepted')}</span>
              <span><i style={{ background: '#C77700' }} />{t('track.legendWaiting')}</span>
              <span><i style={{ background: '#9AA0A8' }} />{t('track.legendNo')}</span>
            </div>
          </div>
          <div style={{ marginTop: 12 }}>
            <RingMap bank={r.bank} rings={rings.length ? rings : [3, 8, 15]} ringIndex={ringIndex} alerts={r.alerts} status={r.status} batch={r.search?.batch} />
          </div>
          <div className="small" style={{ marginTop: 12 }}>
            {r.status === 'searching' && !r.search?.exhausted && r.search?.nextBatchAt && (
              <span>
                <b>{t('track.ring', { n: ringIndex + 1 })}</b> · {t('track.batchInfo', { n: lastBatch })} <Countdown to={r.search.nextBatchAt} />
              </span>
            )}
            {r.status === 'searching' && r.search?.exhausted && <span className="notice warn" style={{ display: 'block' }}>{t('track.exhausted')}</span>}
          </div>
        </div>

        <div>
          <div className="card">
            <h2>{t('track.progress')}</h2>
            <div className="spread small" style={{ margin: '14px 0 6px' }}>
              <span>{t('track.accepted')}</span>
              <b>{t('track.ofNeeded', { n: accepted.length, needed: r.needed, units: r.units, backups: r.backups })}</b>
            </div>
            <div className="prog"><div style={{ width: `${Math.min(100, (accepted.length / r.needed) * 100)}%` }} /></div>
            {accepted.length > 0 && (
              <table style={{ marginTop: 14 }}>
                <thead><tr><th>{t('track.donor')}</th><th className="num">{t('track.distance')}</th><th>{t('track.status')}</th></tr></thead>
                <tbody>
                  {accepted.map((a) => (
                    <tr key={a.id}><td>#{a.donorCode} · {groupLabel(a.donorGroup)}</td><td className="num">{a.distanceKm} km</td><td><AlertPill a={a} /></td></tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="muted small" style={{ marginTop: 10 }}>{t('track.hidden')}</p>
          </div>
          <div className="card">
            <h2>{t('track.timeline')}</h2>
            <ul className="tl">
              {r.timeline.map((e, i) => (
                <li key={i}>{e.text}<time>{fmtTime(e.at, i18n.language)}</time></li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
