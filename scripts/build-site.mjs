import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, ROOT_DIR } from './fetch-models.mjs';
import { LIVE_MODELS_PATH, CHANGELOG_PATH } from './qa-gate.mjs';

export const DIST_DIR = path.join(ROOT_DIR, 'dist');

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function formatPrice(val) {
  if (!Number.isFinite(val)) return '—';
  if (val === 0) return 'Free';
  if (val < 0.01) return `$${val.toFixed(4)}`;
  if (val < 1) return `$${val.toFixed(3)}`;
  return `$${val.toFixed(2)}`;
}

function formatContext(ctx) {
  if (!ctx || ctx <= 0) return '—';
  if (ctx >= 1_000_000) return `${(ctx / 1_000_000).toFixed(ctx % 1_000_000 === 0 ? 0 : 1)}M`;
  if (ctx >= 1_000) return `${Math.round(ctx / 1_000)}K`;
  return String(ctx);
}

function pickDefaultCompareIds(models) {
  const preferredPatterns = [
    /^openai\/gpt-4o-mini$/,
    /^anthropic\/claude-3\.5-sonnet/,
    /^anthropic\/claude-sonnet-4/,
    /^google\/gemini-2\.5-flash$/,
    /^google\/gemini-2\.5-pro$/,
    /^deepseek\/deepseek-chat/,
    /^openai\/gpt-4\.1-mini/,
    /^openai\/gpt-5-mini/
  ];
  const picked = [];
  for (const rx of preferredPatterns) {
    const match = models.find((m) => !m.isFree && rx.test(m.id) && !picked.includes(m.id));
    if (match) picked.push(match.id);
    if (picked.length === 4) break;
  }
  for (const m of models) {
    if (picked.length >= 4) break;
    if (!m.isFree && m.blendedPer1M >= 0.1 && !picked.includes(m.id)) {
      picked.push(m.id);
    }
  }
  return picked.slice(0, 4);
}

