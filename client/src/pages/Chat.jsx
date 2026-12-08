import { useTranslation } from 'react-i18next';
import ChatPanel from '../components/ChatPanel';

/** The Chat page: the same assistant as the floating button, full size. */
export default function Chat() {
  const { t } = useTranslation();
  return (
    <div className="wrap" style={{ maxWidth: 760 }}>
      <ChatPanel />
      <p className="muted small" style={{ marginTop: 10 }}>{t('chat.note')}</p>
    </div>
  );
}
