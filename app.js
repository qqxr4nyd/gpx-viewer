'use strict';

const EARTH_RADIUS_M = 6371000;
const ELEVATION_THRESHOLD_M = 3;

function toRadians(degrees) {
  return degrees * Math.PI / 180;
}

function haversineMeters(a, b) {
  const dLat = toRadians(b.lat - a.lat);
  const dLon = toRadians(b.lon - a.lon);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function elevationTotals(points, threshold = ELEVATION_THRESHOLD_M) {
  let gain = 0;
  let loss = 0;
  let reference = null;

  for (const point of points) {
    if (!Number.isFinite(point.ele)) continue;
    if (reference === null) {
      reference = point.ele;
      continue;
    }
    const diff = point.ele - reference;
    if (Math.abs(diff) >= threshold) {
      if (diff > 0) gain += diff;
      else loss += -diff;
      reference = point.ele;
    }
  }

  return { gain, loss };
}

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

function formatElevation(meters) {
  return Number.isFinite(meters) ? `${Math.round(meters)} m` : '—';
}

function formatDuration(milliseconds) {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '—';
  const totalMinutes = Math.round(milliseconds / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}分`;
  return `${hours}時間${String(minutes).padStart(2, '0')}分`;
}

function childText(element, localName) {
  for (const child of element.children || []) {
    if (child.localName === localName) return child.textContent.trim();
  }
  return '';
}

function descendants(root, localName) {
  if (root.getElementsByTagNameNS) {
    return [...root.getElementsByTagNameNS('*', localName)];
  }
  return [...root.getElementsByTagName(localName)];
}

function parsePoint(element) {
  const lat = Number(element.getAttribute('lat'));
  const lon = Number(element.getAttribute('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const eleText = childText(element, 'ele');
  const timeText = childText(element, 'time');
  const time = timeText ? Date.parse(timeText) : NaN;

  return {
    lat,
    lon,
    ele: eleText === '' ? NaN : Number(eleText),
    time: Number.isFinite(time) ? time : NaN,
    name: childText(element, 'name'),
  };
}

function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (descendants(doc, 'parsererror').length > 0) {
    throw new Error('GPXとして読み取れませんでした。XMLの形式を確認してください。');
  }

  const segments = [];

  for (const segment of descendants(doc, 'trkseg')) {
    const points = descendants(segment, 'trkpt').map(parsePoint).filter(Boolean);
    if (points.length > 0) segments.push({ type: 'track', points });
  }

  for (const route of descendants(doc, 'rte')) {
    const points = descendants(route, 'rtept').map(parsePoint).filter(Boolean);
    if (points.length > 0) {
      segments.push({ type: 'route', name: childText(route, 'name'), points });
    }
  }

  const waypoints = descendants(doc, 'wpt').map(parsePoint).filter(Boolean);
  const metadata = descendants(doc, 'metadata')[0];
  const track = descendants(doc, 'trk')[0];
  const title = (metadata && childText(metadata, 'name')) ||
    (track && childText(track, 'name')) || '';

  if (segments.length === 0 && waypoints.length === 0) {
    throw new Error('表示できるトラック、ルート、ウェイポイントがありません。');
  }

  return { title, segments, waypoints };
}

function summarize(parsed) {
  let distance = 0;
  let gain = 0;
  let loss = 0;
  let minEle = Infinity;
  let maxEle = -Infinity;
  let firstTime = Infinity;
  let lastTime = -Infinity;
  let pointCount = 0;
  const profile = [];

  for (const segment of parsed.segments) {
    let segmentDistance = 0;
    segment.points.forEach((point, index) => {
      pointCount += 1;
      if (index > 0) {
        const step = haversineMeters(segment.points[index - 1], point);
        segmentDistance += step;
        distance += step;
      }
      if (Number.isFinite(point.ele)) {
        minEle = Math.min(minEle, point.ele);
        maxEle = Math.max(maxEle, point.ele);
        profile.push({ distance, ele: point.ele, point });
      }
      if (Number.isFinite(point.time)) {
        firstTime = Math.min(firstTime, point.time);
        lastTime = Math.max(lastTime, point.time);
      }
    });

    const totals = elevationTotals(segment.points);
    gain += totals.gain;
    loss += totals.loss;
    segment.distance = segmentDistance;
  }

  for (const waypoint of parsed.waypoints) {
    if (Number.isFinite(waypoint.ele)) {
      minEle = Math.min(minEle, waypoint.ele);
      maxEle = Math.max(maxEle, waypoint.ele);
    }
  }

  return {
    distance,
    gain,
    loss,
    minEle: minEle === Infinity ? NaN : minEle,
    maxEle: maxEle === -Infinity ? NaN : maxEle,
    duration: firstTime === Infinity ? NaN : lastTime - firstTime,
    pointCount,
    profile,
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    haversineMeters,
    elevationTotals,
    formatDistance,
    formatDuration,
  };
}

if (typeof document !== 'undefined') {
  const $ = (id) => document.getElementById(id);
  const dropZone = $('drop-zone');
  const fileInput = $('file-input');
  const status = $('status');
  const title = $('track-title');
  const profileCanvas = $('profile');
  const profileEmpty = $('profile-empty');

  const map = L.map('map').setView([33.84, 132.77], 11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);

  let layerGroup = L.layerGroup().addTo(map);
  let hoverMarker = null;
  let currentProfile = [];

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle('error', isError);
  }

  function setStats(summary, parsed) {
    $('stat-distance').textContent = formatDistance(summary.distance);
    $('stat-gain').textContent = formatElevation(summary.gain);
    $('stat-loss').textContent = formatElevation(summary.loss);
    $('stat-max').textContent = formatElevation(summary.maxEle);
    $('stat-min').textContent = formatElevation(summary.minEle);
    $('stat-duration').textContent = formatDuration(summary.duration);
    $('stat-points').textContent = `${summary.pointCount.toLocaleString()} 点`;
    $('stat-waypoints').textContent = `${parsed.waypoints.length.toLocaleString()} 件`;
  }

  function drawProfile(profile) {
    currentProfile = profile;
    const rect = profileCanvas.getBoundingClientRect();
    const scale = window.devicePixelRatio || 1;
    profileCanvas.width = Math.max(1, Math.round(rect.width * scale));
    profileCanvas.height = Math.max(1, Math.round(rect.height * scale));

    const ctx = profileCanvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.clearRect(0, 0, rect.width, rect.height);

    if (profile.length < 2) {
      profileEmpty.hidden = false;
      return;
    }
    profileEmpty.hidden = true;

    const padding = { left: 48, right: 14, top: 14, bottom: 28 };
    const width = rect.width - padding.left - padding.right;
    const height = rect.height - padding.top - padding.bottom;
    const maxDistance = Math.max(...profile.map((p) => p.distance), 1);
    let minEle = Math.min(...profile.map((p) => p.ele));
    let maxEle = Math.max(...profile.map((p) => p.ele));
    if (maxEle - minEle < 10) {
      maxEle += 5;
      minEle -= 5;
    }
    const elePadding = (maxEle - minEle) * 0.08;
    maxEle += elePadding;
    minEle -= elePadding;

    const x = (distance) => padding.left + distance / maxDistance * width;
    const y = (ele) => padding.top + (maxEle - ele) / (maxEle - minEle) * height;

    ctx.strokeStyle = '#d7dde3';
    ctx.fillStyle = '#5b6770';
    ctx.font = '12px system-ui, sans-serif';
    ctx.lineWidth = 1;

    for (let i = 0; i <= 4; i += 1) {
      const ele = minEle + (maxEle - minEle) * i / 4;
      const yy = y(ele);
      ctx.beginPath();
      ctx.moveTo(padding.left, yy);
      ctx.lineTo(rect.width - padding.right, yy);
      ctx.stroke();
      ctx.fillText(`${Math.round(ele)}m`, 4, yy + 4);
    }

    ctx.fillText('0', padding.left, rect.height - 8);
    const distanceLabel = formatDistance(maxDistance);
    ctx.fillText(distanceLabel, rect.width - padding.right - ctx.measureText(distanceLabel).width, rect.height - 8);

    ctx.beginPath();
    profile.forEach((p, index) => {
      if (index === 0) ctx.moveTo(x(p.distance), y(p.ele));
      else ctx.lineTo(x(p.distance), y(p.ele));
    });
    ctx.strokeStyle = '#16794c';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.lineTo(x(profile[profile.length - 1].distance), padding.top + height);
    ctx.lineTo(x(profile[0].distance), padding.top + height);
    ctx.closePath();
    ctx.fillStyle = 'rgba(22, 121, 76, 0.14)';
    ctx.fill();

    profileCanvas._plot = { padding, width, maxDistance };
  }

  function showParsed(parsed, sourceName) {
    const summary = summarize(parsed);
    layerGroup.clearLayers();
    hoverMarker = null;

    const bounds = [];
    for (const segment of parsed.segments) {
      const latLngs = segment.points.map((p) => [p.lat, p.lon]);
      bounds.push(...latLngs);
      L.polyline(latLngs, {
        color: segment.type === 'route' ? '#2563eb' : '#d9480f',
        weight: 4,
        opacity: 0.9,
      }).addTo(layerGroup);

      if (latLngs.length > 0) {
        L.circleMarker(latLngs[0], { radius: 6, color: '#16794c', fillOpacity: 1 })
          .bindTooltip('開始')
          .addTo(layerGroup);
        L.circleMarker(latLngs[latLngs.length - 1], { radius: 6, color: '#b42318', fillOpacity: 1 })
          .bindTooltip('終了')
          .addTo(layerGroup);
      }
    }

    for (const waypoint of parsed.waypoints) {
      bounds.push([waypoint.lat, waypoint.lon]);
      const label = waypoint.name || 'ウェイポイント';
      const ele = Number.isFinite(waypoint.ele) ? `<br>${Math.round(waypoint.ele)} m` : '';
      L.marker([waypoint.lat, waypoint.lon])
        .bindPopup(`<strong>${escapeHtml(label)}</strong>${ele}`)
        .addTo(layerGroup);
    }

    if (bounds.length === 1) map.setView(bounds[0], 15);
    else if (bounds.length > 1) map.fitBounds(bounds, { padding: [28, 28] });

    title.textContent = parsed.title || sourceName || 'GPX';
    setStats(summary, parsed);
    drawProfile(summary.profile);
    setStatus(`${sourceName || 'GPX'} を表示しています。ファイルはブラウザ内だけで処理しました。`);
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  async function loadFile(file) {
    if (!file) return;
    try {
      setStatus(`${file.name} を読み込んでいます…`);
      const text = await file.text();
      showParsed(parseGpx(text), file.name);
    } catch (error) {
      setStatus(error.message || 'GPXを読み取れませんでした。', true);
    }
  }

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener('change', () => loadFile(fileInput.files[0]));

  for (const eventName of ['dragenter', 'dragover']) {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.add('dragging');
    });
  }
  for (const eventName of ['dragleave', 'drop']) {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.remove('dragging');
    });
  }
  dropZone.addEventListener('drop', (event) => {
    loadFile(event.dataTransfer.files[0]);
  });

  $('sample-button').addEventListener('click', async () => {
    try {
      setStatus('サンプルを読み込んでいます…');
      const response = await fetch('sample/sample.gpx');
      if (!response.ok) throw new Error('サンプルGPXを取得できませんでした。');
      showParsed(parseGpx(await response.text()), 'sample.gpx');
    } catch (error) {
      setStatus(error.message || 'サンプルを読み取れませんでした。', true);
    }
  });

  profileCanvas.addEventListener('pointermove', (event) => {
    if (currentProfile.length < 2 || !profileCanvas._plot) return;
    const rect = profileCanvas.getBoundingClientRect();
    const { padding, width, maxDistance } = profileCanvas._plot;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left - padding.left) / width));
    const targetDistance = ratio * maxDistance;
    let nearest = currentProfile[0];
    for (const item of currentProfile) {
      if (Math.abs(item.distance - targetDistance) < Math.abs(nearest.distance - targetDistance)) {
        nearest = item;
      }
    }

    const latLng = [nearest.point.lat, nearest.point.lon];
    if (!hoverMarker) {
      hoverMarker = L.circleMarker(latLng, {
        radius: 7,
        color: '#111827',
        fillColor: '#facc15',
        fillOpacity: 1,
      }).addTo(layerGroup);
    } else {
      hoverMarker.setLatLng(latLng);
    }
    hoverMarker.bindTooltip(
      `${formatDistance(nearest.distance)} / ${formatElevation(nearest.ele)}`,
      { permanent: false },
    ).openTooltip();
  });

  window.addEventListener('resize', () => drawProfile(currentProfile));
  drawProfile([]);
}