function buildStyles() {
  return `
:root {
  color-scheme: light dark;
  --bg: light-dark(#f8fafc, #0b1120);
  --surface: light-dark(#ffffff, #111827);
  --surface-2: light-dark(#f1f5f9, #1e293b);
  --border: light-dark(#e2e8f0, #273449);
  --text: light-dark(#0f172a, #f1f5f9);
  --muted: light-dark(#475569, #94a3b8);
  --brand: light-dark(#0f766e, #2dd4bf);
  --brand-strong: light-dark(#115e59, #5eead4);
  --brand-soft: light-dark(#ccfbf1, #134e4a);
  --brand-ink: light-dark(#ffffff, #042f2e);
  --accent-amber: light-dark(#b45309, #fbbf24);
  --accent-emerald: light-dark(#047857, #34d399);
  --accent-rose: light-dark(#be123c, #fb7185);
  --shadow: light-dark(0 1px 3px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(0, 0, 0, 0.35));
  --radius: 12px;
  --font-sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

:root:has(> head > meta[name="color-scheme"][content="dark"]) {
  color-scheme: dark;
}
:root:has(> head > meta[name="color-scheme"][content="light"]) {
  color-scheme: light;
}

*, *::before, *::after {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-sans);
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}

body {
  accent-color: var(--brand);
}

a {
  color: var(--brand);
  text-decoration: none;
}
a:hover {
  text-decoration: underline;
}

.sr-only {
  position: absolute !important;
  clip-path: inset(50%) !important;
  overflow: hidden !important;
  width: 1px !important;
  height: 1px !important;
  margin: -1px !important;
  padding: 0 !important;
  border: 0 !important;
  white-space: nowrap !important;
}

.container {
  width: min(1240px, 100% - 2rem);
  margin-inline: auto;
}

/* Header */
.site-header {
  position: sticky;
  top: 0;
  z-index: 30;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.header-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  min-height: 64px;
  padding-block: 0.6rem;
  flex-wrap: wrap;
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  color: var(--text);
  font-weight: 800;
  font-size: 1.08rem;
  letter-spacing: -0.02em;
}
.brand:hover { text-decoration: none; }

.brand-mark {
  width: 32px;
  height: 32px;
  border-radius: 9px;
  background: var(--brand);
  color: var(--brand-ink);
  display: grid;
  place-items: center;
  font-family: var(--font-mono);
  font-weight: 800;
  font-size: 0.9rem;
}

.header-nav {
  display: flex;
  align-items: center;
  gap: 0.85rem;
  flex-wrap: wrap;
}

.nav-link {
  color: var(--muted);
  font-size: 0.9rem;
  font-weight: 600;
  padding: 0.35rem 0.55rem;
  border-radius: 8px;
}
.nav-link:hover {
  color: var(--text);
  background: var(--surface-2);
  text-decoration: none;
}

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 38px;
  padding: 0.45rem 0.9rem;
  border-radius: 9px;
  font-weight: 600;
  font-size: 0.88rem;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
}
.btn:hover {
  background: var(--surface-2);
  text-decoration: none;
}
.btn:focus-visible, input:focus-visible, select:focus-visible, th button:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}

.btn-primary {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--brand-ink);
}
.btn-primary:hover {
  background: var(--brand-strong);
  border-color: var(--brand-strong);
}

/* Two-state theme toggle icons keyed off color-scheme */
.theme-toggle .icon-to-light { display: none; }
.theme-toggle .icon-to-dark { display: inline-flex; align-items: center; gap: 0.35rem; }
@media (prefers-color-scheme: dark) {
  .theme-toggle .icon-to-dark { display: none; }
  .theme-toggle .icon-to-light { display: inline-flex; align-items: center; gap: 0.35rem; }
}
:root:has(> head > meta[name="color-scheme"][content="dark"]) .theme-toggle .icon-to-dark { display: none; }
:root:has(> head > meta[name="color-scheme"][content="dark"]) .theme-toggle .icon-to-light { display: inline-flex; align-items: center; gap: 0.35rem; }
:root:has(> head > meta[name="color-scheme"][content="light"]) .theme-toggle .icon-to-light { display: none; }
:root:has(> head > meta[name="color-scheme"][content="light"]) .theme-toggle .icon-to-dark { display: inline-flex; align-items: center; gap: 0.35rem; }

/* Hero */
.hero {
  padding-block: 2.2rem 1.4rem;
}

.hero-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.25rem 0.7rem;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-strong);
  margin-bottom: 0.85rem;
}

.dot-live {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent-emerald);
}

h1 {
  margin: 0 0 0.65rem;
  font-size: clamp(1.7rem, 3.2vw, 2.55rem);
  line-height: 1.15;
  letter-spacing: -0.03em;
}

.hero-sub {
  margin: 0 0 1.35rem;
  color: var(--muted);
  max-width: 72ch;
  font-size: 1.02rem;
}

/* KPI Grid */
.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 0.9rem;
  margin-bottom: 1.8rem;
}

.kpi-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1rem 1.15rem;
  box-shadow: var(--shadow);
}

.kpi-label {
  font-size: 0.78rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
}

.kpi-value {
  font-size: 1.55rem;
  font-weight: 800;
  font-family: var(--font-mono);
  margin-top: 0.2rem;
  letter-spacing: -0.02em;
}

.kpi-meta {
  font-size: 0.82rem;
  color: var(--muted);
  margin-top: 0.15rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Panels */
.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.35rem;
  box-shadow: var(--shadow);
  margin-bottom: 1.8rem;
}

section[id] {
  scroll-margin-top: 80px;
}

.panel-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  margin-bottom: 1.1rem;
}

h2 {
  margin: 0;
  font-size: 1.3rem;
  letter-spacing: -0.02em;
}

.panel-sub {
  margin: 0.25rem 0 0;
  color: var(--muted);
  font-size: 0.9rem;
}

/* Calculator */
.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 1.1rem;
}

.pill {
  padding: 0.35rem 0.75rem;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}
.pill[aria-pressed="true"], .pill.active {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--brand-ink);
}

.calc-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1.35fr);
  gap: 1.4rem;
  align-items: start;
}

@media (max-width: 880px) {
  .calc-grid {
    grid-template-columns: 1fr;
  }
}

.control-group {
  margin-bottom: 1rem;
}

.control-label {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  font-size: 0.88rem;
  font-weight: 600;
  margin-bottom: 0.35rem;
}

.control-val {
  font-family: var(--font-mono);
  color: var(--brand);
  font-weight: 700;
}

input[type="range"] {
  width: 100%;
  min-height: 28px;
  cursor: pointer;
}

/* Progressive enhancement fallback for browsers without accent-color */
@supports not (accent-color: auto) {
  input[type="range"] {
    -webkit-appearance: none;
    appearance: none;
    background: transparent;
  }
  input[type="range"]::-webkit-slider-runnable-track {
    width: 100%;
    height: 8px;
    border-radius: 4px;
    background: linear-gradient(to right, var(--brand) var(--progress, 50%), var(--border) var(--progress, 50%));
  }
  input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    height: 18px;
    width: 18px;
    border-radius: 50%;
    background: var(--brand);
    margin-top: -5px;
  }
}

.select-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.65rem;
  margin-top: 0.75rem;
}

@media (max-width: 560px) {
  .select-grid { grid-template-columns: 1fr; }
}

select, input[type="search"] {
  width: 100%;
  min-height: 38px;
  padding: 0.45rem 0.65rem;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text);
  font-size: 0.88rem;
  font-family: inherit;
}

.results-summary {
  background: var(--brand-soft);
  border: 1px solid var(--brand);
  border-radius: 10px;
  padding: 0.85rem 1rem;
  margin-bottom: 1rem;
  font-size: 0.92rem;
}
.results-summary strong {
  color: var(--brand-strong);
}

.bar-list {
  display: grid;
  gap: 0.75rem;
}

.bar-item {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.8rem 0.95rem;
}

.bar-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 0.6rem;
  flex-wrap: wrap;
}

.bar-name {
  font-weight: 700;
  font-size: 0.95rem;
}

.bar-cost {
  font-family: var(--font-mono);
  font-weight: 800;
  font-size: 1.05rem;
}

.bar-meta {
  font-size: 0.8rem;
  color: var(--muted);
  margin-top: 0.15rem;
}

.bar-track {
  height: 9px;
  background: var(--border);
  border-radius: 999px;
  overflow: hidden;
  margin-top: 0.55rem;
}

.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--brand);
  transition: width 0.2s ease;
}
.bar-item.best .bar-fill {
  background: var(--accent-emerald);
}

/* Directory Controls */
.filter-bar {
  display: grid;
  grid-template-columns: minmax(220px, 1.4fr) minmax(170px, 0.8fr) auto;
  gap: 0.75rem;
  align-items: center;
  margin-bottom: 0.9rem;
}
@media (max-width: 820px) {
  .filter-bar { grid-template-columns: 1fr; }
}

.chip-group {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}

.directory-meta {
  font-size: 0.84rem;
  color: var(--muted);
  margin-bottom: 0.7rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}

/* Responsive & Sortable Table (following modern-web-guidance) */
.table-wrapper {
  overflow: auto;
  max-inline-size: 100%;
  max-block-size: min(640px, 72vh);
  border: 1px solid var(--border);
  border-radius: 10px;
  container-type: inline-size;
}

table.models-table {
  width: 100%;
  min-inline-size: 760px;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 0.88rem;
}

table.models-table caption {
  text-align: left;
  padding: 0.6rem 0.9rem;
  font-size: 0.82rem;
  color: var(--muted);
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
}

table.models-table thead {
  position: sticky;
  inset-block-start: 0;
  z-index: 2;
  background: var(--surface-2);
}

table.models-table th,
table.models-table td {
  padding: 0.65rem 0.8rem;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: middle;
}

table.models-table th[data-type="number"],
table.models-table td.num {
  text-align: right;
  font-family: var(--font-mono);
  white-space: nowrap;
}

table.models-table thead th:has(> button) {
  padding: 0;
}

table.models-table thead th > button {
  width: 100%;
  min-height: 40px;
  padding: 0.65rem 0.8rem;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  cursor: pointer;
}

table.models-table thead th[data-type="number"] > button {
  justify-content: flex-end;
}

table.models-table thead th > button:hover {
  background: var(--border);
}

.sort-indicator {
  font-size: 0.72rem;
  opacity: 0.4;
}
th[aria-sort] .sort-indicator {
  opacity: 1;
  color: var(--brand);
}
th[aria-sort="ascending"] .sort-indicator::after { content: "▲"; }
th[aria-sort="descending"] .sort-indicator::after { content: "▼"; }
th:not([aria-sort]) .sort-indicator::after { content: "↕"; }

table.models-table tbody th {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  background: var(--surface);
  font-weight: 600;
  max-width: 290px;
}

table.models-table tbody tr:hover td,
table.models-table tbody tr:hover th {
  background: var(--surface-2);
}

.model-id {
  display: block;
  font-family: var(--font-mono);
  font-size: 0.75rem;
  color: var(--muted);
  font-weight: 400;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.badge {
  display: inline-block;
  padding: 0.14rem 0.45rem;
  border-radius: 6px;
  font-size: 0.72rem;
  font-weight: 700;
  font-family: var(--font-mono);
  background: var(--surface-2);
  color: var(--muted);
  border: 1px solid var(--border);
}
.badge.free {
  background: var(--brand-soft);
  color: var(--brand-strong);
  border-color: var(--brand);
}

.btn-mini {
  padding: 0.25rem 0.55rem;
  min-height: 28px;
  font-size: 0.76rem;
  border-radius: 7px;
}

/* Container-query stacked cards on narrow containers */
@container (width < 680px) {
  .table-wrapper {
    max-block-size: none;
  }
  table.models-table {
    min-inline-size: 0;
    --label-2: "Provider";
    --label-3: "Input / 1M";
    --label-4: "Output / 1M";
    --label-5: "Blended / 1M";
    --label-6: "Context";
    --label-7: "Capabilities";
    --label-8: "Compare";
  }
  table.models-table,
  table.models-table thead,
  table.models-table tbody,
  table.models-table tr,
  table.models-table th,
  table.models-table td {
    display: block;
  }
  table.models-table thead {
    display: none;
  }
  table.models-table tbody tr {
    margin: 0.7rem;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    background: var(--surface);
  }
  table.models-table tbody th {
    position: sticky;
    inset-block-start: 0;
    z-index: 2;
    max-width: none;
    background: var(--surface-2);
    border-bottom: 1px solid var(--border);
  }
  table.models-table td {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    text-align: right;
  }
  table.models-table td::before {
    font-family: var(--font-sans);
    font-weight: 600;
    color: var(--muted);
    text-align: left;
  }
  table.models-table td:nth-child(2)::before { content: var(--label-2); }
  table.models-table td:nth-child(3)::before { content: var(--label-3); }
  table.models-table td:nth-child(4)::before { content: var(--label-4); }
  table.models-table td:nth-child(5)::before { content: var(--label-5); }
  table.models-table td:nth-child(6)::before { content: var(--label-6); }
  table.models-table td:nth-child(7)::before { content: var(--label-7); }
  table.models-table td:nth-child(8)::before { content: var(--label-8); }
}

/* Provider Directory Grid & Changelog */
.provider-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(215px, 1fr));
  gap: 0.85rem;
}

.provider-card {
  display: block;
  padding: 0.95rem 1rem;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
}
.provider-card:hover {
  border-color: var(--brand);
  text-decoration: none;
}
.provider-card-title {
  font-weight: 700;
  font-size: 0.98rem;
}
.provider-card-meta {
  font-size: 0.82rem;
  color: var(--muted);
  margin-top: 0.25rem;
}

.changelog-list {
  display: grid;
  gap: 0.7rem;
}

.changelog-item {
  padding: 0.8rem 1rem;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  font-size: 0.88rem;
}

.faq-list {
  display: grid;
  gap: 0.75rem;
}
.faq-list details {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 0.85rem 1rem;
  background: var(--surface-2);
}
.faq-list summary {
  font-weight: 700;
  cursor: pointer;
}
.faq-list p {
  margin: 0.6rem 0 0;
  color: var(--muted);
  font-size: 0.92rem;
}

.site-footer {
  padding-block: 2rem 3rem;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.85rem;
}

.footer-inner {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.8rem;
}
`;
}

