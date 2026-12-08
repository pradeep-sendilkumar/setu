import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { useAuth } from '../auth';
import { ErrorBox } from './Bits';

/** Mobile number → OTP → logged in. Calls onDone(user, isNew). */
export default function LoginBox({ onDone, title }) {
  const { t, i18n } = useTranslation();
  const { signIn } = useAuth();
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [options, setOptions] = useState({ demo: true, real: false });
  const [mode, setMode] = useState('demo');

  // Which OTP options the server offers: free demo code and/or real SMS
  useEffect(() => {
    api.get('/auth/otp/options').then((r) => {
      setOptions(r.data);
      setMode(r.data.demo ? 'demo' : 'real');
    }).catch(() => {});
  }, []);

  const send = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/auth/otp/send', { phone, lang: i18n.language, mode });
      setSent(data);
      if (data.demoCode) setCode(data.demoCode);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/auth/otp/verify', { phone: sent.phone, code, lang: i18n.language });
      signIn(data.token, data.user);
      onDone?.(data.user, data.isNew);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card" style={{ maxWidth: 440 }}>
      <h2>{title || t('login.title')}</h2>
      <p className="muted small" style={{ margin: '6px 0 16px' }}>{t('login.lead')}</p>
      {!sent ? (
        <form onSubmit={send} className="stack-sm">
          <label className="f">
            <span>{t('login.phone')}</span>
            <input type="tel" inputMode="numeric" autoComplete="tel" placeholder="98XXX XXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} required autoFocus />
          </label>
          {options.demo && options.real && <OtpModeChoice mode={mode} setMode={setMode} />}
          <ErrorBox error={error} />
          <button className="btn block" disabled={busy || phone.replace(/\D/g, '').length < 10}>{t('login.sendOtp')}</button>
        </form>
      ) : (
        <form onSubmit={verify} className="stack-sm">
          <p className="small">{sent.mode === 'real' ? t('login.sentSms', { phone: sent.phone }) : t('login.sentTo', { phone: sent.phone })}</p>
          {sent.demoCode && <div className="notice warn small">{t('login.demoCode', { code: sent.demoCode })}</div>}
          <label className="f">
            <span>{t('login.otp')}</span>
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
          </label>
          <ErrorBox error={error} />
          <button className="btn block" disabled={busy || code.length !== 6}>{t('login.verify')}</button>
          <div className="spread small">
            <button type="button" className="btn ghost sm" onClick={() => { setSent(null); setCode(''); }}>{t('login.change')}</button>
            <button type="button" className="btn ghost sm" onClick={send} disabled={busy}>{t('login.resend')}</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Two buttons: free demo OTP (shown on screen) or a real SMS (uses provider credits). */
export function OtpModeChoice({ mode, setMode }) {
  const { t } = useTranslation();
  return (
    <div>
      <span className="flabel">{t('login.otpType')}</span>
      <div className="chips">
        <button type="button" className={`chip ${mode === 'demo' ? 'on' : ''}`} onClick={() => setMode('demo')}>{t('login.modeDemo')}</button>
        <button type="button" className={`chip ${mode === 'real' ? 'on' : ''}`} onClick={() => setMode('real')}>{t('login.modeReal')}</button>
      </div>
      <p className="muted small" style={{ marginTop: 4 }}>{mode === 'real' ? t('login.modeRealHelp') : t('login.modeDemoHelp')}</p>
    </div>
  );
}
