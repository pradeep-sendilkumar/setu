import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { ErrorBox, Loading } from '../components/Bits';

export default function Directory() {
  const { t } = useTranslation();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get('/bloodbanks').then((r) => setRows(r.data)).catch((e) => setError(errorText(e)));
  }, []);
  return (
    <div className="wrap">
      <div className="crumb">{t('nav.home')} › {t('dir.title')}</div>
      <h1>{t('dir.title')}</h1>
      <p className="muted" style={{ margin: '4px 0 18px' }}>{t('dir.lead')}</p>
      <ErrorBox error={error} />
      {!rows ? <Loading /> : (
        <div className="grid-cols" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))' }}>
          {rows.map((b) => (
            <div className="card" key={b.id} style={{ marginTop: 0 }}>
              <div className="spread"><h2>{b.name}</h2><span className={`pill ${b.type === 'Government' ? 'p-blue' : 'p-grey'}`}>{b.type}</span></div>
              <p className="small" style={{ marginTop: 10 }}><b>{t('dir.hospital')}:</b> {b.hospitalName}</p>
              <p className="small"><b>{t('dir.address')}:</b> {b.address || '–'}</p>
              <p className="small"><b>{t('avail.taluk')}:</b> {b.taluk}</p>
              <p className="small"><b>{t('dir.phone')}:</b> {b.phone || '–'}</p>
              {!b.detailsConfirmed && <p className="small" style={{ marginTop: 8 }}><span className="pill p-warn">{t('common.notConfirmed')}</span></p>}
              <a className="btn ghost sm" style={{ marginTop: 12 }} href={`https://www.google.com/maps/dir/?api=1&destination=${b.location[1]},${b.location[0]}`} target="_blank" rel="noreferrer">{t('common.directions')}</a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