function renderHeader(config, relPrefix = './') {
  const cta = config.site.affiliateCta;
  return `
<header class="site-header">
  <div class="container header-inner">
    <a class="brand" href="${relPrefix}index.html">
      <span class="brand-mark" aria-hidden="true">$</span>
      <span>${escapeHtml(config.site.name)}</span>
    </a>
    <nav class="header-nav" aria-label="Primary navigation">
      <a class="nav-link" href="${relPrefix}index.html#calculator">Calculator</a>
      <a class="nav-link" href="${relPrefix}index.html#directory">All Models</a>
      <a class="nav-link" href="${relPrefix}index.html#providers">Providers</a>
      <a class="nav-link" href="${relPrefix}llms.txt">llms.txt</a>
      ${cta?.enabled ? `<a class="btn btn-primary" href="${escapeHtml(cta.url)}" target="_blank" rel="noopener noreferrer sponsored">${escapeHtml(cta.label)}</a>` : ''}
      <button type="button" class="btn theme-toggle" id="theme-toggle" aria-label="Toggle color scheme">
        <span class="icon-to-dark"><span aria-hidden="true">🌙</span><span>Dark</span></span>
        <span class="icon-to-light"><span aria-hidden="true">☀️</span><span>Light</span></span>
      </button>
    </nav>
  </div>
</header>`;
}

function renderThemeBootScript() {
  return `<meta name="color-scheme" content="light dark">
<script>
try {
  var savedScheme = localStorage.getItem("color-scheme");
  if (savedScheme === "light" || savedScheme === "dark") {
    document.querySelector('meta[name="color-scheme"]').content = savedScheme;
  }
} catch (e) {}
</script>`;
}

function renderThemeToggleScript() {
  return `
(function initThemeToggle() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const btn = document.getElementById('theme-toggle');
  if (!meta || !btn) return;
  const media = window.matchMedia('(prefers-color-scheme: dark)');

  function getStored() {
    try { return localStorage.getItem('color-scheme'); } catch { return null; }
  }
  function getSystem() {
    return media.matches ? 'dark' : 'light';
  }
  function applyScheme(value) {
    meta.content = value === 'light' || value === 'dark' ? value : 'light dark';
  }

  btn.addEventListener('click', () => {
    const stored = getStored();
    const rendered = stored === 'light' || stored === 'dark' ? stored : getSystem();
    const target = rendered === 'dark' ? 'light' : 'dark';
    const sys = getSystem();
    try {
      if (target === sys) {
        localStorage.removeItem('color-scheme');
        applyScheme('light dark');
      } else {
        localStorage.setItem('color-scheme', target);
        applyScheme(target);
      }
    } catch {
      applyScheme(target);
    }
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') applyScheme(e.newValue);
  });
})();`;
}

function renderTableRows(models, includeCompareBtn = true) {
  return models
    .map((m) => {
      const caps = [];
      if (m.isFree) caps.push('<span class="badge free">FREE</span>');
      if (m.supportsVision) caps.push('<span class="badge">Vision</span>');
      if (m.supportsTools) caps.push('<span class="badge">Tools</span>');
      if (m.supportsReasoning) caps.push('<span class="badge">Reason</span>');
      const capsHtml = caps.length > 0 ? caps.join(' ') : '<span class="badge">Text</span>';

      return `<tr data-id="${escapeHtml(m.id)}" data-provider="${escapeHtml(m.provider)}" data-free="${m.isFree ? '1' : '0'}" data-ctx="${m.contextLength}" data-vision="${m.supportsVision ? '1' : '0'}" data-search="${escapeHtml((m.name + ' ' + m.id + ' ' + m.providerLabel).toLowerCase())}">
  <th scope="row">${escapeHtml(m.name)}<span class="model-id">${escapeHtml(m.id)}</span></th>
  <td>${escapeHtml(m.providerLabel)}</td>
  <td class="num" data-value="${m.inputPer1M}">${formatPrice(m.inputPer1M)}</td>
  <td class="num" data-value="${m.outputPer1M}">${formatPrice(m.outputPer1M)}</td>
  <td class="num" data-value="${m.blendedPer1M}">${formatPrice(m.blendedPer1M)}</td>
  <td class="num" data-value="${m.contextLength}">${formatContext(m.contextLength)}</td>
  <td>${capsHtml}</td>
  ${includeCompareBtn ? `<td><button type="button" class="btn btn-mini js-add-compare" data-model-id="${escapeHtml(m.id)}">+ Calc</button></td>` : ''}
</tr>`;
    })
    .join('\n');
}

