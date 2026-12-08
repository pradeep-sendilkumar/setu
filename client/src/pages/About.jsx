import { useTranslation } from 'react-i18next';

export default function About() {
  const { t } = useTranslation();
  return (
    <div className="wrap" style={{ maxWidth: 780 }}>
      <h1>{t('about.title')}</h1>
      <div className="card" style={{ marginTop: 18, lineHeight: 1.7 }}>
        <p>{t('about.p1')}</p>
        <p style={{ marginTop: 12 }}>{t('about.p2')}</p>
        <p style={{ marginTop: 12 }}>{t('about.p3')}</p>
        <p className="muted" style={{ marginTop: 16 }}>{t('about.team')}</p>
      </div>
      <div className="notice red" style={{ marginTop: 16 }}><strong>⚠ {t('home.scamTitle')}</strong> {t('home.scamText')}</div>
    </div>
  );
}
