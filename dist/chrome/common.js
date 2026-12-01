// Utilidades compartidas: almacenamiento, iconos y resolución de canales.
const PG = (() => {
  const DEFAULT_STATE = { groups: [], channels: {}, settings: { hideShorts: false, sidebarOpen: true, recentIcons: [] } };
  // Color del texto de los botones/etiquetas que van sobre el degradado de la app (variable --fg / --pg-fg, ver themeVars).
  const DEFAULT_COLOR_TEXT = '#ffffff';

  // En Firefox, las peticiones desde un content script se hacen mejor «como la página» (content.fetch):
  // llevan las cookies de YouTube y el origen correcto. En Chrome y en las páginas de la extensión, fetch normal.
  const pageFetch = (typeof content !== 'undefined' && content && typeof content.fetch === 'function')
    ? content.fetch.bind(content) : fetch.bind(globalThis);

  async function load() {
    const data = await chrome.storage.local.get(['groups', 'channels', 'settings']);
    const settings = Object.assign({}, DEFAULT_STATE.settings, data.settings || {});
    if (typeof T === 'function') T.setLang(settings.lang);
    return { groups: data.groups || [], channels: data.channels || {}, settings };
  }
  async function save(partial) { await chrome.storage.local.set(partial); }

  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

  // Clave del canal: "@handle" en minúsculas o el id "UC…"
  function keyFromHref(href) {
    if (!href) return null;
    let path;
    try { path = new URL(href, 'https://www.youtube.com').pathname; } catch { return null; }
    let m = path.match(/^\/(@[^/]+)/);
    if (m) return decodeURIComponent(m[1]).toLowerCase();
    m = path.match(/^\/channel\/(UC[\w-]{22})/);
    if (m) return m[1];
    return null;
  }

  // Descarga la página del canal y saca id, handle, nombre y avatar.
  async function resolveChannel(input) {
    input = (input || '').trim();
    let url;
    if (/^UC[\w-]{22}$/.test(input)) url = 'https://www.youtube.com/channel/' + input;
    else if (input.startsWith('@')) url = 'https://www.youtube.com/' + input;
    else if (input.startsWith('/')) url = 'https://www.youtube.com' + input;
    else if (/youtube\.com|youtu\.be/.test(input)) url = input.startsWith('http') ? input : 'https://' + input;
    else url = 'https://www.youtube.com/@' + input;
    const u = new URL(url);
    u.search = ''; u.hash = '';
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'channel' || parts[0] === 'c' || parts[0] === 'user') u.pathname = '/' + parts.slice(0, 2).join('/');
    else if (parts[0] && parts[0].startsWith('@')) u.pathname = '/' + parts[0];
    const res = await pageFetch(u.href, { credentials: 'include' });
    if (res.url.includes('consent.')) throw new Error(T('YouTube pide aceptar o rechazar cookies: abre youtube.com, responde al aviso y vuelve a intentarlo'));
    if (!res.ok) throw new Error(T('No se encontró el canal (') + res.status + ') en ' + u.href);
    const html = await res.text();
    const id = (html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/channel\/(UC[\w-]{22})"/) || [])[1];
    if (!id) throw new Error(T('No se pudo leer el id del canal'));
    const handleM = html.match(/"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"]+)"/) || html.match(/"canonicalBaseUrl":"\/(@[^"]+)"/);
    const handle = handleM ? decodeURIComponent(handleM[1]).toLowerCase() : null;
    const name = decodeEntities((html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || handle || id);
    const avatar = decodeEntities((html.match(/<meta property="og:image" content="([^"]*)"/) || [])[1] || '');
    return { key: handle || id, id, handle, name, avatar };
  }

  function decodeEntities(s) {
    return s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  }

  // Asegura que el canal tiene id (para el RSS). Actualiza el registro en memoria.
  async function ensureChannelId(ch) {
    if (ch.id) return ch.id;
    const r = await resolveChannel(ch.handle || ch.key);
    ch.id = r.id;
    if (!ch.avatar) ch.avatar = r.avatar;
    if (!ch.name || ch.name === ch.key) ch.name = r.name;
    return ch.id;
  }

  // Construye el SVG con createElementNS: YouTube exige Trusted Types y prohíbe asignar HTML como texto
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(name, px, stroke) {
    const svg = document.createElementNS(SVGNS, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: px, height: px, fill: 'none', stroke, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, v);
    svg.style.color = stroke;
    const markup = (typeof SVG_ICONS !== 'undefined' && SVG_ICONS[name]) || '';
    for (const m of markup.matchAll(/<(\w+)([^>]*?)\/?>/g)) {
      const node = document.createElementNS(SVGNS, m[1]);
      for (const at of m[2].matchAll(/([\w:-]+)="([^"]*)"/g)) node.setAttribute(at[1], at[2]);
      svg.appendChild(node);
    }
    return svg;
  }

  // Logo de YTBox (el play entre corchetes) con los dos colores de la app en degradado
  let logoSeq = 0;
  function logoEl(size = 24, c1 = DEFAULT_COLORS_LOGO[0], c2 = DEFAULT_COLORS_LOGO[1]) {
    const id = 'ytbox-logo-g' + (++logoSeq);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('width', size); svg.setAttribute('height', size);
    svg.setAttribute('aria-hidden', 'true'); svg.classList.add('ytbox-logo');
    svg.style.flex = '0 0 auto';
    const mk = (tag, attrs, parent) => { const n = document.createElementNS(SVGNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); (parent || svg).appendChild(n); return n; };
    const grad = mk('linearGradient', { id, x1: 0, y1: 0, x2: 1, y2: 1 }, mk('defs', {}));
    mk('stop', { offset: 0, 'stop-color': c1 }, grad); mk('stop', { offset: 0.5, 'stop-color': c1 }, grad); mk('stop', { offset: 1, 'stop-color': c2 }, grad);
    const sw = size <= 18 ? 8 : 7;
    mk('path', { d: 'M20 9H10v46h10 M44 9h10v46H44', fill: 'none', stroke: `url(#${id})`, 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    mk('polygon', { points: '25,21 25,43 44,32', fill: `url(#${id})`, stroke: `url(#${id})`, 'stroke-width': size <= 18 ? 2 : 1, 'stroke-linejoin': 'round' });
    return svg;
  }
  const DEFAULT_COLORS_LOGO = ['#ff6347', '#9c5dc3'];

  // Crea el elemento visual de un icono de grupo.
  function iconEl(group, size = 24) {
    const icon = group.icon || { type: 'emoji', value: '📁' };
    const color = group.color || '#ff6347';
    const el = document.createElement('span');
    el.className = 'pg-icon';
    el.style.cssText = `display:inline-flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;flex:0 0 ${size}px;border-radius:${icon.round ? '50%' : Math.round(size / 4) + 'px'};overflow:hidden;line-height:1;`;
    if (icon.bg) el.style.background = color;
    switch (icon.type) {
      case 'svg': {
        const fg = icon.bg ? '#fff' : color;
        el.append(svgEl(icon.value, Math.round(size * (icon.bg ? .7 : .9)), fg));
        break;
      }
      case 'image': {
        const img = document.createElement('img'); img.src = icon.value; img.style.cssText = 'width:100%;height:100%;object-fit:cover'; img.referrerPolicy = 'no-referrer'; el.appendChild(img);
        break;
      }
      case 'text':
        el.textContent = icon.value || '?';
        el.style.fontWeight = '700';
        el.style.fontFamily = 'Roboto, Arial, sans-serif';
        el.style.fontSize = Math.round(size * (String(icon.value).length > 2 ? .38 : .5)) + 'px';
        el.style.color = icon.bg ? '#fff' : color;
        break;
      default:
        el.textContent = icon.value || '📁';
        el.style.fontSize = Math.round(size * (icon.bg ? .62 : .82)) + 'px';
    }
    return el;
  }

  function relTime(date) {
    const s = (Date.now() - date.getTime()) / 1000;
    if (s < 3600) return TN(Math.max(1, Math.floor(s / 60)), 'hace {0} minuto', 'hace {0} minutos');
    if (s < 86400) return TN(Math.floor(s / 3600), 'hace {0} hora', 'hace {0} horas');
    if (s < 86400 * 30) return TN(Math.floor(s / 86400), 'hace {0} día', 'hace {0} días');
    if (s < 86400 * 365) return TN(Math.floor(s / 86400 / 30), 'hace {0} mes', 'hace {0} meses');
    return TN(Math.floor(s / 86400 / 365), 'hace {0} año', 'hace {0} años');
  }

  function fmtViews(n) {
    n = Number(n) || 0;
    const dec = x => x.toLocaleString(T.locale(), { maximumFractionDigits: 1 });
    if (n >= 1e6) return T('{0} M visualizaciones', dec(n >= 1e7 ? Math.round(n / 1e6) : n / 1e6));
    if (n >= 1e3) return T('{0} mil visualizaciones', Math.round(n / 1e3));
    return T('{0} visualizaciones', n);
  }

  // ---------- Tema (claro / oscuro) y colores de la app ----------
  const DEFAULT_COLORS = ['#ff6347', '#9c5dc3'];
  const PALETTES = {
    light: { bg: '#f6f3ee', panel: '#fcfaf7', panel2: '#eee9e2', line: '#e0d9cf', txt: '#2b2523', mut: '#7d736c' },
    dark: { bg: '#1d1b1a', panel: '#272422', panel2: '#34302d', line: '#433d39', txt: '#f3eeea', mut: '#a99f98' },
  };
  function isDark(settings, contextDark) {
    const t = (settings && settings.theme) || 'light';
    return t === 'dark' || (t === 'auto' && !!contextDark);
  }
  function themeVars(settings, dark) {
    const p = PALETTES[dark ? 'dark' : 'light'];
    const c1 = (settings && settings.color1) || DEFAULT_COLORS[0];
    const c2 = (settings && settings.color2) || DEFAULT_COLORS[1];
    const fg = (settings && settings.colorText) || DEFAULT_COLOR_TEXT;
    return Object.assign({}, p, {
      acc: c1, acc2: c2, fg,
      grad: `linear-gradient(135deg,${c1} 50%,${c2} 100%)`,
      accSoft: `color-mix(in srgb,${c1} ${dark ? 22 : 16}%,${p.bg})`,
      shadow: `color-mix(in srgb,${c2} 32%,transparent)`,
    });
  }

  return { fetch: pageFetch, load, save, uid, keyFromHref, resolveChannel, ensureChannelId, iconEl, svgEl, logoEl, relTime, fmtViews, isDark, themeVars, DEFAULT_COLORS, DEFAULT_COLOR_TEXT };
})();