function buildMainIndexHtml({ config, payload, changelog, providerStats }) {
  const models = payload.models;
  const freeCount = models.filter((m) => m.isFree).length;
  const paidModels = models.filter((m) => !m.isFree);
  const cheapestPaid = paidModels[0] || models[0];
  const maxContextModel = [...models].sort((a, b) => b.contextLength - a.contextLength)[0];
  const updatedDate = (payload.fetchedAt || new Date().toISOString()).slice(0, 10);
  const defaultCompare = pickDefaultCompareIds(models);

  const uniqueProviders = [...new Map(models.map((m) => [m.provider, m.providerLabel])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1]));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: config.site.name,
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'Web',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        description: `Compare live token pricing across ${models.length} LLM APIs and estimate monthly AI infrastructure costs.`
      },
      {
        '@type': 'Dataset',
        name: `${config.site.name} Live LLM API Pricing Dataset`,
        description: `Daily automated pricing snapshot of ${models.length} language models including per-1M input/output token prices and context limits.`,
        dateModified: payload.fetchedAt,
        distribution: [
          {
            '@type': 'DataDownload',
            encodingFormat: 'application/json',
            contentUrl: `${config.site.baseUrl.replace(/\/$/, '')}/data/models.json`
          }
        ]
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'How is the blended LLM API price per 1M tokens calculated?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'Blended price assumes a standard 3:1 input-to-output workload ratio: (3 x input price + 1 x output price) / 4.'
            }
          },
          {
            '@type': 'Question',
            name: 'How often are model prices updated?',
            acceptedAnswer: {
              '@type': 'Answer',
              text: 'An automated daily pipeline fetches live pricing from OpenRouter, passes a strict QA circuit breaker to block anomalous drops, and rebuilds the static directory.'
            }
          }
        ]
      }
    ]
  };

  const latestEntries = (changelog?.entries || []).slice(0, 5);
  const changelogHtml = latestEntries.length
    ? latestEntries
        .map((entry) => {
          const stamp = escapeHtml((entry.timestamp || '').slice(0, 10));
          const summary = entry.isInitialBaseline
            ? `Initial baseline indexed <strong>${entry.totalModels}</strong> live models.`
            : `<strong>+${entry.addedCount}</strong> added · <strong>-${entry.removedCount}</strong> removed · <strong>${entry.priceDropCount}</strong> price drops · <strong>${entry.priceIncreaseCount}</strong> increases (total ${entry.totalModels}).`;
          const dropsPreview = (entry.priceDrops || [])
            .slice(0, 4)
            .map((d) => `${escapeHtml(d.id)} (${d.pctChange}%)`)
            .join(', ');
          return `<div class="changelog-item"><div><strong>${stamp}</strong> — ${summary}</div>${dropsPreview ? `<div class="bar-meta">Notable drops: ${dropsPreview}</div>` : ''}</div>`;
        })
        .join('\n')
    : '<div class="changelog-item">Baseline snapshot captured. Future daily runs will log every price drop and newly added model automatically.</div>';

  const providerCardsHtml = providerStats
    .map(
      (p) => `<a class="provider-card" href="./providers/${escapeHtml(p.id)}.html">
  <div class="provider-card-title">${escapeHtml(p.label)}</div>
  <div class="provider-card-meta">${p.count} models · from ${formatPrice(p.minBlended)} / 1M blended</div>
  <div class="provider-card-meta">Max context: ${formatContext(p.maxContext)}</div>
</a>`
    )
    .join('\n');

  const compactClientModels = models.map((m) => ({
    id: m.id,
    name: m.name,
    provider: m.provider,
    providerLabel: m.providerLabel,
    in: m.inputPer1M,
    out: m.outputPer1M,
    blended: m.blendedPer1M,
    ctx: m.contextLength,
    free: m.isFree
  }));

  const appScript = `
const MODELS = ${safeJsonForScript(compactClientModels)};
const DEFAULT_COMPARE = ${safeJsonForScript(defaultCompare)};
const modelById = new Map(MODELS.map((m) => [m.id, m]));

// --- 1. Interactive LLM Cost Calculator ---
const reqSlider = document.getElementById('calc-requests');
const inSlider = document.getElementById('calc-in-tokens');
const outSlider = document.getElementById('calc-out-tokens');
const cacheSlider = document.getElementById('calc-cache');
const selects = [0, 1, 2, 3].map((i) => document.getElementById('compare-slot-' + i));
const barsEl = document.getElementById('calc-bars');
const summaryEl = document.getElementById('calc-summary');

const PRESETS = {
  flagship: ['openai/gpt-5', 'anthropic/claude-sonnet-4', 'google/gemini-2.5-pro', 'deepseek/deepseek-chat'],
  budget: ['openai/gpt-4o-mini', 'google/gemini-2.5-flash', 'deepseek/deepseek-chat', 'qwen/qwen-2.5-72b-instruct'],
  free: MODELS.filter((m) => m.free).slice(0, 4).map((m) => m.id)
};

function resolvePreset(list) {
  const out = [];
  for (const id of list) {
    if (modelById.has(id)) out.push(id);
    else {
      const prefix = id.split('/')[0] + '/';
      const alt = MODELS.find((m) => m.id.startsWith(prefix) && !out.includes(m.id));
      if (alt) out.push(alt.id);
    }
  }
  for (const id of DEFAULT_COMPARE) {
    if (out.length >= 4) break;
    if (!out.includes(id)) out.push(id);
  }
  return out.slice(0, 4);
}

function populateSelects() {
  const fragHtml = MODELS.map(
    (m) => '<option value="' + m.id.replace(/"/g, '&quot;') + '">' + m.name.replace(/</g, '&lt;') + ' (' + (m.free ? 'Free' : '$' + m.blended.toFixed(2) + '/1M') + ')</option>'
  ).join('');
  selects.forEach((sel, idx) => {
    sel.innerHTML = fragHtml;
    if (DEFAULT_COMPARE[idx] && modelById.has(DEFAULT_COMPARE[idx])) {
      sel.value = DEFAULT_COMPARE[idx];
    }
  });
}

function formatUsd(val) {
  if (val === 0) return '$0.00';
  if (val < 0.01) return '$' + val.toFixed(4);
  if (val < 100) return '$' + val.toFixed(2);
  return '$' + Math.round(val).toLocaleString('en-US');
}

function updateRangeProgress(slider) {
  if (!CSS.supports('accent-color', 'auto')) {
    const min = Number(slider.min || 0);
    const max = Number(slider.max || 100);
    const pct = max > min ? ((Number(slider.value) - min) / (max - min)) * 100 : 0;
    slider.style.setProperty('--progress', pct.toFixed(1) + '%');
  }
}

function computeMonthlyCost(model, requests, avgIn, avgOut, cachePct) {
  const effectiveInFactor = 1 - (cachePct / 100) * 0.5;
  const totalInM = (requests * avgIn * effectiveInFactor) / 1_000_000;
  const totalOutM = (requests * avgOut) / 1_000_000;
  return totalInM * model.in + totalOutM * model.out;
}

function renderCalculator() {
  const requests = Number(reqSlider.value);
  const avgIn = Number(inSlider.value);
  const avgOut = Number(outSlider.value);
  const cachePct = Number(cacheSlider.value);

  document.getElementById('val-requests').textContent = requests.toLocaleString('en-US') + ' / mo';
  document.getElementById('val-in-tokens').textContent = avgIn.toLocaleString('en-US') + ' tokens';
  document.getElementById('val-out-tokens').textContent = avgOut.toLocaleString('en-US') + ' tokens';
  document.getElementById('val-cache').textContent = cachePct + '%';

  [reqSlider, inSlider, outSlider, cacheSlider].forEach(updateRangeProgress);

  const chosen = [];
  const seen = new Set();
  for (const sel of selects) {
    const m = modelById.get(sel.value);
    if (m && !seen.has(m.id)) {
      seen.add(m.id);
      const monthly = computeMonthlyCost(m, requests, avgIn, avgOut, cachePct);
      chosen.push({ model: m, monthly, annual: monthly * 12 });
    }
  }

  chosen.sort((a, b) => a.monthly - b.monthly);
  const maxCost = Math.max(...chosen.map((c) => c.monthly), 0.0001);

  if (chosen.length >= 2) {
    const best = chosen[0];
    const highest = chosen[chosen.length - 1];
    const diffMonth = highest.monthly - best.monthly;
    const pctSave = highest.monthly > 0 ? Math.round((diffMonth / highest.monthly) * 100) : 0;
    summaryEl.innerHTML =
      'Lowest estimated spend: <strong>' + best.model.name.replace(/</g, '&lt;') + '</strong> at <strong>' +
      formatUsd(best.monthly) + '/mo</strong> (' + formatUsd(best.annual) + '/yr)' +
      (diffMonth > 0
        ? ' — saves <strong>' + formatUsd(diffMonth * 12) + '/year (' + pctSave + '%)</strong> vs ' + highest.model.name.replace(/</g, '&lt;') + '.'
        : '.');
  } else {
    summaryEl.textContent = 'Select models on the left to compare monthly API costs.';
  }

  barsEl.innerHTML = chosen
    .map((item, idx) => {
      const widthPct = item.monthly === 0 ? 4 : Math.max(6, Math.round((item.monthly / maxCost) * 100));
      return (
        '<div class="bar-item' + (idx === 0 ? ' best' : '') + '">' +
        '<div class="bar-top">' +
        '<span class="bar-name">' + item.model.name.replace(/</g, '&lt;') + (idx === 0 ? ' <span class="badge free">LOWEST</span>' : '') + '</span>' +
        '<span class="bar-cost">' + formatUsd(item.monthly) + '/mo</span>' +
        '</div>' +
        '<div class="bar-meta">Annual: ' + formatUsd(item.annual) + ' · In $' + item.model.in + ' / Out $' + item.model.out + ' per 1M</div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + widthPct + '%"></div></div>' +
        '</div>'
      );
    })
    .join('');
}

populateSelects();
renderCalculator();

[reqSlider, inSlider, outSlider, cacheSlider].forEach((el) => el.addEventListener('input', renderCalculator));
selects.forEach((sel) => sel.addEventListener('change', renderCalculator));

document.querySelectorAll('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const ids = resolvePreset(PRESETS[btn.dataset.preset] || DEFAULT_COMPARE);
    ids.forEach((id, i) => {
      if (selects[i]) selects[i].value = id;
    });
    renderCalculator();
  });
});

// --- 2. Sortable & Filterable Directory Table (modern-web-guidance compliant) ---
const table = document.getElementById('models-table');
const tbody = table.tBodies[0];
const statusEl = document.getElementById('table-sort-status');
const visibleCountEl = document.getElementById('visible-count');
const searchInput = document.getElementById('dir-search');
const providerSelect = document.getElementById('dir-provider');
const filterState = { free: false, ctx128: false, ctx1m: false, vision: false };
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function moveRowsInOrder(orderedRows) {
  const canMoveBefore = typeof tbody.moveBefore === 'function';
  for (const row of orderedRows) {
    if (canMoveBefore) tbody.moveBefore(row, null);
    else tbody.appendChild(row);
  }
}

function sortByButton(button) {
  const th = button.closest('th');
  if (!th) return;
  const direction = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';
  for (const header of table.tHead.rows[0].cells) header.removeAttribute('aria-sort');
  th.setAttribute('aria-sort', direction);

  const index = th.cellIndex;
  const type = th.dataset.type || 'text';
  const factor = direction === 'ascending' ? 1 : -1;

  const rows = [...tbody.rows];
  const keyed = rows.map((row) => {
    const cell = row.cells[index];
    const raw = cell.dataset.value ?? cell.textContent.trim();
    return { row, key: type === 'number' ? Number(raw) : raw };
  });

  keyed.sort((a, b) =>
    factor * (type === 'number' ? a.key - b.key : collator.compare(a.key, b.key))
  );

  moveRowsInOrder(keyed.map((k) => k.row));
  statusEl.textContent = 'Sorted by ' + button.textContent.trim() + ', ' + direction + ', ' + rows.length + ' rows';
}

table.addEventListener('command', (event) => {
  if (event.command === '--sort' && event.source) sortByButton(event.source);
});

if (!('commandForElement' in HTMLButtonElement.prototype)) {
  for (const button of table.tHead.querySelectorAll('button[command="--sort"]')) {
    button.addEventListener('click', () => sortByButton(button));
  }
}

function applyFilters() {
  const q = searchInput.value.trim().toLowerCase();
  const provider = providerSelect.value;
  let shown = 0;

  for (const row of tbody.rows) {
    let ok = true;
    if (q && !row.dataset.search.includes(q)) ok = false;
    if (ok && provider && row.dataset.provider !== provider) ok = false;
    if (ok && filterState.free && row.dataset.free !== '1') ok = false;
    if (ok && filterState.ctx128 && Number(row.dataset.ctx) < 128000) ok = false;
    if (ok && filterState.ctx1m && Number(row.dataset.ctx) < 1000000) ok = false;
    if (ok && filterState.vision && row.dataset.vision !== '1') ok = false;
    row.hidden = !ok;
    if (ok) shown += 1;
  }
  visibleCountEl.textContent = 'Showing ' + shown + ' of ' + tbody.rows.length + ' models';
}

searchInput.addEventListener('input', applyFilters);
providerSelect.addEventListener('change', applyFilters);

document.querySelectorAll('[data-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.filter;
    filterState[key] = !filterState[key];
    btn.setAttribute('aria-pressed', filterState[key] ? 'true' : 'false');
    applyFilters();
  });
});

tbody.addEventListener('click', (event) => {
  const btn = event.target.closest('.js-add-compare');
  if (!btn) return;
  const id = btn.dataset.modelId;
  if (!modelById.has(id)) return;
  if (!selects.some((s) => s.value === id)) {
    selects[selects.length - 1].value = id;
  }
  renderCalculator();
  document.getElementById('calculator').scrollIntoView({ behavior: 'smooth' });
});
`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${renderThemeBootScript()}
  <title>${escapeHtml(config.site.name)} — ${escapeHtml(config.site.tagline)} (${updatedDate})</title>
  <meta name="description" content="Live LLM API pricing across ${models.length} models from OpenAI, Anthropic, Google, DeepSeek, Qwen, and Meta. Calculate monthly API costs and track daily price drops.">
  <link rel="canonical" href="${escapeHtml(config.site.baseUrl.replace(/\/$/, ''))}/">
  <style>${buildStyles()}</style>
  <script type="application/ld+json">${safeJsonForScript(jsonLd)}</script>
