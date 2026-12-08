import { MapContainer, TileLayer, Circle, CircleMarker, Marker, Tooltip } from 'react-leaflet';
import L from 'leaflet';
import { useTranslation } from 'react-i18next';

const COLORS = { accepted: '#1E8A4C', sent: '#C77700', declined: '#9AA0A8', closed: '#9AA0A8' };

const hospitalIcon = L.divIcon({
  className: '',
  html: '<div style="background:#5E1424;color:#fff;border-radius:8px;padding:3px 8px;font:700 12px Inter,sans-serif;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,.3);transform:translate(-50%,-50%);display:inline-block">🏥</div>',
  iconSize: [0, 0],
});

// Radar pulse at the hospital while donors are being searched
const radarIcon = L.divIcon({
  className: '',
  html: '<div class="radar"><span></span><span></span><span></span></div>',
  iconSize: [0, 0],
});

/** Move `km` from [lat,lng] along `bearing` degrees. */
function offset([lat, lng], km, bearing) {
  const b = (bearing * Math.PI) / 180;
  const dLat = (km * Math.cos(b)) / 111;
  const dLng = (km * Math.sin(b)) / (111 * Math.cos((lat * Math.PI) / 180));
  return [lat + dLat, lng + dLng];
}

/**
 * Rings around the hospital and one dot per alerted donor.
 * Donors are drawn at their real distance but a made-up direction, so the map
 * never reveals where anyone lives.
 */
export default function RingMap({ bank, rings, ringIndex, alerts, status, batch }) {
  const { t } = useTranslation();
  if (!bank?.location) return null;
  const center = [bank.location[1], bank.location[0]];
  const kmRings = (rings || []).filter((r) => r > 0);
  const maxKm = kmRings.length ? kmRings[kmRings.length - 1] : 15;
  const zoom = maxKm >= 15 ? 11 : 12;

  const ringStyle = (i) => {
    const active = status === 'searching';
    if (i < ringIndex || !active) return { color: '#1E8A4C', fillColor: '#1E8A4C', fillOpacity: 0.06, weight: 2 };
    if (i === ringIndex) return { color: '#D32F3A', fillColor: '#D32F3A', fillOpacity: 0.05, weight: 2.5, dashArray: '6 6' };
    return { color: '#8A7F84', fillOpacity: 0, weight: 1.5, dashArray: '4 6' };
  };

  const searching = status === 'searching';
  const inRing = ringIndex < kmRings.length;
  const ringText = inRing ? `${ringIndex === 0 ? 0 : kmRings[ringIndex - 1]}–${kmRings[ringIndex]} km` : t('track.wholeDistrict');
  return (
    <div className="map" style={{ position: 'relative' }}>
      {searching && (
        <div className="search-badge">
          <i />
          {t('track.searchingNow', { ring: ringText })}{batch ? ` · ${t('track.batchN', { n: batch })}` : ''}
        </div>
      )}
      <MapContainer center={center} zoom={zoom} scrollWheelZoom={false} style={{ height: '100%' }}>
        <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {kmRings
          .map((km, i) => (
            <Circle key={`${km}-${i === ringIndex && status === 'searching' ? 'on' : 'off'}`} className={i === ringIndex && status === 'searching' ? 'ring-active' : undefined} center={center} radius={km * 1000} pathOptions={ringStyle(i)}>
              <Tooltip direction="top" offset={[0, -4]}>
                {t('track.ring', { n: i + 1 })}: {i === 0 ? 0 : kmRings[i - 1]}–{km} km · {i < ringIndex ? t('track.ringDone') : i === ringIndex ? t('track.ringNow') : t('track.ringNext')}
              </Tooltip>
            </Circle>
          ))
          .reverse()}
        {searching && <Marker position={center} icon={radarIcon} interactive={false} />}
        <Marker position={center} icon={hospitalIcon}>
          <Tooltip permanent direction="right" offset={[12, 0]}>{bank.name}</Tooltip>
        </Marker>
        {alerts.map((a) => (
          <CircleMarker
            key={`${a.id}-${a.status}`}
            center={offset(center, a.distanceKm || 0.5, a.bearing)}
            radius={7}
            className={a.status === 'sent' && searching ? 'dot-blink' : undefined}
            pathOptions={{ color: '#fff', weight: 2, fillColor: COLORS[a.status] || '#9AA0A8', fillOpacity: 1 }}
          >
            <Tooltip>#{a.donorCode} · {a.distanceKm} km · {t(`alertStatus.${a.status}`)}</Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  );
}
