import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { BLOOD_GROUPS, COMPONENTS, TALUKS, groupLabel, timeAgo } from '../constants';
import { ErrorBox, Group, Loading } from '../components/Bits';

const empty = { taluk: '', group: '', component: '' };

export default function Availability() {
  const { t } = useTranslation();
  const [filters, setFilters] = useState(empty);
  const [applied, setApplied] = useState(empty);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    const params = { page, pageSize: 10 };
    for (const [k, v] of Object.entries(applied)) if (v) params[k] = v;
    api
      .get('/bloodbanks/stock', { params })
      .then((r) => {
        setData(r.data);
        setSelected((s) => r.data.rows.find((x) => x.id === s?.id) || r.data.rows[0] || null);
      })
      .catch((e) => setError(errorText(e)));
  }, [applied, page]);

  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const comp = applied.component || 'packed_red_cells';
  const groupsAt = selected
    ? BLOOD_GROUPS.filter((g) => g !== 'Oh').map((g) => ({ g, units: selected.stock.filter((s) => s.group === g && s.component === comp).reduce((n, s) => n + s.units, 0) }))
    : [];

  return (
    <div className="wrap">
      <div className="crumb">{t('nav.home')} › {t('avail.title')}</div>
      <h1>{t('avail.title')}</h1>
      <p className="muted" style={{ marginTop: 4 }}>{t('avail.lead')}</p>

      <form className="card row" style={{ margin: '18px 0', alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(filters); }}>
        <label className="f" style={{ flex: '1 1 150px' }}><span>{t('avail.district')}</span><select disabled><option>Mandya</option></select></label>
        <label className="f" style={{ flex: '1 1 150px' }}><span>{t('avail.taluk')}</span>
          <select value={filters.taluk} onChange={set('taluk')}><option value="">{t('avail.allTaluks')}</option>{TALUKS.map((x) => <option key={x}>{x}</option>)}</select>
        </label>
        <label className="f" style={{ flex: '1 1 150px' }}><span>{t('group.label')}</span>
          <select value={filters.group} onChange={set('group')}><option value="">{t('avail.anyGroup')}</option>{BLOOD_GROUPS.filter((g) => g !== 'Oh').map((g) => <option key={g} value={g}>{groupLabel(g)}</option>)}</select>
        </label>
        <label className="f" style={{ flex: '1 1 170px' }}><span>{t('component.label')}</span>
          <select value={filters.component} onChange={set('component')}><option value="">{t('avail.anyComponent')}</option>{COMPONENTS.map((c) => <option key={c} value={c}>{t(`component.${c}`)}</option>)}</select>
        </label>
        <button className="btn">{t('common.search')}</button>
        <button type="button" className="btn ghost" onClick={() => { setFilters(empty); setApplied(empty); setPage(1); }}>{t('common.reset')}</button>
      </form>

      <ErrorBox error={error} />
      {!data ? <Loading /> : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>#</th><th>{t('avail.centre')}</th><th>{t('avail.type')}</th><th>{t('avail.taluk')}</th>
                  <th className="num">{applied.group ? groupLabel(applied.group) : ''} {applied.component ? t(`component.${applied.component}`) : t('avail.available')}</th>
                  <th>{t('avail.updated')}</th><th></th></tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && <tr><td colSpan={7} className="empty">{t('avail.none')}</td></tr>}
                {data.rows.map((r, i) => (
                  <tr key={r.id} className={`click ${selected?.id === r.id ? 'sel' : ''}`} onClick={() => setSelected(r)}>
                    <td>{(data.page - 1) * data.pageSize + i + 1}</td>
                    <td><b>{r.name}</b><div className="muted small">{r.address}</div></td>
                    <td><span className={`pill ${r.type === 'Government' ? 'p-blue' : 'p-grey'}`}>{r.type}</span></td>
                    <td>{r.taluk}</td>
                    <td className="num"><b style={{ color: r.units === 0 ? 'var(--red-d)' : r.units < 3 ? 'var(--warn)' : 'var(--ok)' }}>{r.units} {t('common.units')}</b></td>
                    <td>{timeAgo(r.stockUpdatedAt, t)} {r.stale && <span className="pill p-warn">{t('common.stale')}</span>}</td>
                    <td><a className="btn ghost sm" href={`https://www.google.com/maps/dir/?api=1&destination=${r.location[1]},${r.location[0]}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{t('common.directions')}</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pag">
            <button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ {t('common.prev')}</button>
            <span className="btn sm">{page} / {pages}</span>
            <button className="btn ghost sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('common.next')} ›</button>
          </div>
        </>
      )}

      <div className="grid2" style={{ marginTop: 20, gridTemplateColumns: 'minmax(0,1fr) minmax(0,2fr)' }}>
        <div className="card">
          <h3>{t('avail.notEnough')}</h3>
          <p className="muted" style={{ margin: '6px 0 12px' }}>{t('avail.notEnoughText')}</p>
          <Link to="/need-blood" className="btn">{t('home.ctaRequest')}</Link>
        </div>
        {selected && (
          <div className="card" style={{ marginTop: 0 }}>
            <h3>{t('avail.allGroupsAt', { name: selected.name })} <span className="muted" style={{ fontWeight: 400 }}>· {t(`component.${comp}`)}</span></h3>
            <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(70px,1fr))', marginTop: 12 }}>
              {groupsAt.map(({ g, units }) => (
                <div className="gtile" key={g}>
                  <Group g={g} />
                  <b style={{ color: units === 0 ? 'var(--red)' : units < 3 ? 'var(--warn)' : 'var(--ok)' }}>{units}</b>
                  <span className="muted small">{t('common.units')}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