</head>
<body>
  ${renderHeader(config, './')}

  <main class="container">
    <section class="hero">
      <div class="hero-badge"><span class="dot-live" aria-hidden="true"></span> Automated Daily Pipeline · Last QA-Verified Sync: ${escapeHtml(updatedDate)}</div>
      <h1>Live LLM API Pricing &amp; Monthly Cost Calculator</h1>
      <p class="hero-sub">Compare real-time per-1M token input, output, and blended rates across <strong>${models.length}</strong> models. Built with a daily automated ingestion pipeline and QA circuit breaker to prevent stale or broken pricing data.</p>

      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Tracked Live Models</div>
          <div class="kpi-value">${models.length}</div>
          <div class="kpi-meta">${uniqueProviders.length} active API providers</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Free-Tier Endpoints</div>
          <div class="kpi-value">${freeCount}</div>
          <div class="kpi-meta">$0.00 / 1M prompt &amp; output</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Lowest Paid Blended</div>
          <div class="kpi-value">${formatPrice(cheapestPaid?.blendedPer1M)}</div>
          <div class="kpi-meta">${escapeHtml(cheapestPaid?.id || '—')}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Largest Context Window</div>
          <div class="kpi-value">${formatContext(maxContextModel?.contextLength)}</div>
          <div class="kpi-meta">${escapeHtml(maxContextModel?.id || '—')}</div>
        </div>
      </div>
    </section>

    <section class="panel" id="calculator" aria-labelledby="calc-heading">
      <div class="panel-head">
        <div>
          <h2 id="calc-heading">Interactive Monthly LLM API Cost Calculator</h2>
          <p class="panel-sub">Model your real traffic profile and compare up to 4 models side-by-side.</p>
        </div>
        <div class="preset-row" aria-label="Quick comparison presets">
          <button type="button" class="pill" data-preset="flagship">Frontier Flagships</button>
          <button type="button" class="pill" data-preset="budget">High-Value Production</button>
          <button type="button" class="pill" data-preset="free">Free Tier</button>
        </div>
      </div>

      <div class="calc-grid">
        <div>
          <div class="control-group">
            <label class="control-label" for="calc-requests"><span>Monthly API Requests</span><span class="control-val" id="val-requests">100,000 / mo</span></label>
            <input type="range" id="calc-requests" min="1000" max="2000000" step="1000" value="100000">
          </div>
          <div class="control-group">
            <label class="control-label" for="calc-in-tokens"><span>Avg Input Tokens / Request</span><span class="control-val" id="val-in-tokens">1,500 tokens</span></label>
            <input type="range" id="calc-in-tokens" min="100" max="32000" step="100" value="1500">
          </div>
          <div class="control-group">
            <label class="control-label" for="calc-out-tokens"><span>Avg Output Tokens / Request</span><span class="control-val" id="val-out-tokens">500 tokens</span></label>
            <input type="range" id="calc-out-tokens" min="50" max="8000" step="50" value="500">
          </div>
          <div class="control-group">
            <label class="control-label" for="calc-cache"><span>Prompt Cache Hit Rate (est. 50% input discount)</span><span class="control-val" id="val-cache">20%</span></label>
            <input type="range" id="calc-cache" min="0" max="90" step="5" value="20">
          </div>

          <div class="select-grid" aria-label="Models to compare">
            <div>
              <label class="kpi-label" for="compare-slot-0">Model A</label>
              <select id="compare-slot-0"></select>
            </div>
            <div>
              <label class="kpi-label" for="compare-slot-1">Model B</label>
              <select id="compare-slot-1"></select>
            </div>
            <div>
              <label class="kpi-label" for="compare-slot-2">Model C</label>
              <select id="compare-slot-2"></select>
            </div>
            <div>
              <label class="kpi-label" for="compare-slot-3">Model D</label>
              <select id="compare-slot-3"></select>
            </div>
          </div>
        </div>

        <div>
          <div class="results-summary" id="calc-summary">Loading cost estimate...</div>
          <div class="bar-list" id="calc-bars"></div>
        </div>
      </div>
    </section>

    <section class="panel" id="directory" aria-labelledby="dir-heading">
      <div class="panel-head">
        <div>
          <h2 id="dir-heading">Complete Live LLM Pricing Directory</h2>
          <p class="panel-sub">Click any column header to sort. All prices in USD per 1,000,000 tokens (blended = 3:1 input/output).</p>
        </div>
        <a class="btn" href="./data/models.json">Download JSON</a>
      </div>

      <div class="filter-bar">
        <label class="sr-only" for="dir-search">Search models</label>
        <input type="search" id="dir-search" placeholder="Search model name or ID (e.g. claude, gpt-5, deepseek, gemini)...">

        <label class="sr-only" for="dir-provider">Filter by provider</label>
        <select id="dir-provider">
          <option value="">All Providers (${uniqueProviders.length})</option>
          ${uniqueProviders.map(([id, label]) => `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`).join('')}
        </select>

        <div class="chip-group" role="group" aria-label="Quick filters">
          <button type="button" class="pill" data-filter="free" aria-pressed="false">Free Only</button>
          <button type="button" class="pill" data-filter="ctx128" aria-pressed="false">128K+ Context</button>
          <button type="button" class="pill" data-filter="ctx1m" aria-pressed="false">1M+ Context</button>
          <button type="button" class="pill" data-filter="vision" aria-pressed="false">Vision</button>
        </div>
      </div>

      <div class="directory-meta">
        <span id="visible-count">Showing ${models.length} of ${models.length} models</span>
        <span>Source: ${escapeHtml(config.dataSource.provider)}</span>
      </div>

      <div id="table-sort-status" role="status" class="sr-only"></div>
      <div tabindex="0" role="region" aria-labelledby="models-table-caption" class="table-wrapper">
        <table class="models-table" id="models-table">
          <caption id="models-table-caption">Live LLM API pricing table (${models.length} models, updated ${escapeHtml(updatedDate)})</caption>
          <thead>
            <tr>
              <th scope="col" data-type="text"><button type="button" commandfor="models-table" command="--sort">Model <span class="sort-indicator" aria-hidden="true"></span></button></th>
              <th scope="col" data-type="text"><button type="button" commandfor="models-table" command="--sort">Provider <span class="sort-indicator" aria-hidden="true"></span></button></th>
              <th scope="col" data-type="number"><button type="button" commandfor="models-table" command="--sort">Input / 1M <span class="sort-indicator" aria-hidden="true"></span></button></th>
              <th scope="col" data-type="number"><button type="button" commandfor="models-table" command="--sort">Output / 1M <span class="sort-indicator" aria-hidden="true"></span></button></th>
              <th scope="col" data-type="number" aria-sort="ascending"><button type="button" commandfor="models-table" command="--sort">Blended / 1M <span class="sort-indicator" aria-hidden="true"></span></button></th>
              <th scope="col" data-type="number"><button type="button" commandfor="models-table" command="--sort">Context <span class="sort-indicator" aria-hidden="true"></span></button></th>
              <th scope="col">Capabilities</th>
              <th scope="col">Compare</th>
            </tr>
          </thead>
          <tbody>
            ${renderTableRows(models, true)}
          </tbody>
        </table>
      </div>
    </section>

    <section class="panel" id="providers" aria-labelledby="providers-heading">
      <div class="panel-head">
        <div>
          <h2 id="providers-heading">Browse by AI Provider</h2>
          <p class="panel-sub">Dedicated static comparison pages updated daily for fast indexing and direct model benchmarks.</p>
        </div>
      </div>
      <div class="provider-grid">${providerCardsHtml}</div>
    </section>

    <section class="panel" id="changelog" aria-labelledby="changelog-heading">
      <div class="panel-head">
        <div>
          <h2 id="changelog-heading">Automated Price Change Log</h2>
          <p class="panel-sub">Tracked automatically by our QA circuit breaker on every daily sync.</p>
        </div>
      </div>
      <div class="changelog-list">${changelogHtml}</div>
    </section>

    <section class="panel" aria-labelledby="faq-heading">
      <div class="panel-head">
        <div><h2 id="faq-heading">Methodology &amp; FAQ</h2></div>
      </div>
      <div class="faq-list">
        <details open>
          <summary>How is Blended Price per 1M tokens calculated?</summary>
          <p>Most production chat, RAG, and agent workloads send roughly 3x more prompt tokens than completion tokens. Blended price uses <code>(3 × input + 1 × output) / 4</code>. Use the calculator above to customize your exact ratio and prompt cache hit rate.</p>
        </details>
        <details>
          <summary>How do you guarantee pricing accuracy?</summary>
          <p>Every scheduled sync writes to a staging candidate file first. An independent QA gate validates schema integrity, checks for negative/NaN rates, verifies model counts, and trips a hard circuit breaker if catalog size drops by more than 30%.</p>
        </details>
        <details>
          <summary>Can AI agents or scripts consume this data directly?</summary>
          <p>Yes. Read our machine-readable <a href="./data/models.json">models.json</a> feed or our concise GEO summary at <a href="./llms.txt">llms.txt</a>.</p>
        </details>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div>${escapeHtml(config.site.name)} · Automated static build (${escapeHtml(payload.fetchedAt)})</div>
      <div>
        <a href="./data/models.json">JSON Feed</a> ·
        <a href="./llms.txt">llms.txt</a> ·
        <a href="./sitemap.xml">Sitemap</a>
      </div>
    </div>
  </footer>

  <script>${renderThemeToggleScript()}\n${appScript}</script>
