import { useEffect } from 'react';
import { io } from 'socket.io-client';
import { TOKEN_KEY } from './api';

let socket = null;
function getSocket() {
  const token = localStorage.getItem(TOKEN_KEY);
  if (socket && socket.auth?.token !== token) {
    socket.disconnect();
    socket = null;
  }
  if (!socket) socket = io({ auth: { token }, transports: ['websocket', 'polling'] });
  return socket;
}

/** Call `onChange` whenever the server says something relevant changed. */
export function useLive(events, onChange, requestId) {
  useEffect(() => {
    const s = getSocket();
    if (requestId) s.emit('watch:request', requestId);
    const handler = () => onChange();
    events.forEach((e) => s.on(e, handler));
    // Fallback in case the socket drops: refresh every 20 s
    const timer = setInterval(onChange, 20000);
    return () => {
      events.forEach((e) => s.off(e, handler));
      if (requestId) s.emit('unwatch:request', requestId);
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestId, events.join(',')]);
}
