import { Link } from 'react-router-dom';

export default function Logo({ tagline, light }) {
  return (
    <Link to="/" className="logo" aria-label="RaktSetu home">
      <svg width="26" height="34" viewBox="0 0 26 34" aria-hidden="true">
        <path d="M13 1C13 1 2 14 2 21.5A11 11 0 0 0 24 21.5C24 14 13 1 13 1Z" fill="#D32F3A" />
        <path d="M8 21.5a5 5 0 0 0 5 5" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </svg>
      <div>
        <b>
          <span className="r" style={light ? { color: '#fff' } : undefined}>Rakt</span>
          <span className="s" style={light ? { color: '#f3b3be' } : undefined}>Setu</span>
        </b>
        {tagline && <small>{tagline} · <span lang="kn">ರಕ್ತಸೇತು</span></small>}
      </div>
    </Link>
  );
}
