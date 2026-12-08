import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';

/** Shrink a photo to max 1600 px JPEG in the browser, so it uploads fast on mobile data. */
function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const dataUrl = c.toDataURL('image/jpeg', 0.85);
      resolve({ preview: dataUrl, mimeType: 'image/jpeg', data: dataUrl.split(',')[1] });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

/**
 * "Scan the requisition slip": the family photographs the hospital's slip, AI reads it and
 * the form is filled. They check every field; blood bank staff still verify the request.
 */
export default function SlipScan({ onRead }) {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const input = useRef(null);

  useEffect(() => { api.get('/requests/scan').then((r) => setEnabled(r.data.enabled)).catch(() => {}); }, []);
  if (!enabled) return null;

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setResult(null);
    setBusy(true);
    try {
      const img = await shrink(file);
      setPreview(img.preview);
      const { data } = await api.post('/requests/scan', { mimeType: img.mimeType, data: img.data });
      setResult(data);
      if (data.isRequisition && Object.keys(data.fields).length) onRead(data.fields);
    } catch (err) {
      setError(err.message === 'bad image' ? t('scan.badImage') : errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const filled = result ? Object.keys(result.fields).length : 0;
  return (
    <div className="scan">
      <div className="scan-row">
        {preview ? <img src={preview} alt="" className="scan-thumb" /> : <div className="scan-icon">📷</div>}
        <div style={{ flex: 1 }}>
          <b>{t('scan.title')}</b>
          <div className="muted small">{t('scan.help')}</div>
        </div>
        <button type="button" className="btn sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? t('scan.reading') : preview ? t('scan.again') : t('scan.button')}
        </button>
        <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      </div>
      {busy && <div className="scan-progress"><span /></div>}
      {error && <div className="notice red small" style={{ marginTop: 10 }}>{error}</div>}
      {result && !result.isRequisition && <div className="notice warn small" style={{ marginTop: 10 }}>{t('scan.notSlip')}</div>}
      {result && result.isRequisition && (
        <div className={`notice ${filled ? 'ok' : 'warn'} small`} style={{ marginTop: 10 }}>
          {filled ? t('scan.filled', { n: filled }) : t('scan.nothing')}
          {result.warnings.includes('no_group') && <div>• {t('scan.noGroup')}</div>}
          {result.warnings.includes('hospital_not_listed') && <div>• {t('scan.hospitalNotListed', { name: result.hospitalName })}</div>}
          {result.warnings.includes('deadline_past') && <div>• {t('scan.deadlinePast')}</div>}
        </div>
      )}
    </div>
  );
}
