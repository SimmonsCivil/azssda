const pageSize = 30;
const source = 'https://www.planningportal.nsw.gov.au/major-projects/projects';
const byId = (id) => document.getElementById(id);
const filters = {
  query: byId('query'),
  status: byId('status'),
  lga: byId('council'),
  case_type: byId('type'),
};
const sort = byId('sort');
const count = byId('count');
const reset = byId('reset');
const table = byId('projects');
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

let projects = [];
let results = [];
let page = 0;

function populateOptions(select, key) {
  const values = [...new Set(projects.map((project) => project[key]).filter(Boolean))].sort(alpha.compare);
  for (const value of values) {
    select.add(new Option(value, value));
  }
}

function statusClass(value) {
  if (/exhibition/i.test(value)) return 'exhibition';
  if (/assessment|recommendation|response to submissions/i.test(value)) return 'assessment';
  if (/determination/i.test(value)) return 'determined';
  return '';
}

function projectRow(project) {
  const row = document.createElement('tr');
  const title = row.insertCell();
  title.className = 'project';
  const link = document.createElement('a');
  link.href = project.url.startsWith(source + '/') ? project.url : source;
  link.textContent = project.title;
  title.append(link);

  const metadata = [project.app_no, project.address].filter(Boolean).join(' · ');
  if (metadata) {
    const details = document.createElement('span');
    details.className = 'meta';
    details.textContent = metadata;
    title.append(details);
  }

  const status = document.createElement('span');
  status.className = 'stage ' + statusClass(project.status);
  status.textContent = project.status || 'Unspecified';
  row.insertCell().append(status);
  row.insertCell().textContent = project.lga || '—';
  row.insertCell().textContent = project.case_type || '—';
  return row;
}

function showPage() {
  const start = page * pageSize;
  const pages = Math.ceil(results.length / pageSize);
  table.replaceChildren(...results.slice(start, start + pageSize).map(projectRow));
  byId('empty').hidden = results.length > 0;
  pagination.hidden = pages <= 1;
  const label = results.length === 1 ? 'project' : 'projects';
  count.textContent = results.length > 0
    ? `${number.format(start + 1)}–${number.format(Math.min(start + pageSize, results.length))} of ${number.format(results.length)} ${label}`
    : '0 projects';
  byId('page').textContent = `Page ${number.format(page + 1)} of ${number.format(pages)}`;
  previous.disabled = page === 0;
  next.disabled = page + 1 >= pages;
}

function applyFilters() {
  const query = filters.query.value.trim().toLocaleLowerCase('en-AU');
  const words = query ? query.split(/\s+/) : [];
  const exact = Object.entries(filters).filter(([key, select]) => key !== 'query' && select.value);
  results = projects.filter((project) =>
    exact.every(([key, select]) => project[key] === select.value) &&
    words.every((word) => project.search.includes(word))
  );
  if (sort.value === 'title') {
    results.sort((left, right) => alpha.compare(left.title, right.title));
  }
  reset.hidden = !query && exact.length === 0 && sort.value === 'portal';
  page = 0;
  showPage();
}

function changePage(offset) {
  page += offset;
  showPage();
  const target = (offset > 0 && !next.disabled) || previous.disabled ? next : previous;
  target.focus({ preventScroll: true });
  byId('count').scrollIntoView({ block: 'nearest' });
}

async function start() {
  try {
    const response = await fetch('data/projects.json', { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const snapshot = await response.json();
    projects = snapshot.projects.map((project) => ({
      ...project,
      search: Object.values(project).join(' ').toLocaleLowerCase('en-AU'),
    }));
    const updated = date.format(new Date(snapshot.updated_at)) + ' Sydney time';
    const summary = snapshot.complete
      ? `Last refreshed ${updated}`
      : `Preview of ${number.format(projects.length)} listings · Portal total ${number.format(snapshot.portal_total)} · Captured ${updated}`;
    byId('snapshot').textContent = summary;
  } catch (error) {
    console.error('Unable to open the project snapshot', error);
    byId('snapshot').textContent = 'The project snapshot is unavailable. View the current listings on the NSW Planning Portal.';
    return;
  }

  for (const [key, select] of Object.entries(filters)) {
    if (key !== 'query') populateOptions(select, key);
    select.disabled = false;
    select.addEventListener(key === 'query' ? 'input' : 'change', applyFilters);
  }
  sort.disabled = false;
  sort.addEventListener('change', applyFilters);
  byId('filters').addEventListener('submit', (event) => event.preventDefault());
  reset.addEventListener('click', () => {
    byId('filters').reset();
    sort.value = 'portal';
    applyFilters();
    filters.query.focus();
  });
  previous.addEventListener('click', () => changePage(-1));
  next.addEventListener('click', () => changePage(1));
  applyFilters();
}

start();
