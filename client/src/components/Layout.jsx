import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Logo from './Logo';
import ChatWidget from './ChatWidget';
import { useAuth } from '../auth';
import { api } from '../api';

export function LangSwitch() {
  const { i18n } = useTranslation();
  const { setLang } = useAuth();
  return (
    <div className="lang" role="group" aria-label="Language">
      <button className={i18n.language === 'en' ? 'on' : ''} onClick={() => setLang('en')}>EN</button>
      <button className={i18n.language === 'kn' ? 'on' : ''} onClick={() => setLang('kn')} lang="kn">ಕನ್ನಡ</button>
    </div>
  );
}

export function RoleSwitch() {
  const { t } = useTranslation();
  const { user, update } = useAuth();
  const navigate = useNavigate();
  if (!user || user.role !== 'member') return null;
  const set = async (activeRole) => {
    const { data } = await api.patch('/me', { activeRole });
    update(data);
    navigate(activeRole === 'donor' ? '/donate' : '/need-blood');
  };
  return (
    <div className="role" role="group" aria-label="Donor or patient">
      <button className={user.activeRole === 'donor' ? 'on' : ''} onClick={() => set('donor')}>{t('role.donor')}</button>
      <button className={user.activeRole === 'patient' ? 'on' : ''} onClick={() => set('patient')}>{t('role.patient')}</button>
    </div>
  );
}

export default function Layout() {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <header className="top">
        <div className="top-in">
          <Logo tagline={t('brand.tagline')} />
          <div className="top-actions">
            <RoleSwitch />
            <LangSwitch />
            {user ? (
              <div className="userchip">
                <span className="muted">{user.name || user.phoneMasked}</span>
                <button className="btn ghost sm" onClick={() => { signOut(); navigate('/'); }}>{t('nav.logout')}</button>
              </div>
            ) : (
              <NavLink to="/login" className="btn ghost sm">{t('nav.login')}</NavLink>
            )}
          </div>
        </div>
      </header>
      {/* No blood bank login in the menu: staff use the hidden /staff page */}
      <nav className="main" aria-label="Main">
        <div className="in">
          <NavLink to="/" end>{t('nav.home')}</NavLink>
          <NavLink to="/about">{t('nav.about')}</NavLink>
          <NavLink to="/need-blood">{t('nav.needBlood')}</NavLink>
          <NavLink to="/donate">{t('nav.donate')}</NavLink>
          <NavLink to="/chat">💬 {t('nav.chat')}</NavLink>
        </div>
      </nav>
      <main>
        <Outlet />
      </main>
      <ChatWidget />
      <footer>
        <div className="in">
          <span>© 2026 RaktSetu · Team Matrix Infinity · {t('footer.mockup')}</span>
          <span>{t('footer.privacy')} · {t('footer.terms')} · {t('footer.contact')}</span>
        </div>
      </footer>
    </>
  );
}
