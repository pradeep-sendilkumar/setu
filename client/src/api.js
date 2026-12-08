import axios from 'axios';

export const TOKEN_KEY = 'raktsetu_token';

export const api = axios.create({ baseURL: '/api/v1' });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

/** Turn any API error into one readable sentence. */
export function errorText(err) {
  const data = err?.response?.data;
  if (data?.fields) {
    const first = Object.entries(data.fields)[0];
    if (first) return `${first[0]}: ${first[1][0]}`;
  }
  return data?.error || (err?.response ? 'Something went wrong' : 'Cannot reach the server. Is it running?');
}
