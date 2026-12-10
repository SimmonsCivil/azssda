const pageSize = 36;
const source = 'https://www.planningportal.nsw.gov.au/major-projects/projects';
const imagery = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
const stages = {
  early: 'Early (SEARs / EIS)',
  exhibition: 'On exhibition',
  assessment: 'Assessment',
  determined: 'Determined',
  withdrawn: 'Withdrawn',
  other: 'Other',
};
const byId = (id) => document.getElementById(id);
const filters = {
  query: byId('query'),
  status: byId('status'),
  lga: byId('council'),
  case_type: byId('type'),
};
const sort = byId('sort');
const mods = byId('mods');
const documents = byId('documents');
const grid = byId('projects');
const pagination = byId('pagination');
const previous = byId('prev');
const next = byId('next');
const number = new Intl.NumberFormat('en-AU');
const date = new Intl.DateTimeFormat('en-AU', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Australia/Sydney',
});
const alpha = new Intl.Collator('en-AU', { numeric: true, sensitivity: 'base' });
const defaultStages = Object.keys(stages).filter((stage) => stage !== 'withdrawn');
const activeStages = new Set(defaultStages);

let projects = [];
let results = [];
let page = 0;
let view = 'home';
let map;
let markerLayer;
let loadMap;

function node(tag, className, label = '') {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (label) element.textContent = label;
  return element;
}

function projectLink(project, name, className) {
  const link = node('a', className, name);
  link.href = project.url.startsWith(source + '/') ? project.url : source;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function stageFor(status) {
  if (/withdrawn|refused|rejected|cancel/i.test(status)) return 'withdrawn';
  if (/response to submissions|collate submissions|assessment|recommendation/i.test(status)) return 'assessment';
  if (/arrange exhibition/i.test(status)) return 'early';
  if (/exhibition/i.test(status)) return 'exhibition';
  if (/determin|approved/i.test(status)) return 'determined';
  if (/sears|prepare eis|review application|prepare mod|scoping|pre.?lodg/i.test(status)) return 'early';
  return 'other';
}

function isModification(project) {
  return /modification|part4mod|\bmod\b/i.test(project.case_type) || /^\s*mod[\s-]*\d/i.test(project.title);
}

function hasCoordinates(project) {
  return Number.isFinite(project.lat) && Number.isFinite(project.lon);
}

function distanceFromBlacktown(lat, lon) {
  const radians = Math.PI / 180;
  const blacktown = { lat: -33.771, lon: 150.906 };
  const halfLat = (lat - blacktown.lat) * radians / 2;
  const halfLon = (lon - blacktown.lon) * radians / 2;
  const angle = Math.sin(halfLat) ** 2 +
    Math.sin(halfLon) ** 2 * Math.cos(lat * radians) * Math.cos(blacktown.lat * radians);
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(angle)));
}

function aerial(project) {
  const dx = .0045;
  const dy = dx * 9 / 16 * Math.cos(project.lat * Math.PI / 180);
  const bbox = [project.lon - dx, project.lat - dy, project.lon + dx, project.lat + dy];
  const query = new URLSearchParams({
    bbox: bbox.join(','), bboxSR: '4326', imageSR: '3857', size: '480,270', format: 'jpg', f: 'image',
  });
  return `${imagery}/export?${query}`;
}

function projectCard(project) {
  const card = projectLink(project, '', 'project-card');
  card.setAttribute('aria-label', `${project.title} (opens in a new tab)`);
  const media = node('div', 'media');
  if (hasCoordinates(project)) {
    const image = node('img');
    const label = node('span', 'image-label', 'aerial');
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.addEventListener('error', () => {
      image.remove();
      label.remove();
    }, { once: true });
    image.src = aerial(project);
    media.append(image, label);
  }
  const identifier = project.app_no.match(/^[A-Z]{2,4}/i)?.[0].toUpperCase();
  if (identifier) media.append(node('span', 'case-badge', identifier));
  const status = node('span', `status-badge ${project.stage}`, project.status || 'Unspecified');
  status.title = status.textContent;
  media.append(status);

  const content = node('div', 'card-content');
  const distance = hasCoordinates(project) ? `${distanceFromBlacktown(project.lat, project.lon)} km` : '';
  const meta = [project.lga, distance, project.app_no].filter(Boolean).join(' · ');
  content.append(node('h2', 'card-title', project.title), node('p', 'meta', meta));
  if (project.development || project.case_type) {
    const tags = node('p', 'tags');
    for (const tag of new Set([project.development, project.case_type].filter(Boolean))) {
      tags.append(node('span', 'tag', tag));
    }
    content.append(tags);
  }
  const description = project.description || project.address;
  if (description) content.append(node('p', 'description', description));
  const footer = project.document_count
    ? `${number.format(project.document_count)} portal documents`
    : 'View project on portal ↗';
  content.append(node('p', 'card-footer', footer));

  card.append(media, content);
  return card;
}

