import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ChatPanel from './ChatPanel';

/** Floating chat button on every page (not on the Chat page itself). */
export default function ChatWidget() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  if (pathname.startsWith('/chat')) return null;
  return (
    <div className="chat-fab-wrap">
      {open && (
        <div className="chat-pop" role="dialog" aria-label={t('chat.title')}>
          <ChatPanel compact onClose={() => setOpen(false)} />
        </div>
      )}
      <button className="chat-fab" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={open ? t('common.close') : t('chat.open')}>
        {open ? '✕' : '💬'}
        {!open && <span className="chat-fab-label">{t('chat.open')}</span>}
      </button>
    </div>
  );
}
