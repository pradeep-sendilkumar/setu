import { Routes, Route, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Layout from './components/Layout';
import Home from './pages/Home';
import Availability from './pages/Availability';
import Directory from './pages/Directory';
import About from './pages/About';
import LoginPage from './pages/LoginPage';
import NeedBlood from './pages/NeedBlood';
import RequestTrack from './pages/RequestTrack';
import Donate from './pages/Donate';
import Respond from './pages/Respond';
import Staff from './pages/Staff';
import Chat from './pages/Chat';

function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="wrap empty">
      <h1>404</h1>
      <p style={{ margin: '12px 0' }}>Page not found.</p>
      <Link className="btn" to="/">{t('nav.home')}</Link>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="about" element={<About />} />
        <Route path="availability" element={<Availability />} />
        <Route path="directory" element={<Directory />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="need-blood" element={<NeedBlood />} />
        <Route path="requests/:id" element={<RequestTrack />} />
        <Route path="donate" element={<Donate />} />
        <Route path="r/:token" element={<Respond />} />
        <Route path="chat" element={<Chat />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      {/* Hidden staff page: not linked from the menu */}
      <Route path="staff" element={<Staff />} />
    </Routes>
  );
}