function populateOptions(select, key) {
  const values = [...new Set(projects.map((project) => project[key]).filter(Boolean))].sort(alpha.compare);
  for (const value of values) select.add(new Option(value, value));
}

function renderStageControls(stageCounts) {
  const buttons = Object.entries(stages).map(([stage, label]) => {
    const button = node('button', `stage-chip ${stage}`);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(activeStages.has(stage)));
    button.dataset.stage = stage;
    const dot = node('span', 'dot');
    dot.setAttribute('aria-hidden', 'true');
    button.append(dot, document.createTextNode(label), node('small', '', number.format(stageCounts[stage] || 0)));
    return button;
  });
  const group = byId('stages');
  const focusedStage = group.contains(document.activeElement) ? document.activeElement.dataset.stage : undefined;
  group.replaceChildren(node('span', 'stage-label', 'STAGE'), ...buttons);
  if (focusedStage) group.querySelector(`[data-stage="${focusedStage}"]`)?.focus();
}

function showPage() {
  const start = page * pageSize;
  const pages = Math.ceil(results.length / pageSize);
  grid.replaceChildren(...results.slice(start, start + pageSize).map(projectCard));
  byId('empty').hidden = results.length > 0;
  pagination.hidden = pages <= 1;
  previous.disabled = page === 0;
  next.disabled = page + 1 >= pages;
  byId('page').textContent = `Page ${number.format(page + 1)} of ${number.format(pages)}`;
}

function refreshView() {
  if (view === 'map') void renderMap();
  else showPage();
}

function applyFilters() {
  const query = filters.query.value.trim().toLocaleLowerCase('en-AU');
  const words = query ? query.split(/\s+/) : [];
  const exact = Object.entries(filters).filter(([key, select]) => key !== 'query' && select.value);
  const eligible = projects.filter((project) =>
    (mods.checked || !project.isModification) &&
    (!documents.checked || project.document_count > 0) &&
    exact.every(([key, select]) => project[key] === select.value) &&
    words.every((word) => project.search.includes(word))
  );
  const stageCounts = {};
  for (const project of eligible) stageCounts[project.stage] = (stageCounts[project.stage] || 0) + 1;
  results = eligible.filter((project) => activeStages.has(project.stage));
  if (sort.value === 'title') results.sort((a, b) => alpha.compare(a.title, b.title));
  if (sort.value === 'featured') results.sort((a, b) => a.featured - b.featured);
  byId('count').textContent = `${number.format(results.length)} of ${number.format(projects.length)} projects`;
  renderStageControls(stageCounts);
  page = 0;
  refreshView();
}