</body>
</html>`;
}

function buildProviderPageHtml({ config, provider, models, fetchedAt }) {
  const updatedDate = (fetchedAt || new Date().toISOString()).slice(0, 10);
  const freeCount = models.filter((m) => m.isFree).length;
  const paid = models.filter((m) => !m.isFree);
  const cheapest = paid[0] || models[0];
  const maxCtx = Math.max(...models.map((m) => m.contextLength), 0);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${renderThemeBootScript()}
  <title>${escapeHtml(provider.label)} API Pricing (${updatedDate}) — ${escapeHtml(config.site.name)}</title>
  <meta name="description" content="Compare live ${escapeHtml(provider.label)} LLM API token pricing across ${models.length} models. Input/output $/1M tokens, context limits, and free tiers updated ${updatedDate}.">
  <link rel="canonical" href="${escapeHtml(config.site.baseUrl.replace(/\/$/, ''))}/providers/${escapeHtml(provider.id)}.html">
  <style>${buildStyles()}</style>
</head>
<body>
  ${renderHeader(config, '../')}
  <main class="container">
    <section class="hero">
      <div class="hero-badge"><a href="../index.html">← All Models</a> · Provider Pricing Breakdown</div>
      <h1>${escapeHtml(provider.label)} API Pricing (${updatedDate})</h1>
      <p class="hero-sub">Live pricing table covering all <strong>${models.length}</strong> ${escapeHtml(provider.label)} endpoints tracked via OpenRouter (${freeCount} free, lowest paid blended ${formatPrice(cheapest?.blendedPer1M)}/1M, max context ${formatContext(maxCtx)}).</p>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>${escapeHtml(provider.label)} Models (${models.length})</h2>
          <p class="panel-sub">USD per 1,000,000 tokens · <a href="../index.html#calculator">Open Interactive Monthly Cost Calculator →</a></p>
        </div>
      </div>
      <div tabindex="0" role="region" aria-labelledby="prov-caption" class="table-wrapper">
        <table class="models-table">
          <caption id="prov-caption">${escapeHtml(provider.label)} live API pricing (${models.length} models)</caption>
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col">Provider</th>
              <th scope="col" data-type="number">Input / 1M</th>
              <th scope="col" data-type="number">Output / 1M</th>
              <th scope="col" data-type="number">Blended / 1M</th>
              <th scope="col" data-type="number">Context</th>
              <th scope="col">Capabilities</th>
            </tr>
          </thead>
          <tbody>
            ${renderTableRows(models, false)}
          </tbody>
        </table>
      </div>
    </section>
  </main>
  <footer class="site-footer">
    <div class="container footer-inner">
      <div>${escapeHtml(config.site.name)} · Updated ${escapeHtml(updatedDate)}</div>
      <div><a href="../index.html">Back to Calculator</a> · <a href="../llms.txt">llms.txt</a></div>
    </div>
  </footer>
  <script>${renderThemeToggleScript()}</script>
</body>
</html>`;
}

