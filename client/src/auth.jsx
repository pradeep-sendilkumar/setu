import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import i18n from './i18n';
import { api, TOKEN_KEY } from './api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!localStorage.getItem(TOKEN_KEY)) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get('/me');
      setUser(data);
      return data;
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const signIn = (token, u) => {
    localStorage.setItem(TOKEN_KEY, token);
    setUser(u);
  };
  const signOut = () => {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
  };

  // Save language choice to the account so SMS come in the same language
  const setLang = async (lang) => {
    i18n.changeLanguage(lang);
    localStorage.setItem('raktsetu_lang', lang);
    if (user) {
      const { data } = await api.patch('/me', { lang });
      setUser(data);
    }
  };

  const update = (u) => setUser(u);

  return <AuthContext.Provider value={{ user, loading, signIn, signOut, refresh, setLang, update }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
