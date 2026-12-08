import { useNavigate } from 'react-router-dom';
import LoginBox from '../components/LoginBox';

export default function LoginPage() {
  const navigate = useNavigate();
  return (
    <div className="wrap" style={{ display: 'flex', justifyContent: 'center' }}>
      <LoginBox onDone={(u) => navigate(u.activeRole === 'donor' ? '/donate' : '/need-blood')} />
    </div>
  );
}