function buildLlmsTxt({ config, payload, providerStats }) {
  const baseUrl = config.site.baseUrl.replace(/\/$/, '');
  const models = payload.models;
  const topPaid = models.filter((m) => !m.isFree).slice(0, 25);
  const topFree = models.filter((m) => m.isFree).slice(0, 15);

  const lines = [
    `# ${config.site.name}`,
    '',
    `> Live automated LLM API pricing directory and monthly cost calculator tracking ${models.length} models. Last QA-verified sync: ${payload.fetchedAt}.`,
    '',
    '## Machine-Readable Endpoints',
    `- Full JSON Pricing Feed: ${baseUrl}/data/models.json`,
    `- Daily Change Log: ${baseUrl}/data/changelog.json`,
    `- Interactive Cost Calculator: ${baseUrl}/`,
    '',
    '## Provider Comparison Pages',
    ...providerStats.map(
      (p) => `- [${p.label} API Pricing](${baseUrl}/providers/${p.id}.html): ${p.count} models, from ${formatPrice(p.minBlended)}/1M blended`
    ),
    '',
    '## Lowest-Cost Paid Models (USD per 1M tokens, 3:1 Blended)',
    '| Model ID | Provider | Input / 1M | Output / 1M | Blended / 1M | Context |',
    '| --- | --- | ---: | ---: | ---: | ---: |',
    ...topPaid.map(
      (m) => `| ${m.id} | ${m.providerLabel} | ${formatPrice(m.inputPer1M)} | ${formatPrice(m.outputPer1M)} | ${formatPrice(m.blendedPer1M)} | ${formatContext(m.contextLength)} |`
    ),
    '',
    '## Notable Free-Tier Models ($0 / 1M tokens)',
    ...topFree.map((m) => `- \`${m.id}\` (${m.providerLabel}, ${formatContext(m.contextLength)} context)`)
  ];
  return lines.join('\n') + '\n';
}

