import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, errorText } from '../api';
import { useAuth } from '../auth';
import { useLive } from '../socket';
import { fmtTime } from '../constants';

const MODE_KEY = 'raktsetu_chat_mode';
const GUEST_KEY = 'raktsetu_guest_chat';

// Links in messages become clickable (web links and site pages like /need-blood);
// AI markdown like **bold** is shown as plain text.
function Linkified({ text }) {
  const clean = String(text || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*[*-]\s+/gm, '• ');
  const parts = clean.split(/(https?:\/\/[^\s)]+|(?<![\w/])\/(?:need-blood|donate|availability|directory|login|about|chat)\b)/g);
  return parts.map((p, i) =>
    /^https?:\/\//.test(p) ? <a key={i} href={p}>{p}</a>
    : /^\/[a-z-]+$/.test(p) ? <Link key={i} to={p}>{p}</Link>
    : <span key={i}>{p}</span>
  );
}

/** Demo bot (free) / Real AI choice, like the OTP choice on the login box. */
export function ChatModeChoice({ mode, setMode, ai, model }) {
  const { t } = useTranslation();
  return (
    <div className="chat-mode" role="group" aria-label={t('chat.modeLabel')}>
      <button type="button" className={mode === 'demo' ? 'on' : ''} onClick={() => setMode('demo')}>{t('chat.modeDemo')}</button>
      <button type="button" className={mode === 'ai' ? 'on' : ''} onClick={() => ai && setMode('ai')} disabled={!ai} title={ai ? model : t('chat.aiOff')}>✨ {t('chat.modeAi')}</button>
    </div>
  );
}

const loadGuest = () => {
  try { return JSON.parse(sessionStorage.getItem(GUEST_KEY)) || []; } catch { return []; }
};

/**
 * The chat itself, used by the floating chat button and the Chat page.
 * Logged in: the conversation is saved on the server.
 * Visitor: kept in this browser tab only.
 */
export default function ChatPanel({ compact = false, onClose }) {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const [info, setInfo] = useState({ ai: false, model: null });
  const [messages, setMessages] = useState(null);
  const [mode, setModeState] = useState(() => localStorage.getItem(MODE_KEY) || 'demo');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  const setMode = (m) => { setModeState(m); localStorage.setItem(MODE_KEY, m); };
  const effectiveMode = mode === 'ai' && info.ai ? 'ai' : 'demo';

  const load = useCallback(() => {
    api.get('/assistant').then(({ data }) => {
      setInfo({ ai: data.ai, model: data.model });
      if (data.loggedIn) setMessages(data.messages);
      else setMessages(loadGuest());
    }).catch((e) => { setError(errorText(e)); setMessages((m) => m || loadGuest()); });
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useLive(user ? ['chat:update'] : [], user ? load : () => {});
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages?.length, busy]);

  const saveGuest = (list) => { sessionStorage.setItem(GUEST_KEY, JSON.stringify(list.slice(-40))); return list; };

  const send = async (body, shown) => {
    setBusy(true);
    setError('');
    const mine = { id: `tmp-${Date.now()}`, from: 'user', text: shown, at: new Date().toISOString() };
    const before = messages || [];
    setMessages([...before, mine]);
    try {
      const history = user ? undefined : before.filter((m) => m.from === 'user' || m.from === 'bot').slice(-12).map((m) => ({ from: m.from, text: String(m.text).slice(0, 2000) }));
      const { data } = await api.post('/assistant', { ...body, mode: effectiveMode, history });
      if (data.loggedIn) {
        setMessages(data.messages);
        if (data.note) setError(data.note);
      } else {
        setMessages(saveGuest([...before, mine, { id: `b-${Date.now()}`, from: 'bot', ai: data.mode === 'ai', text: data.reply, at: new Date().toISOString() }]));
      }
    } catch (e) {
      setError(errorText(e));
      setMessages(before);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    const v = text.trim();
    if (!v || busy) return;
    setText('');
    send({ text: v }, v);
  };

  const clearGuest = () => { sessionStorage.removeItem(GUEST_KEY); setMessages([]); };
  const suggestions = t('chat.suggestions', { returnObjects: true });
  const lastBotIndex = messages ? messages.map((m) => m.from).lastIndexOf('bot') : -1;

  return (
    <div className={`wa ${compact ? 'wa-compact' : ''}`}>
      <div className="wa-head">
        <div className="wa-avatar">🩸</div>
        <div style={{ flex: 1 }}>
          <b>{t('chat.title')}</b>
          <div className="wa-sub">{effectiveMode === 'ai' ? t('chat.subAi') : t('chat.subDemo')}</div>
        </div>
        {!user && messages?.length > 0 && <button className="wa-x" onClick={clearGuest} title={t('chat.clear')} aria-label={t('chat.clear')}>⟲</button>}
        {onClose && <button className="wa-x" onClick={onClose} aria-label={t('common.close')}>✕</button>}
      </div>
      <div className="wa-modebar">
        <ChatModeChoice mode={effectiveMode} setMode={setMode} ai={info.ai} model={info.model} />
        <span className="muted small">{effectiveMode === 'ai' ? t('chat.modeAiHelp') : t('chat.modeDemoHelp')}</span>
      </div>
      <div className="wa-body" aria-live="polite">
        {messages === null ? <div className="wa-system">{t('common.loading')}</div> : (
          <>
            {!user && (
              <div className="wa-row"><div className="wa-bubble from-bot"><div className="wa-text">{t('chat.guestHello')}</div></div></div>
            )}
            {messages.map((m, i) => (
              <div key={m.id || i} className={`wa-row ${m.from === 'user' ? 'me' : ''}`}>
                <div className={`wa-bubble from-${m.from}`}>
                  {m.from === 'bot' && m.ai && <div className="wa-ai">✨ {t('chat.modeAi')}</div>}
                  <div className="wa-text"><Linkified text={m.text} /></div>
                  {m.at && <div className="wa-time">{fmtTime(m.at, i18n.language)}</div>}
                  {m.buttons?.length > 0 && (
                    <div className={`wa-buttons ${i === lastBotIndex ? '' : 'old'}`}>
                      {m.buttons.map((b) => (
                        <button key={b.id} disabled={busy} onClick={() => send({ buttonId: b.id, buttonLabel: b.label }, b.label)}>{b.label}</button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {!user && messages.length === 0 && Array.isArray(suggestions) && (
              <div className="wa-suggest">
                {suggestions.map((s) => <button key={s} disabled={busy} onClick={() => send({ text: s }, s)}>{s}</button>)}
              </div>
            )}
          </>
        )}
        {busy && <div className="wa-row"><div className="wa-bubble from-bot wa-typing"><span /><span /><span /></div></div>}
        <div ref={endRef} />
      </div>
      {error && <div className="wa-error" role="alert">{error}</div>}
      <form className="wa-input" onSubmit={submit}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('chat.placeholder')} aria-label={t('chat.placeholder')} maxLength={1000} />
        <button className="wa-send" disabled={busy || !text.trim()} aria-label={t('chat.send')}>➤</button>
      </form>
      {!user && <div className="wa-foot small"><Link to="/login">{t('chat.loginMore')}</Link></div>}
    </div>
  );
}
