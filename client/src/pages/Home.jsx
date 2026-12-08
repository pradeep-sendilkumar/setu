import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../api';
import { Group } from '../components/Bits';
import { DropIcon, ChartIcon, HospitalIcon, UserIcon, CalendarIcon } from '../components/Icons';

export default function Home() {
  const { t } = useTranslation();
  const [stats, setStats] = useState(null);
  const [low, setLow] = useState(null);
  const [area, setArea] = useState(null);

  useEffect(() => {
    api.get('/bloodbanks/stats').then((r) => setStats(r.data)).catch(() => {});
    api.get('/bloodbanks/low-stock').then((r) => setLow(r.data)).catch(() => setLow([]));
    api.get('/bloodbanks/area').then((r) => setArea(r.data)).catch(() => {});
  }, []);

  const tiles = [
    { to: '/need-blood', icon: <DropIcon />, title: t('home.ctaRequest'), text: t('home.tileRequest') },
    { to: '/availability', icon: <ChartIcon />, title: t('home.tileAvailT'), text: t('home.tileAvail') },
    { to: '/directory', icon: <HospitalIcon />, title: t('home.tileDirT'), text: t('home.tileDir') },
    { to: '/donate', icon: <UserIcon />, title: t('home.tileDonorT'), text: t('home.tileDonor') },
    { to: '/donate', icon: <CalendarIcon />, title: t('home.tileThalT'), text: t('home.tileThal') },
  ];

  return (
    <>
      <section className="hero">
        <div className="in">
          <div>
            <span className="pill badge">{t('home.badge')}</span>
            <h1 style={{ marginTop: 14 }}>{t('home.title')}</h1>
            <p>{t('home.lead')}</p>
            <div className="row">
              <Link to="/need-blood" className="btn white">{t('home.ctaRequest')}</Link>
              <Link to="/donate" className="btn" style={{ borderColor: 'rgba(255,255,255,.5)' }}>{t('home.ctaDonate')}</Link>
            </div>
          </div>
          <div className="stats">
            <div className="st"><b>{stats?.donors ?? '–'}</b><span>{t('home.statDonors')}</span></div>
            <div className="st"><b>{stats?.fulfilled ?? '–'}</b><span>{t('home.statFulfilled')}</span></div>
            <div className="st"><b>{stats?.banks ?? '–'}</b><span>{t('home.statBanks')}</span></div>
            <div className="st"><b>7</b><span>{t('avail.taluk')}</span></div>
          </div>
        </div>
      </section>

      <div className="tiles">
        {tiles.map((x) => (
          <Link key={x.title} to={x.to} className="tile">
            <div className="ic">{x.icon}</div>
            <h3>{x.title}</h3>
            <p>{x.text}</p>
          </Link>
        ))}
      </div>

      {area && (
        <section className="wrap" style={{ paddingBottom: 0 }}>
          <h2>{t('area.title')}</h2>
          <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', marginTop: 12 }}>
            {area.taluks.map((x) => (
              <div className="card" key={x.taluk} style={{ marginTop: 0, padding: 16 }}>
                <b>{x.taluk}</b>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--maroon)', marginTop: 4 }}>{x.donors}</div>
                <div className="muted small">{t('area.donors')}</div>
                <div className="muted small" style={{ marginTop: 4 }}>{x.banks ? `${x.banks} ${t('area.banks')}` : t('area.none')}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="wrap grid2" style={{ gridTemplateColumns: 'minmax(0,1.25fr) minmax(0,1fr)' }}>
        <div className="card">
          <h2>{t('home.howTitle')}</h2>
          <div className="steps">
            {[1, 2, 3, 4].map((n) => (
              <div className="step" key={n}><b>{n}</b><p>{t(`home.how${n}`)}</p></div>
            ))}
          </div>
          <h2 style={{ marginTop: 24 }}>{t('home.lowTitle')}</h2>
          {low === null ? null : low.length === 0 ? (
            <p className="muted" style={{ marginTop: 10 }}>{t('home.lowNone')}</p>
          ) : (
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table>
                <thead><tr><th>{t('avail.centre')}</th><th>{t('group.label')}</th><th>{t('component.label')}</th><th className="num">{t('common.units')}</th><th></th></tr></thead>
                <tbody>
                  {low.map((r, i) => (
                    <tr key={i}>
                      <td>{r.bank}</td><td><Group g={r.group} /></td><td>{t(`component.${r.component}`)}</td><td className="num">{r.units}</td>
                      <td><span className="pill p-red">{r.units === 0 ? t('home.outOfStock') : t('home.shortage')}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div className="card" style={{ marginTop: 0 }}>
          <h2>{t('home.whoTitle')}</h2>
          <ul className="who">
            {[1, 2, 3, 4, 5].map((n) => <li key={n}>{t(`home.who${n}`)}</li>)}
          </ul>
          <p className="muted small" style={{ marginTop: 12 }}>{t('home.whoNote')}</p>
          <div className="notice red" style={{ marginTop: 16 }}>
            <strong>⚠ {t('home.scamTitle')}</strong> {t('home.scamText')}
          </div>
        </div>
      </div>
    </>
  );
}