function changePage(offset) {
  page += offset;
  showPage();
  const target = (offset > 0 && !next.disabled) || previous.disabled ? next : previous;
  target.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

function asset(tag, url, integrity) {
  return new Promise((resolve, reject) => {
    const element = node(tag);
    element.integrity = integrity;
    element.crossOrigin = 'anonymous';
    if (tag === 'link') {
      element.rel = 'stylesheet';
      element.href = url;
    } else {
      element.src = url;
    }
    element.addEventListener('load', resolve, { once: true });
    element.addEventListener('error', reject, { once: true });
    document.head.append(element);
  });
}

async function renderMap() {
  const status = byId('map-status');
  if (!map) {
    status.textContent = 'Loading map…';
    const leaflet = 'https://unpkg.com/leaflet@1.9.4/dist/';
    loadMap ||= Promise.all([
      asset('link', leaflet + 'leaflet.css', 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='),
      asset('script', leaflet + 'leaflet.js', 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='),
    ]);
    try {
      await loadMap;
    } catch {
      loadMap = undefined;
      status.textContent = 'The map is unavailable. Use Home or Search to browse projects.';
      return;
    }
    if (view !== 'map') return;
    if (!map) {
      map = window.L.map('map', { scrollWheelZoom: false }).setView([-32.7, 147.5], 6);
      map.attributionControl.setPrefix(false);
      window.L.tileLayer(imagery + '/tile/{z}/{y}/{x}', {
        attribution: 'Imagery © Esri and its imagery contributors',
        maxNativeZoom: 19,
      }).addTo(map);
      markerLayer = window.L.layerGroup().addTo(map);
    }
  }
  map.invalidateSize();
  markerLayer.clearLayers();
  const points = results.filter(hasCoordinates);
  for (const project of points) {
    const popup = projectLink(project, project.title);
    window.L.circleMarker([project.lat, project.lon], {
      radius: 6, color: '#fff', weight: 2, fillColor: '#1b6e3a', fillOpacity: 1,
    }).bindPopup(popup).addTo(markerLayer);
  }
  if (points.length) map.fitBounds(points.map((project) => [project.lat, project.lon]), { padding: [24, 24], maxZoom: 13 });
  status.textContent = `${number.format(points.length)} matching projects with portal locations`;
}

function setView(nextView) {
  view = nextView;
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  byId('project-view').hidden = view === 'map';
  byId('map-view').hidden = view !== 'map';
  byId('search').hidden = view !== 'search';
  refreshView();
  if (view === 'search') filters.query.focus();
}

async function readJson(name) {
  const response = await fetch(`data/${name}.json`, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Unable to load ${name}: HTTP ${response.status}`);
  return response.json();
}

async function start() {
  try {
    const [snapshot, details, featured] = await Promise.all([
      readJson('projects'),
      readJson('details').catch(() => ({})),
      readJson('featured').catch(() => []),
    ]);
    const order = new Map(featured.map((url, index) => [url, index]));
    const known = new Set(snapshot.projects.map((project) => project.url));
    const extra = snapshot.complete ? [] : featured.filter((url) => !known.has(url) && details[url])
      .map((url) => ({ ...details[url], url }));
    projects = [...snapshot.projects, ...extra].map((listed) => {
      const project = { ...details[listed.url], ...listed };
      project.status = project.status.replaceAll('&amp;', '&');
      const search = [project.app_no, project.title, project.address, project.lga, project.development, project.description]
        .filter(Boolean).join(' ').toLocaleLowerCase('en-AU');
      return {
        ...project, search,
        stage: stageFor(project.status),
        isModification: isModification(project),
        featured: order.get(project.url) ?? order.size,
      };
    });
    const updated = date.format(new Date(snapshot.updated_at)) + ' Sydney time';
    byId('snapshot').textContent = snapshot.complete ? `Last refreshed ${updated}` : `Preview · Captured ${updated}`;
  } catch (error) {
    console.error(error);
    byId('snapshot').textContent = 'Project snapshot unavailable';
    return;
  }

  for (const [key, select] of Object.entries(filters)) {
    if (key !== 'query') populateOptions(select, key);
    select.disabled = false;
    select.addEventListener(key === 'query' ? 'input' : 'change', applyFilters);
  }
  for (const control of [sort, mods, documents]) {
    control.disabled = false;
    control.addEventListener('change', applyFilters);
  }
  byId('stages').addEventListener('click', (event) => {
    const stage = event.target.closest('[data-stage]')?.dataset.stage;
    if (!stage) return;
    if (activeStages.has(stage)) activeStages.delete(stage);
    else activeStages.add(stage);
    applyFilters();
  });
  byId('search').addEventListener('submit', (event) => event.preventDefault());
  byId('clear-filters').addEventListener('click', () => {
    byId('search').reset();
    filters.lga.value = '';
    sort.value = 'featured';
    mods.checked = false;
    documents.checked = false;
    activeStages.clear();
    defaultStages.forEach((stage) => activeStages.add(stage));
    applyFilters();
    filters.query.focus();
  });
  for (const button of document.querySelectorAll('[data-view]')) {
    button.addEventListener('click', () => setView(button.dataset.view));
  }
  previous.addEventListener('click', () => changePage(-1));
  next.addEventListener('click', () => changePage(1));
  applyFilters();
}

start();