function buildSitemapXml({ config, providerStats, fetchedAt }) {
  const baseUrl = config.site.baseUrl.replace(/\/$/, '');
  const lastmod = (fetchedAt || new Date().toISOString()).slice(0, 10);
  const urls = [
    `${baseUrl}/`,
    `${baseUrl}/llms.txt`,
    ...providerStats.map((p) => `${baseUrl}/providers/${p.id}.html`)
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${escapeHtml(u)}</loc><lastmod>${lastmod}</lastmod><changefreq>daily</changefreq></url>`).join('\n')}
</urlset>
`;
}

export async function buildSite(options = {}) {
  const config = options.config || await loadConfig();
  const livePath = options.livePath || LIVE_MODELS_PATH;
  const changelogPath = options.changelogPath || CHANGELOG_PATH;
  const distDir = options.distDir || DIST_DIR;

  const payload = JSON.parse(await fs.readFile(livePath, 'utf8'));
  let changelog = { entries: [] };
  try {
    changelog = JSON.parse(await fs.readFile(changelogPath, 'utf8'));
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }

  const byProvider = new Map();
  for (const m of payload.models) {
    if (!byProvider.has(m.provider)) byProvider.set(m.provider, []);
    byProvider.get(m.provider).push(m);
  }

  const featuredIds = config.featuredProviders.map((p) => p.id);
  const providerStats = [];
  for (const fp of config.featuredProviders) {
    const list = byProvider.get(fp.id) || [];
    if (list.length === 0) continue;
    const paid = list.filter((m) => !m.isFree);
    const minBlended = paid.length ? Math.min(...paid.map((m) => m.blendedPer1M)) : 0;
    const maxContext = Math.max(...list.map((m) => m.contextLength), 0);
    providerStats.push({ id: fp.id, label: fp.label, count: list.length, minBlended, maxContext, models: list });
  }
  // Include any other major provider with >= 10 models
  for (const [id, list] of byProvider.entries()) {
    if (featuredIds.includes(id) || list.length < 10) continue;
    const paid = list.filter((m) => !m.isFree);
    const minBlended = paid.length ? Math.min(...paid.map((m) => m.blendedPer1M)) : 0;
    const maxContext = Math.max(...list.map((m) => m.contextLength), 0);
    providerStats.push({ id, label: list[0].providerLabel, count: list.length, minBlended, maxContext, models: list });
  }

  await fs.rm(distDir, { recursive: true, force: true });
  await fs.mkdir(path.join(distDir, 'providers'), { recursive: true });
  await fs.mkdir(path.join(distDir, 'data'), { recursive: true });

  const indexHtml = buildMainIndexHtml({ config, payload, changelog, providerStats });
  await fs.writeFile(path.join(distDir, 'index.html'), indexHtml, 'utf8');

  for (const prov of providerStats) {
    const pageHtml = buildProviderPageHtml({
      config,
      provider: prov,
      models: prov.models,
      fetchedAt: payload.fetchedAt
    });
    await fs.writeFile(path.join(distDir, 'providers', `${prov.id}.html`), pageHtml, 'utf8');
  }

  await fs.writeFile(path.join(distDir, 'data', 'models.json'), JSON.stringify(payload, null, 2) + '\n', 'utf8');
  await fs.writeFile(path.join(distDir, 'data', 'changelog.json'), JSON.stringify(changelog, null, 2) + '\n', 'utf8');
  await fs.writeFile(path.join(distDir, 'llms.txt'), buildLlmsTxt({ config, payload, providerStats }), 'utf8');
  await fs.writeFile(
    path.join(distDir, 'sitemap.xml'),
    buildSitemapXml({ config, providerStats, fetchedAt: payload.fetchedAt }),
    'utf8'
  );
  await fs.writeFile(
    path.join(distDir, 'robots.txt'),
    `User-agent: *\nAllow: /\nSitemap: ${config.site.baseUrl.replace(/\/$/, '')}/sitemap.xml\n`,
    'utf8'
  );

  return {
    distDir,
    modelCount: payload.models.length,
    providerPages: providerStats.length
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await buildSite();
  console.log(`[build] Generated static site in ${res.distDir} (${res.modelCount} models, ${res.providerPages} provider pages, llms.txt, sitemap.xml).`);
}
