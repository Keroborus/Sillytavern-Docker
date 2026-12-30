/**
 * Docker: columns beside the chat for any panel, with tabs when a column holds more than one.
 *
 * Panels are never moved in the page (SillyTavern and the extensions look for them where they are). Each one is
 * laid over its column with a small generated stylesheet, so it also survives being redrawn or rebuilt, and a tab
 * that isn't in front is only made invisible: it keeps its scroll position and whatever you were typing.
 * panels.js says how each extension's panel is opened and put into the form that docks.
 */
import { PANELS, panel, addCustom, dropCustom, DOCK_ICON } from './panels.js';
import { face, faceKey, forgetIcon, picker, settlePicker, dropPicker, pickIcon, ownIcon } from './icons.js';

const LOG = '[Docker]', KEY = 'docker';
const GAP = 8, BAR = 38, STRIP = 44;
const W_MIN = 300, W_MAX = 760, CHAT_MIN = 480, PER_SIDE = 3;
const root = document.documentElement;
const ctx = () => SillyTavern.getContext();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = n => `<i class="fa-solid ${n}" aria-hidden="true"></i>`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sideName = s => (s === 'left' ? 'Left' : 'Right');

// ───────────────────────────── settings ─────────────────────────────

/** cols: outermost first on each side. tabs: panel ids in tab order. want: panels you've left open.
 *  saved: each docked panel's own settings from before, put back when it's undocked. custom: windows you pointed at. */
const DEFAULTS = {
    v: 1, on: true, tabNames: true, next: 3,
    cols: [
        { id: 'c1', side: 'left', w: 400, tabs: [], active: null, folded: false, used: 0 },
        { id: 'c2', side: 'right', w: 420, tabs: [], active: null, folded: false, used: 0 },
    ],
    want: {}, saved: {}, custom: [],
};
/** Two layouts: one for when a chat is open (cols and want above), one for when none is (`home`, empty to begin with).
 *  cfg() reads as the settings with the current place's cols and want; edit() points it at the planner's instead. */
const HOME_LAYOUT = {
    cols: [
        { id: 'h1', side: 'left', w: 400, tabs: [], active: null, folded: false, used: 0 },
        { id: 'h2', side: 'right', w: 420, tabs: [], active: null, folded: false, used: 0 },
    ],
    want: {},
};
let place = 'chat', bound = null;
function raw() {
    const all = ctx().extensionSettings;
    const c = all[KEY] ??= {};
    for (const [k, v] of Object.entries(DEFAULTS)) if (c[k] === undefined) c[k] = structuredClone(v);
    c.home ??= structuredClone(HOME_LAYOUT);
    return c;
}
const isLayout = k => k === 'cols' || k === 'want';
const spot = (t, k) => (isLayout(k) && (bound || place) === 'home' ? t.home : t);
const cfg = () => new Proxy(raw(), {
    get: (t, k) => spot(t, k)[k],
    set: (t, k, v) => { spot(t, k)[k] = v; return true; },
});
const elsewhere = () => !!bound && bound !== place;
/** Runs a change made in the planner on the layout it's showing, which may not be the one on screen. */
function edit(f) {
    bound = planPlace;
    try { return f(); } finally { bound = null; sync(); }
}
const hasChat = () => { try { return !!ctx().getCurrentChatId(); } catch { return false; } };
const save = () => ctx().saveSettingsDebounced();
const colOf = id => cfg().cols.find(c => c.tabs.includes(id));
const onSide = side => cfg().cols.filter(c => c.side === side);
const allTabs = () => cfg().cols.flatMap(c => c.tabs);
const canOpen = p => !p.canOpen || p.canOpen();
const colName = c => { const l = onSide(c.side); return l.length < 2 ? sideName(c.side) : `${sideName(c.side)} ${l.indexOf(c) + 1}`; };

// ───────────────────────────── state ─────────────────────────────

let started = false;
let wide = null;                // null until the first look
let narrowShow = null;          // on a narrow window: the one panel you opened, shown its own way
const wasLive = {};             // panel id -> was on screen at the last look
const opening = new Set();      // panels Docker itself is bringing back: they don't jump to the front
const els = new Map();          // column id -> { bar, grip, sig }
let styleEl = null, lastCss = '';

const isWide = () => window.innerWidth >= 1001;
const working = () => started && cfg().on && isWide() && !elsewhere();
const parked = new Set();        // docked in the other layout only, and still open: kept as they were, out of sight, until you open them
/** Docked panels opened from a menu button: they're out of their column, their own way, until you close them. */
const out = new Map();
const inCol = id => !!colOf(id) && !out.has(id);
const shown = c => c.tabs.filter(id => { if (out.has(id)) return false; const p = panel(id); return p?.ready() && cfg().want[id] && p.live(); });
const front = (c, list = shown(c)) => (list.includes(c.active) ? c.active : list[0] ?? null);

// ───────────────────────────── docking ─────────────────────────────

/** Runs something that belongs to another extension: if it breaks, Docker says so and carries on. */
function guard(what, f) {
    try {
        const r = f();
        r?.catch?.(e => console.error(LOG, what, e));
        return r;
    } catch (e) { console.error(LOG, what, e); }
}

/** Switches a docked panel to the form that docks, remembering its own settings the first time. */
function applyPanel(id) {
    const p = panel(id), col = colOf(id), c = cfg();
    if (!p?.ready() || !col) return;
    guard(`docking ${p.name}`, () => {
        if (!c.saved[id]) c.saved[id] = p.save();
        p.apply(col.side, col.w);
    });
}
function restorePanel(id) {
    const p = panel(id), c = cfg(), was = c.saved[id];
    delete c.saved[id];
    if (was && p?.ready()) guard(`undocking ${p.name}`, () => p.restore(was));
}
/** Narrow window: the panel's own settings come back, without opening or closing anything. */
function quietRestore(id) {
    const p = panel(id);
    if (id === 'tracker' || p?.native) { restorePanel(id); return; }
    const c = cfg(), o = c.saved[id], s = p?.ready() && p.cfg?.();
    delete c.saved[id];
    if (o && s) { Object.assign(s, o); save(); }
}
function bringBack(id) {
    const p = panel(id);
    if (!p?.ready()) return;
    opening.add(id);
    Promise.resolve(guard(`opening ${p.name}`, () => p.open())).catch(() => {}).finally(() => { opening.delete(id); sync(); });
}

/** Puts a panel in a column, at a place among its tabs (left out: the end). Also moves and reorders docked ones. */
function dock(id, colId, at = null) {
    const c = cfg(), to = c.cols.find(x => x.id === colId), p = panel(id), from = colOf(id);
    if (!to || !p?.ready()) return;
    if (from && at != null && from === to && from.tabs.indexOf(id) < at) at--;
    if (from !== to || at != null) {
        for (const col of c.cols) { col.tabs = col.tabs.filter(x => x !== id); if (col.active === id) col.active = null; }
        to.tabs.splice(at ?? to.tabs.length, 0, id);
    }
    if (!elsewhere()) { out.delete(id); if (id === 'dossier') p.unpop(); }
    Object.assign(to, { active: id, folded: false, used: Date.now() });
    c.want[id] = true;
    save();
    if (working()) { applyPanel(id); bringBack(id); }
    sync();
}
function undock(id, { restore = true } = {}) {
    const c = cfg();
    if (!colOf(id)) return;
    for (const col of c.cols) { col.tabs = col.tabs.filter(x => x !== id); if (col.active === id) col.active = null; }
    delete c.want[id];
    if (!elsewhere()) { out.delete(id); if (restore) restorePanel(id); else delete c.saved[id]; }
    save();
    sync();
}
/** Brings a docked panel's tab to the front (and unfolds its column). */
function activate(id) {
    const col = colOf(id);
    if (!col) return;
    if (!isWide()) narrowShow = id;
    Object.assign(col, { active: id, folded: false, used: Date.now() });
    save();
    sync();
}
function addColumn(side) {
    const c = cfg();
    if (onSide(side).length >= PER_SIDE) return null;
    const col = { id: `c${c.next++}`, side, w: 400, tabs: [], active: null, folded: false, used: 0 };
    c.cols.push(col);
    save();
    return col;
}
function removeColumn(col) {
    for (const id of [...col.tabs]) undock(id);
    const c = cfg();
    c.cols = c.cols.filter(x => x !== col);
    save();
    sync();
}
function setOn(on) {
    const c = cfg();
    if (c.on === on) return;
    c.on = on;
    save();
    if (!on) for (const id of allTabs()) restorePanel(id);
    else if (isWide()) for (const id of allTabs()) if (c.want[id]) { applyPanel(id); bringBack(id); }
    sync();
}

// ───────────────────────────── layout ─────────────────────────────

/** Where SillyTavern's menu is (Yggdrasil's menu rail can sit on any edge): the columns stay out of its way. */
function rail() {
    const el = document.getElementById('top-settings-holder') || document.getElementById('top-bar');
    const o = { t: 0, l: 0, r: 0, b: 0 }, q = el?.getBoundingClientRect();
    if (!q || !q.width || !q.height || getComputedStyle(el).display === 'none') return o;
    const W = window.innerWidth, H = window.innerHeight;
    if (q.width >= q.height) { if (q.top + q.height / 2 < H / 2) o.t = q.bottom; else o.b = H - q.top; }
    else if (q.left + q.width / 2 < W / 2) o.l = q.right; else o.r = W - q.left;
    for (const k in o) o[k] = Math.max(0, Math.round(o[k]));
    return o;
}

/** Every column that has something in it, with its place on screen. If the chat would get too thin, the columns
 *  narrow, then the least recently used ones fold. */
function measure() {
    const r = rail();
    const list = cfg().cols.map(col => ({ col, tabs: shown(col) })).filter(x => x.tabs.length);
    for (const x of list) {
        x.front = front(x.col, x.tabs);
        x.alone = x.tabs.length === 1 && x.tabs[0] === 'tracker';
        // the tracker alone folds to its own strip, which says more than Docker's
        x.own = x.alone && panel('tracker').folded();
        x.folded = !x.alone && x.col.folded;
        x.w = x.own ? (parseFloat(root.style.getPropertyValue('--tks-bn-dock-used')) || 84) : x.folded ? STRIP : clamp(Number(x.col.w) || 400, W_MIN, W_MAX);
    }
    const room = window.innerWidth - r.l - r.r - CHAT_MIN;
    const total = () => list.reduce((n, x) => n + x.w + GAP, 0);
    const open = () => list.filter(x => !x.folded && !x.own);
    const over = total() - room;
    if (over > 0) {
        const can = open(), give = can.reduce((n, x) => n + x.w - W_MIN, 0);
        if (give > 0) for (const x of can) x.w = Math.floor(x.w - (x.w - W_MIN) * Math.min(1, over / give));
        for (const x of open().filter(y => !y.alone).sort((a, b) => (a.col.used || 0) - (b.col.used || 0))) {
            if (total() <= room) break;
            x.folded = true;
            x.w = STRIP;
        }
    }
    const at = { left: r.l, right: r.r };
    for (const x of list) { x.off = at[x.col.side]; at[x.col.side] += x.w + GAP; }
    return { list, r, left: at.left - r.l, right: at.right - r.r };
}

/** Where each docked panel should be on screen. A drawer inside a menu bar with a blur or a transform is placed from
 *  that bar's corner and not the window's: `shift` holds the difference, found by looking where it landed. */
const boxes = new Map(), shift = {};
function settle() {
    let moved = false;
    for (const [id, b] of boxes) {
        const p = panel(id);
        if (!p?.native || !p.live()) continue;
        const q = p.element().getBoundingClientRect(), s = shift[id] || [0, 0], dx = Math.round(b.left - q.left), dy = Math.round(b.top - q.top);
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) { shift[id] = [s[0] + dx, s[1] + dy]; moved = true; }
    }
    return moved;
}

/** An extension's own phone layout, for when its column is as narrow as a phone: the rules it wrote for
 *  "@media (max-width: …)" again, without the condition, for the widths the column is under. */
const fitRules = new Map();
function fitCss(p, w) {
    const n = document.styleSheets.length;
    let got = fitRules.get(p.id);
    if (got?.n !== n) {
        got = { n, rules: [] };
        for (const sheet of document.styleSheets) {
            let rules;
            try { rules = sheet.cssRules; } catch { continue; }
            for (const r of rules) {
                const max = r instanceof CSSMediaRule && /^\(max-width:\s*(\d+)px\)$/.exec(r.conditionText)?.[1];
                if (max) for (const q of r.cssRules) if (q.selectorText && p.fit.test(q.selectorText)) got.rules.push([Number(max), q.selectorText, q.style.cssText]);
            }
        }
        fitRules.set(p.id, got);
    }
    const scope = p.scope || (x => x);
    // `only`: which of the elements with these classes are the docked ones (a ::before stays at the end)
    const mark = x => (p.only ? x.replace(/(::?(?:before|after|placeholder|marker|-webkit-[\w-]+))?$/, m => p.only + m) : x);
    const under = sel => sel.split(/,(?![^(]*\))/).map(x => mark(scope(x.trim()))).map(x => (/^html/.test(x) ? x.replace(/^html/, 'html.dkr-on') : `html.dkr-on ${x}`)).join(', ');
    return got.rules.filter(([max]) => w <= max).map(([, sel, body]) => `${under(sel)} { ${body} }`).join('\n');
}

function layoutCss(m) {
    boxes.clear();
    const H = 'html.dkr-on:not(#d1):not(#d2)';     // outranks the panels' own docks and Yggdrasil's layouts
        const out = [];
    const docked = new Set(m.list.flatMap(x => x.tabs));
    for (const x of m.list) {
        const bar = x.tabs.length > 1 ? BAR : 0, L = x.col.side === 'left';
        for (const id of x.tabs) {
            const p = panel(id), sel = p.sel;
            // the tracker's designs with a pull tab need the tab's own room on the chat side
            const w = x.w - (x.alone && document.querySelector('#tks-banner .tks-dk-tab')?.offsetWidth ? 20 : 0);
            const [dx, dy] = shift[id] || [0, 0];
            const box = { left: (L ? x.off : window.innerWidth - x.off - w), top: m.r.t + bar, width: w, height: window.innerHeight - m.r.t - m.r.b - bar };
            boxes.set(id, box);
            out.push(`${H} ${sel} {
  position: fixed !important; inset: ${box.top + dy}px auto auto ${box.left + dx}px !important; width: ${box.width}px !important; height: ${box.height}px !important; box-sizing: border-box !important;
  min-width: 0 !important; max-width: none !important; min-height: 0 !important; max-height: none !important; margin: 0 !important; transform: none !important; resize: none !important; z-index: 31 !important;
  transition: none !important; animation: none !important; contain: none !important; border-radius: 0 !important; box-shadow: none !important; border-style: solid !important; border-width: ${L ? '0 1px 0 0' : '0 0 0 1px'} !important; }`);
            if (p.fit) out.push(fitCss(p, w), `${H} ${sel} { border-color: var(--lrt-line, var(--SmartThemeBorderColor, #444)) !important; }`);
            if (id === 'tracker' && !x.own) out.push(`${H} ${sel} { --tks-bn-dock-w: ${w}px !important; }`);
        }
    }
    // a panel with a dock of its own that isn't docked here keeps it, inside these columns
    if (docked.has('tracker')) out.push(`${H} { --tks-room-l: 0px !important; --tks-room-r: 0px !important; }`);
    else out.push(`${H} #tks-banner.tks-bn-mode-dock.is-left { margin-left: ${m.left}px; } ${H} #tks-banner.tks-bn-mode-dock:not(.is-left) { margin-right: ${m.right}px; }`);
    if (docked.has('chronicle')) out.push(`${H} { --chr-room-l: 0px !important; --chr-room-r: 0px !important; }`);
    else out.push(`${H} .chr-ws.is-dock.is-dock-left { margin-left: ${m.left}px; } ${H} .chr-ws.is-dock:not(.is-dock-left) { margin-right: ${m.right}px; }`);
    if (!docked.has('muse')) out.push(`${H} .muse-panel { right: ${m.r.r + m.right}px; }`);
    // Dossier's Library, on the start page, sits where the chat would
    // when that's narrow, a card's details show once you pick one
    if (m.list.length && window.innerWidth - m.r.l - m.r.r - m.left - m.right < 1000) out.push(`${H} .lrt-lib:not(.is-overlay):not(:has(.lrt-lib-card.is-open)) .lrt-lib-detail { display: none !important; }`);
    if (m.list.length) out.push(`${H} .lrt-lib:not(.is-overlay) { left: ${m.r.l + m.left}px !important; right: ${m.r.r + m.right}px !important; }`);
    if (m.list.length) {
        const l = `${m.r.l + m.left}px + var(--tks-room-l, 0px) + var(--chr-room-l, 0px)`, r = `${m.r.r + m.right}px + var(--tks-room-r, 0px) + var(--chr-room-r, 0px)`;
        out.push(`${H} #sheld#sheld#sheld { left: calc(${l}) !important; right: calc(${r}) !important; width: min(var(--sheldWidth, 100vw), calc(100vw - (${l}) - (${r}))) !important; max-width: none !important; margin-left: auto !important; margin-right: auto !important; }`);
    }
    return out.join('\n');
}
/** Narrow window: panels go back to their own ways; only the one you opened shows. */
const narrowCss = () => allTabs().filter(id => id !== 'tracker' && id !== narrowShow && panel(id) && !panel(id).native)
    .map(id => `html.dkr-narrow ${panel(id).base}, html.dkr-narrow ${panel(id).base} * { visibility: hidden !important; pointer-events: none !important; }`).join('\n');
const parkedCss = () => [...parked].map(id => `html ${panel(id).base}, html ${panel(id).base} * { visibility: hidden !important; pointer-events: none !important; }`).join('\n')
    + (parked.has('muse') ? '\nhtml.muse-open.muse-open #sheld#sheld { margin-right: auto !important; }' : '');
/** No chat open: Scribe's and Chronicle's docks of their own have nothing to show, and the Library is see-through.
 *  They'd also turn up early, as a chat loads. Hidden until you're in it. */
const homeCss = () => (cfg().on && place === 'home' ? `html #tks-banner.tks-bn-mode-dock, html #tks-banner.tks-bn-mode-dock *, html .chr-ws.is-dock, html .chr-ws.is-dock * { visibility: hidden !important; pointer-events: none !important; }
html.tks-bn-docked.tks-bn-docked, html.chr-docked.chr-docked, html:root { --tks-room-l: 0px !important; --tks-room-r: 0px !important; --chr-room-l: 0px !important; --chr-room-r: 0px !important; }` : '');
function setCss(t) {
    t += `\n${homeCss()}`;
    if (parked.size) t += `\n${parkedCss()}`;
    if (!styleEl) { styleEl = document.createElement('style'); styleEl.id = 'dkr-layout'; document.head.append(styleEl); }
    if (t !== lastCss) { lastCss = t; styleEl.textContent = t; }
}
const flag = (cls, on) => { if (root.classList.contains(cls) !== !!on) root.classList.toggle(cls, !!on); };

/** Tabs that aren't in front carry a mark, and style.css hides whatever has it. The layout's own stylesheet stays as it is
 *  when you switch tabs: only the panel you left and the one you came to are touched, whatever else is on the page. */
const BACK = 'data-dkr-back';
let backs = new Set();
const tops = new WeakMap();
function hideBehind(list) {
    const next = new Set();
    for (const x of list) for (const id of x.tabs) {
        const p = panel(id), away = id !== x.front || x.folded;
        for (const el of p.all?.() || [p.element()]) if (el && (away || (p.settle && !el.hasAttribute('data-dkr-front')))) next.add(el);
    }
    // a panel that scrolls as a whole would come back at its top
    for (const el of backs) if (!next.has(el)) { el.removeAttribute(BACK); if (tops.get(el)) el.scrollTop = tops.get(el); }
    for (const el of next) if (!el.hasAttribute(BACK)) { tops.set(el, el.scrollTop); el.setAttribute(BACK, ''); }
    backs = next;
}
function draw() {
    const m = measure();
    hideBehind(m.list);
    setCss(layoutCss(m));
    if (settle()) setCss(layoutCss(m));
    const seen = new Set();
    for (const x of m.list) {
        const id = x.col.id;
        seen.add(id);
        let e = els.get(id);
        if (!e) {
            e = { bar: document.createElement('div'), grip: document.createElement('div'), sig: '' };
            e.bar.className = 'dkr-bar';
            e.grip.className = 'dkr-grip';
            e.bar.dataset.col = e.grip.dataset.col = id;
            document.body.append(e.bar, e.grip);
            els.set(id, e);
        }
        const L = x.col.side === 'left', side = L ? 'left' : 'right', other = L ? 'right' : 'left';
        e.bar.hidden = !(x.folded || x.tabs.length > 1);
        e.bar.classList.toggle('is-strip', x.folded);
        e.bar.classList.toggle('is-left', L);
        Object.assign(e.bar.style, { top: `${m.r.t}px`, [side]: `${x.off}px`, [other]: 'auto', width: `${x.w}px`, bottom: x.folded ? `${m.r.b}px` : 'auto', height: x.folded ? 'auto' : `${BAR}px` });
        e.grip.hidden = x.folded || x.own;
        Object.assign(e.grip.style, { top: `${m.r.t}px`, bottom: `${m.r.b}px`, [side]: `${x.off + x.w - 2}px`, [other]: 'auto' });
        drawBar(e, x, L);
        fitTabs(e, x);
    }
    for (const [id, e] of els) if (!seen.has(id)) { e.bar.remove(); e.grip.remove(); els.delete(id); }
}
/** Names on every tab while they fit, then only on the one in front; past that the tabs scroll. */
function fitTabs(e, x) {
    const key = `${e.sig}|${x.w}`;
    if (e.fit === key || x.folded || e.bar.hidden) return;
    e.fit = key;
    const list = e.bar.querySelector('.dkr-tabs');
    e.bar.classList.remove('is-tight');
    if (list.scrollWidth > list.clientWidth + 1) e.bar.classList.add('is-tight');
    const on = list.querySelector('.is-on');
    if (on) list.scrollLeft = on.offsetLeft - list.offsetLeft - (list.clientWidth - on.offsetWidth) / 2;
}
function drawBar(e, x, L) {
    const name = colName(x.col), names = cfg().tabNames;
    const sig = JSON.stringify([x.tabs, x.tabs.map(t => faceKey(panel(t))), x.front, x.folded, L, name, names, x.alone]);
    if (sig === e.sig) return;
    e.sig = sig;
    const word = x.folded ? 'Open' : 'Fold';
    const fold = `<button type="button" class="dkr-fold" data-dkr="fold" title="${word} this column" aria-label="${word} the ${name} column">${icon(L !== x.folded ? 'fa-angles-left' : 'fa-angles-right')}</button>`;
    const tabs = x.tabs.map(t => {
        const p = panel(t), on = t === x.front;
        return `<button type="button" class="dkr-tab${on && !x.folded ? ' is-on' : ''}" role="tab" aria-selected="${on && !x.folded}" tabindex="${on ? 0 : -1}" data-dkr="tab" data-dkr-drag="${t}" data-id="${t}" title="${esc(p.name)}" aria-label="${esc(p.name)}">${face(p)}${names && !x.folded ? `<span>${esc(p.name)}</span>` : ''}</button>`;
    }).join('');
    const had = e.bar.contains(document.activeElement);
    const list = `<div class="dkr-tabs" role="tablist"${x.folded ? ' aria-orientation="vertical"' : ''} aria-label="${name} column">${tabs}</div>`;
    e.bar.innerHTML = x.folded ? fold + list : list + fold;
    if (had) e.bar.querySelector('[tabindex="0"]')?.focus();
    e.grip.title = 'Drag to change the width';
    // a tab bar has a fold button of its own, and so does the tracker
    const only = x.tabs.length === 1 && panel(x.tabs[0]);
    e.grip.innerHTML = !only || x.alone ? '' : `<span class="dkr-gripbtns"><button type="button" data-dkr="fold" title="Fold this column" aria-label="Fold the ${name} column">${icon(L ? 'fa-chevron-left' : 'fa-chevron-right')}</button><button type="button" data-dkr-dock="${only.id}" title="Move ${esc(only.name)}: click for the layout, or drag it to a column" aria-label="Move ${esc(only.name)}">${DOCK_ICON}</button></span>`;
}
/** An open drawer or panel with no top bar of its own gets a dock button hung on its edge. */
const handles = new Map();
function drawHandles(on) {
    for (const p of PANELS) {
        if (!p.handle) continue;
        const q = on && !colOf(p.id) && p.ready() && p.live() ? p.element().getBoundingClientRect() : null;
        let h = handles.get(p.id);
        if (!q || q.width < 60 || q.height < 40) { h?.remove(); handles.delete(p.id); continue; }
        if (!h) {
            h = document.createElement('button');
            h.type = 'button';
            h.className = 'dkr-handle';
            h.dataset.dkrDock = p.id;
            h.title = `Dock ${p.name}: click for the layout, or drag it to a column`;
            h.setAttribute('aria-label', `Dock ${p.name}`);
            h.innerHTML = DOCK_ICON;
            document.body.append(h);
            handles.set(p.id, h);
        }
        const W = window.innerWidth, right = W - q.right >= 34, left = q.left >= 34;
        const x = right ? q.right : left ? q.left - 32 : q.left + q.width / 2 - 16;
        h.classList.toggle('is-left', !right && left);
        Object.assign(h.style, { left: `${Math.round(x)}px`, top: `${Math.round(Math.max(0, q.top) + 10)}px` });
    }
}
function clearBars() {
    hideBehind([]);
    for (const e of els.values()) { e.bar.remove(); e.grip.remove(); } els.clear(); }

// ───────────────────────────── keeping up with the panels ─────────────────────────────

/** In a chat, or not: looked at every time, since a chat can also go without SillyTavern saying so. One closing on
 *  its way to another isn't leaving, so "not in a chat" has to still be true a moment later. */
let leaving = 0;
const libraries = document.getElementsByClassName('lrt-lib');
function whereabouts() {
    // the Library stays up while a chat is still loading behind it: until it goes, you're still there
    const library = [...libraries].some(l => !l.classList.contains('is-overlay'));
    if (library || hasChat()) {
        clearTimeout(leaving);
        leaving = 0;
        place = library ? 'home' : 'chat';
    } else if (place === 'chat' && !leaving) {
        leaving = setTimeout(() => { leaving = 0; if (!hasChat()) { place = 'home'; sync(); } }, 150);
    }
}

let syncing = false, again = false, lastPlace = null;
/** Looks at which panels are on screen, notices the ones you opened or closed, and lays everything out. */
function sync() {
    if (!started || bound) return;
    whereabouts();
    if (syncing) { again = true; return; }
    syncing = true;
    try { syncNow(); } catch (e) { console.error(LOG, e); }
    syncing = false;
    if (again) { again = false; queueMicrotask(sync); }
}
function syncNow() {
    const c = cfg(), on = c.on, was = wide, moved = lastPlace !== place;
    wide = isWide();
    lastPlace = place;
    for (const id of parked) if (colOf(id) || !panel(id)?.live()) parked.delete(id);
    for (const p of PANELS) if (p.stays && colOf(p.id)) c.want[p.id] = true;
    const dossier = panel('dossier'), dossierIn = dossier.ready() && !!colOf('dossier');
    if (dossier.ready()) {
        dossier.home(on && wide && dossierIn);
        if (was !== wide || moved) dossier.unpop();
        // Edit in the Library opened this chat and its card, full width: still so
        if (moved && wide && place === 'chat' && dossierIn && dossier.outward && !parked.has('dossier')) dossier.popAll();
        const opened = dossier.settle(on && wide && dossierIn);
        if (dossier.opened) parked.delete('dossier');
        // one of its pages has just opened, from wherever: its tab comes forward
        if (opened && on && dossierIn && was !== null) {
            if (wide) Object.assign(colOf('dossier'), { active: 'dossier', folded: false, used: Date.now() }); else narrowShow = 'dossier';
            save();
        }
        if (!wide && narrowShow === 'dossier' && !dossier.page()) narrowShow = null;
    }
    if (was !== wide || moved) {                           // crossed the narrow line, or into or out of a chat
        narrowShow = null;
        // opened from a menu button and still up: it belongs to the layout being left, so it's put away with it
        for (const id of out.keys()) { const p = panel(id); if (!colOf(id) && p?.ready() && !p.native && p.live()) parked.add(id); }
        out.clear();
        for (const id of Object.keys(c.saved)) {
            if (colOf(id)) continue;
            const p = panel(id);
            quietRestore(id);
            if (p?.ready() && !p.native && id !== 'tracker' && p.live()) parked.add(id);
        }
        if (on) for (const id of allTabs()) {
            if (!wide) quietRestore(id);
            else if (c.want[id]) { applyPanel(id); bringBack(id); }
        }
        for (const p of PANELS) wasLive[p.id] = !!p.ready() && p.live();
        if (on && wide) for (const ms of [700, 1800]) setTimeout(bringAllBack, ms);     // some can't open until the chat is ready
    }
    for (const p of PANELS) {
        if (!p.ready()) continue;
        const el = p.element(), live = p.live(), before = !!wasLive[p.id], col = colOf(p.id);
        if (el) { watch(el, p); if (on) p.button?.(el); }
        wasLive[p.id] = live;
        if (out.has(p.id)) { if (live) out.get(p.id).up = true; else comeBack(p.id); continue; }
        if (live !== before && p.handle) later();       // drawers slide open: their handle follows
        if (!on || !col || live === before || (p.native && !wide)) continue;
        if (live) {
            if (c.want[p.id] && !p.custom) continue;
            c.want[p.id] = true;                           // opened again: back to its column, in front
            Object.assign(col, { active: p.id, folded: false, used: Date.now() });
            if (wide) { applyPanel(p.id); bringBack(p.id); } else narrowShow = p.id;
            save();
            continue;
        }
        if (opening.has(p.id)) continue;                   // on its way out from before, and about to be opened again
        if (p.stays) { if (wide) bringBack(p.id); else if (narrowShow === p.id) narrowShow = null; continue; }
        const why = p.gone();
        if (why === 'closed' || (!wide && why === 'full')) { c.want[p.id] = false; save(); }
        else if (wide && why === 'full') { applyPanel(p.id); bringBack(p.id); }
        else if (wide && why === 'moved') undock(p.id, { restore: false });
        if (narrowShow === p.id) narrowShow = null;
    }
    flag('dkr-narrow', on && !wide);
    flag('dkr-on', on && wide);
    drawHandles(on && wide);
    if (!on || !wide) { setCss(on ? narrowCss() : ''); clearBars(); drawPlan(); return; }
    // joined by another panel, the tracker unfolds: a column of tabs folds as a whole
    const tc = colOf('tracker'), crowd = !!tc && shown(tc).length > 1;
    if (crowd && panel('tracker').folded()) panel('tracker').toggleFold();
    flag('dkr-tracker-tabs', crowd);
    flag('dkr-tracker', !!tc);
    flag('dkr-chronicle', inCol('chronicle'));
    for (const p of PANELS) if (p.grip || p.stays) flag(`dkr-${p.id}`, inCol(p.id));
    draw();
    drawPlan();
}

/** Some panels have nothing to show without a chat or a character; they come back with the next one. */
function bringAllBack() {
    if (working()) for (const id of allTabs()) { const p = panel(id); if (p?.ready() && cfg().want[id] && !opening.has(id) && canOpen(p) && !p.live()) bringBack(id); }
    sync();
}

/** Closed, a panel that was out goes back to its column (once SillyTavern is done closing it). */
function comeBack(id) {
    const o = out.get(id);
    if (o.timer) return;
    o.timer = setTimeout(() => {
        o.timer = 0;
        if (out.get(id) !== o || panel(id).live()) return;
        out.delete(id);
        const c = cfg();
        if (c.on && isWide() && colOf(id)) { c.want[id] = true; applyPanel(id); bringBack(id); }
        sync();
    }, o.up ? 260 : 480);
}
/** A menu button opens a docked panel the way it would without Docker. False: nothing special to do, it's docked by nature. */
function popOut(o, stop) {
    const { p } = o, live = p.live();
    if (p.id === 'dossier') { p.outward = true; if (p.pop(o.page)) stop(); sync(); return true; }
    if (p.id === 'chronicle' && cfg().saved.chronicle?.mode === 'dock') return false;
    if (out.has(p.id)) return true;
    out.set(p.id, { up: live && !p.close, timer: 0 });
    if (p.native && !p.toggles) p.close();              // a drawer: closed first, so the button opens it (or whatever takes that button over)
    else {
        if (!p.native) quietRestore(p.id);
        if (o.toggle && live) stop();                   // it's open already, and the button would close it
    }
    sync();
    return true;
}
const MENUS = '.drawer-toggle, #extensionsMenu, #options';
/** Yggdrasil's own icons in the menu bar open things through code: a panel opened right after one was asked for there. */
let menuAt = 0;

const watched = new WeakSet();
let mo = null;
function watch(el, p) {
    if (watched.has(el)) return;
    watched.add(el);
    mo.observe(el, { attributes: true, attributeFilter: ['hidden', 'class', 'data-mode', 'data-look', ...(p.watchStyle ? ['style'] : [])] });
    if (!p.button) return;
    // panels redraw their top bars: the dock button goes back in before the next frame
    new MutationObserver(() => { if (cfg().on) if (p.element() === el) p.button(el); }).observe(el, { childList: true, subtree: true });
}
const ownClasses = s => String(s || '').split(/\s+/).filter(x => x && !x.startsWith('dkr-')).sort().join(' ');
/** Looks again next frame, and once things have had time to slide into place. Asked for many times over, it's still one look. */
let frame = 0;
const looks = {};
function later() {
    frame ||= requestAnimationFrame(() => { frame = 0; sync(); });
    for (const ms of [160, 520]) { clearTimeout(looks[ms]); looks[ms] = setTimeout(sync, ms); }
}
function watchAll() {
    mo = new MutationObserver(sync);
    mo.observe(document.body, { childList: true });
    // the menu rail slides when it opens, folds or changes sides; the tracker folds with a class on <html>
    new MutationObserver(recs => { if (recs.some(r => ownClasses(r.oldValue) !== ownClasses(root.className))) later(); })
        .observe(root, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    new MutationObserver(later).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const holder = document.getElementById('top-settings-holder');
    if (holder) { new ResizeObserver(later).observe(holder); 
        // SillyTavern's drawers are inside the menu bar: every button and switch in them fades, and none of that moves the bar
        holder.addEventListener('transitionend', e => { if (!e.target.closest?.('.drawer-content')) later(); });
    }
    window.addEventListener('resize', sync);
}

// ───────────────────────────── the planner ─────────────────────────────

/** One window, always in the same place, open until you're done. Everything in it applies at once. */
let plan = null, planSig = '', armed = null, iconFor = null, planFrom = null, planPlace = 'chat';
function openPlan(id = null, from = null) {
    armed = typeof id === 'string' && panel(id)?.ready() ? id : null;
    iconFor = null;
    if (!plan) {
        planFrom = from;
        planPlace = place;
        plan = document.createElement('div');
        plan.className = 'dkr-plan';
        plan.setAttribute('role', 'dialog');
        plan.setAttribute('aria-label', 'Dock layout');
        document.body.append(plan);
        planSig = '';
        drawPlan();
        (plan.querySelector('.dkr-put') || plan.querySelector('.dkr-done'))?.focus({ preventScroll: true });
    } else drawPlan();
}
/** The picker takes the columns' place for as long as it's open; the list of panels stays, to go from one to the next. */
function showIcons(id) {
    const last = iconFor;
    iconFor = id;
    armed = null;
    drawPlan();
    if (!plan) return;
    if (id) plan.querySelector('.dkr-isearch')?.focus({ preventScroll: true });
    else plan.querySelector(`.dkr-iconb[data-id="${last}"]`)?.focus({ preventScroll: true });
}
function closePlan() {
    plan?.remove();
    plan = null;
    armed = null;
    iconFor = null;
    dropPicker();
    if (planFrom?.isConnected) planFrom.focus?.({ preventScroll: true });
    planFrom = null;
}
function drawPlan() {
    if (!plan || drag?.on) return;
    const was = bound;
    bound = planPlace;
    try { paintPlan(); } finally { bound = was; }
}
function paintPlan() {
    const c = cfg(), arm = armed && panel(armed), dress = iconFor && panel(iconFor);
    const list = PANELS.filter(p => p.ready());
    const sig = JSON.stringify([c.cols.map(x => [x.id, x.side, x.w, x.tabs]), armed, iconFor, list.map(p => [p.id, p.name, faceKey(p), canOpen(p) || p.live()]), isWide(), c.on, planPlace, place]);
    if (sig === planSig) return;
    planSig = sig;
    const item = (p, docked) => `<div class="dkr-item${p.id === armed || p.id === iconFor ? ' is-on' : ''}" data-item="${p.id}"><button type="button" class="dkr-iconb" data-dkr="icon" data-id="${p.id}" data-dkr-drag="${p.id}" aria-pressed="${p.id === iconFor}" title="Change the icon" aria-label="Change the icon of ${esc(p.name)}">${face(p)}</button><button type="button" class="dkr-itemb" data-dkr="arm" data-id="${p.id}" data-dkr-drag="${p.id}" aria-pressed="${p.id === armed}" title="${esc(p.name)}: drag it, or click it and then a column"><span>${esc(p.name)}</span></button>${docked
        ? `<button type="button" class="dkr-x" data-dkr="undock" data-id="${p.id}" title="Undock ${esc(p.name)}" aria-label="Undock ${esc(p.name)}">${icon('fa-xmark')}</button>`
        : p.custom ? `<button type="button" class="dkr-x" data-dkr="forget" data-id="${p.id}" title="Take ${esc(p.name)} off this list" aria-label="Take ${esc(p.name)} off this list">${icon('fa-xmark')}</button>` : ''}</div>`;
    const column = col => {
        const n = colName(col), its = col.tabs.map(panel).filter(p => p?.ready());
        const waits = its.filter(p => p.needs && !p.live() && !canOpen(p));
        return `<section class="dkr-col" data-drop="${col.id}" aria-label="${n} column">
            <header><b>${n}</b><button type="button" class="dkr-x" data-dkr="rmcol" data-col="${col.id}" title="Remove this column${its.length ? ' and undock what is in it' : ''}" aria-label="Remove the ${n} column">${icon('fa-trash-can')}</button></header>
            <div class="dkr-items">${its.map(p => item(p, true)).join('')}${its.length || arm ? '' : '<p class="dkr-empty">Empty. Drag a panel here.</p>'}
            ${arm && !col.tabs.includes(armed) ? `<button type="button" class="dkr-put" data-dkr="put" data-col="${col.id}">Put ${esc(arm.name)} here</button>` : ''}
            ${waits.map(p => `<p class="dkr-empty">${esc(p.name)} is waiting for ${esc(p.needs)}.</p>`).join('')}</div>
            <label class="dkr-width"><span>Width</span><input type="number" class="dkr-w" data-col="${col.id}" min="${W_MIN}" max="${W_MAX}" step="10" value="${Math.round(col.w)}" aria-label="${n} column width in pixels"></label></section>`;
    };
    const add = side => (onSide(side).length < PER_SIDE ? `<button type="button" class="dkr-add" data-dkr="addcol" data-side="${side}" data-drop="new-${side}" title="Add a column on the ${side}" aria-label="Add a column on the ${side}">${icon('fa-plus')}</button>` : '');
    const free = list.filter(p => !colOf(p.id));
    const worn = dress ? c.cols.flatMap(x => x.tabs).map(panel).filter(p => p?.ready()) : [];       // the picker covers the columns: their panels are listed here
    const groups = ['Extensions', 'SillyTavern', 'Added by you'].map(g => { const its = free.filter(p => p.group === g); return its.length ? `<h4>${g}</h4>${its.map(p => item(p, false)).join('')}` : ''; }).join('');
    const key = b => [b.dataset.dkr, b.dataset.col, b.dataset.id, b.dataset.side, b.dataset.n, b.tagName, b.type].join('|');
    const keep = plan.contains(document.activeElement) ? key(document.activeElement) : null, scroll = plan.querySelector('.dkr-traylist')?.scrollTop || 0;
    plan.innerHTML = `<header class="dkr-planhead"><b>Dock layout</b><div class="dkr-places" role="group" aria-label="Which layout">${[['chat', 'In a chat'], ['home', 'No chat open']].map(([k, n]) => `<button type="button" data-dkr="place" data-id="${k}" aria-pressed="${k === planPlace}">${n}</button>`).join('')}</div><span>${!c.on ? 'Docker is off: turn it on in the Extensions panel.' : !isWide() ? 'Columns show on windows at least 1001 pixels wide.' : dress ? `Choose an icon for ${esc(dress.name)}.` : arm ? `Choose a column for ${esc(arm.name)}.` : planPlace !== place ? (planPlace === 'home' ? 'You will see these on the Library or welcome page.' : 'You will see these once you open a chat.') : 'Drag panels into columns, between them, or back out. Click an icon to change it.'}</span><button type="button" class="dkr-done" data-dkr="done">Done</button></header>
        <div class="dkr-planbody"><aside class="dkr-tray" data-drop="none"><div class="dkr-traylist">${worn.length ? `<h3>Docked</h3>${worn.map(p => item(p, false)).join('')}` : ''}<h3>Not docked</h3>${groups || '<p class="dkr-empty">Everything is docked.</p>'}</div>
            <button type="button" class="dkr-pickwin" data-dkr="pickwin" title="For a window that isn't listed. Open it first, then click this and point at it.">${icon('fa-arrow-pointer')} Add another window</button></aside>
        ${dress ? '<div class="dkr-pickspot"></div>' : `<div class="dkr-stage">${onSide('left').map(column).join('')}${add('left')}<div class="dkr-chat">${icon(planPlace === 'home' ? 'fa-book-open' : 'fa-comments')}<span>${planPlace === 'home' ? 'Library' : 'Chat'}</span></div>${add('right')}${onSide('right').reverse().map(column).join('')}</div>`}</div>`;
    if (dress) { plan.querySelector('.dkr-pickspot').replaceWith(picker(dress, () => { save(); sync(); drawPlan(); })); settlePicker(); }
    plan.querySelector('.dkr-traylist').scrollTop = scroll;
    if (keep) ([...plan.querySelectorAll('button, input, select')].find(b => key(b) === keep) || plan.querySelector('.dkr-done')).focus({ preventScroll: true });
}

// ───────────────────────────── pointing at a window that isn't listed ─────────────────────────────

let picking = null;
/** The window under the pointer: its outermost floating box, if it has a name to find it by again. */
function windowAt(t) {
    if (!t?.closest || t.closest('.dkr-pickbar')) return null;
    const known = PANELS.find(p => p.ready() && p.element()?.contains(t));
    if (known) return { known, el: known.element() };
    let el = null;
    for (let e = t; e && e !== document.body && e !== root; e = e.parentElement) {
        if (e.matches('#sheld, #top-settings-holder, #top-bar, #bg1, dialog, .dkr-bar, .dkr-grip, .dkr-handle')) return null;
        if (/^(fixed|absolute)$/.test(getComputedStyle(e).position)) el = e;
    }
    if (!el) return null;
    const cls = [...el.classList].filter(c => /^[\w-]+$/.test(c) && !/^(is|has)-|open|active|show|visible|hidden|drag/i.test(c));
    const sel = el.id ? `#${CSS.escape(el.id)}` : cls.length ? `.${cls.map(c => CSS.escape(c)).join('.')}` : null;
    if (!sel || document.querySelectorAll(sel).length !== 1) return null;
    const words = el.getAttribute('aria-label') || el.querySelector('h1, h2, h3, h4, [class*="title"]')?.textContent || (el.id || cls[0]).replace(/[-_]+/g, ' ');
    const name = words.trim().replace(/\s+/g, ' ').slice(0, 28) || 'Window';
    return { el, sel, name: name[0].toUpperCase() + name.slice(1) };
}
function startPick() {
    const bar = document.createElement('div'), mark = document.createElement('div');
    bar.className = 'dkr-pickbar';
    bar.innerHTML = `<span>Click the window you want to dock.</span><button type="button" data-dkr="pickstop">Cancel</button>`;
    mark.className = 'dkr-pickmark';
    mark.hidden = true;
    document.body.append(bar, mark);
    plan.hidden = true;
    picking = { bar, mark };
}
function stopPick() {
    picking?.bar.remove();
    picking?.mark.remove();
    picking = null;
    if (plan) { plan.hidden = false; drawPlan(); }
}
function pickAt(t) {
    const w = windowAt(t);
    if (!w) { toastr.info('That is not a window Docker can hold. Try its title or an empty part of it.', 'Docker'); return; }
    let id = w.known?.id;
    if (!id) {
        const c = cfg();
        id = `w${Date.now().toString(36)}`;
        c.custom.push({ id, name: w.name, sel: w.sel });
        addCustom(c.custom.at(-1));
        save();
    }
    armed = id;
    stopPick();
    sync();
}

// ───────────────────────────── dragging panels ─────────────────────────────

/** From a tab, a dock button or a panel in the planner, to a column in the planner or on the page itself. */
let drag = null, skipClick = 0;
function startDrag(e, el) {
    if (e.button) return;
    const id = el.dataset.dkrDrag || el.dataset.dkrDock, p = panel(id);
    if (!p?.ready()) return;
    const inPlan = !!el.closest('.dkr-plan'), x0 = e.clientX, y0 = e.clientY;
    if (e.pointerType === 'mouse') e.preventDefault();
    drag = { id, on: false, to: null };
    let ghost = null, zones = null, line = null;
    const move = ev => {
        if (!drag.on) {
            if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
            if (!inPlan && !working()) return;
            if (inPlan && iconFor) { iconFor = null; drawPlan(); }        // the columns come back, to drop it on
            drag.on = true;
            flag('dkr-dragging', true);
            ghost = document.createElement('div');
            ghost.className = 'dkr-ghost';
            ghost.innerHTML = `${face(p)}<span>${esc(p.name)}</span>`;
            line = document.createElement('div');
            line.className = 'dkr-line';
            line.hidden = true;
            document.body.append(ghost, line);
            if (!inPlan) document.body.append(zones = pageZones(id));
        }
        ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 10}px)`;
        aim(ev.clientX, ev.clientY, inPlan ? plan : zones, line);
    };
    const end = ev => {
        for (const [n, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', esc_]]) window.removeEventListener(n, f, true);
        const { on, to } = drag;
        drag = null;
        ghost?.remove(); zones?.remove(); line?.remove();
        document.querySelectorAll('.is-over').forEach(n => { if (n.closest('.dkr-plan')) n.classList.remove('is-over'); });
        flag('dkr-dragging', false);
        if (!on) return;
        skipClick = Date.now();
        planSig = '';
        if (ev.type === 'pointerup' && to) {
            armed = null;
            const drop = () => {
            if (to.col === 'none') undock(id);
            else if (/^new-/.test(to.col)) { const col = addColumn(to.col.slice(4)); if (col) dock(id, col.id); }
            else dock(id, to.col, to.at);
            };
            if (inPlan) edit(drop); else drop();
        }
        drawPlan();
    };
    const esc_ = ev => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); end(ev); } };
    for (const [n, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', esc_]]) window.addEventListener(n, f, true);
}
/** What's under the pointer: a column, and where among its tabs. */
function aim(x, y, inside, line) {
    const hit = (r, px = x, py = y) => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom;
    let over = null;
    for (const d of inside?.querySelectorAll('[data-drop]') || []) {
        const on = !over && hit(d.getBoundingClientRect());
        d.classList.toggle('is-over', on);
        if (on) over = d;
    }
    line.hidden = true;
    drag.to = null;
    if (!over) return;
    const col = over.dataset.drop;
    drag.to = { col, at: null };
    const c = [...raw().cols, ...raw().home.cols].find(q => q.id === col);
    if (!c) return;
    const inPlan = inside === plan;
    const bar = !inPlan && els.get(col)?.bar, tabs = inPlan ? [...over.querySelectorAll('.dkr-item')] : bar && !bar.hidden && hit(bar.getBoundingClientRect()) ? [...bar.querySelectorAll('.dkr-tab')] : [];
    if (!tabs.length) return;
    const down = inPlan || bar.classList.contains('is-strip');
    const rs = tabs.map(t => t.getBoundingClientRect());
    let i = rs.findIndex(r => (down ? y < r.top + r.height / 2 : x < r.left + r.width / 2));
    if (i < 0) i = rs.length;
    // counted among all the column's panels, some of which may not be showing
    const ids = tabs.map(t => t.dataset.item || t.dataset.id);
    drag.to.at = i < ids.length ? c.tabs.indexOf(ids[i]) : c.tabs.indexOf(ids.at(-1)) + 1;
    const r = rs[Math.min(i, rs.length - 1)], after = i >= rs.length;
    Object.assign(line.style, down ? { left: `${r.left}px`, top: `${(after ? r.bottom : r.top) - 1}px`, width: `${r.width}px`, height: '3px' } : { left: `${(after ? r.right : r.left) - 1}px`, top: `${r.top}px`, width: '3px', height: `${r.height}px` });
    line.hidden = false;
}
/** Dragging on the page: every column as a place to drop, the empty ones and new ones too. */
function pageZones(id) {
    const m = measure(), box = document.createElement('div'), H = window.innerHeight - m.r.t - m.r.b;
    box.className = 'dkr-zones';
    const zone = (drop, side, off, w, text) => { box.insertAdjacentHTML('beforeend', `<div data-drop="${drop}" class="dkr-zone" style="${side}:${off}px;width:${w}px;top:${m.r.t}px;height:${H}px"><span>${esc(text)}</span></div>`); };
    const room = {};
    for (const side of ['left', 'right']) {
        for (const x of m.list) if (x.col.side === side) zone(x.col.id, side, x.off, x.w, colName(x.col));
        let off = m.r[side === 'left' ? 'l' : 'r'] + m[side];
        for (const c of onSide(side)) if (!m.list.some(x => x.col === c)) { zone(c.id, side, off, 130, `${colName(c)} (empty)`); off += 138; }
        if (onSide(side).length < PER_SIDE) { zone(`new-${side}`, side, off, 90, 'New column'); off += 98; }
        room[side] = off;
    }
    if (colOf(id)) zone('none', 'left', room.left, Math.max(80, window.innerWidth - room.left - room.right), 'Undock');
    return box;
}

// ───────────────────────────── clicks, keys, dragging ─────────────────────────────

const CONTROLS = 'button, input, select, a, label, summary, textarea, [role="tab"]';
const OURS = '.dkr-plan, .dkr-bar, .dkr-grip, .dkr-handle, .dkr-pickbar, [data-dkr-dock]';
const dockedAt = t => PANELS.find(p => inCol(p.id) && p.ready() && p.element()?.contains(t));

/** The docked panel that a click on something elsewhere is about to open. */
function openerFor(t) {
    const toggle = t.closest('.drawer-toggle'), jump = t.closest('.drawer-opener')?.dataset.target;
    const holder = toggle?.parentElement || (jump && document.getElementById(jump));
    if (holder) {
        const p = PANELS.find(x => x.native && x.handle && x.element()?.parentElement === holder);
        if (p && colOf(p.id)) return { p, toggle: !!toggle };
        if (!toggle || p?.live()) return null;
        const ds = panel('dossier'), page = (colOf('dossier') || parked.has('dossier')) && ds.ready() && ds.takesButton(holder.id);
        if (page) return { p: ds, toggle: false, page };
        const lk = panel('lorekeeper');
        if (toggle && holder.id === 'WI-SP-button' && !p?.live() && (colOf('lorekeeper') || parked.has('lorekeeper')) && lk.ready() && lk.takesButton()) return { p: lk, toggle: false };
        return null;
    }
    const p = PANELS.find(x => x.openers && (colOf(x.id) || parked.has(x.id)) && x.ready() && t.closest(x.openers));
    return p ? { p, toggle: !!p.toggles && !!t.closest(p.toggles) } : null;
}

function bind() {
    window.addEventListener('click', e => {
        const t = e.target;
        if (!t?.closest) return;
        const stop = () => { e.preventDefault(); e.stopPropagation(); };
        if (Date.now() - skipClick < 250) { skipClick = 0; stop(); return; }
        const b = t.closest('[data-dkr-dock]');
        if (b) { stop(); openPlan(b.dataset.dkrDock, b); return; }
        const d = t.closest('[data-dkr]');
        if (d) { stop(); act(d); return; }
        if (t.closest('.dkr-plan, .dkr-bar, .dkr-grip')) { e.stopPropagation(); return; }
        if (picking) { stop(); pickAt(t); return; }
        if (!cfg().on) return;
        const bar = t.closest('#top-settings-holder') && !t.closest('.drawer-content');
        if (bar || t.closest('#extensionsMenu')) menuAt = Date.now();
        // a page opened from a full-width page, or from the Library, is full width too
        // (buttons pressed through code, as panels come back with a chat, don't change what you asked for)
        const outward = !!t.closest('[data-dkr-out], .lrt-lib:not(.is-overlay)');
        if ((outward || e.isTrusted) && !t.closest('dialog, .cw-menu')) panel('dossier').outward = outward;
        const inside = dockedAt(t);
        if (inside) {
            if (working() && inside.back && boxes.get(inside.id)?.width <= 760 && inside.back(t)) { stop(); return; }
            if (working()) inside.clicked?.(e);
        }
        const o = openerFor(t);
        if (!o || (e.altKey && !o.p.native)) return;        // Alt: SillyTavern's own, not the extension that takes its button
        const { p } = o, wideNow = isWide();
        if (opening.has(p.id)) return;          // Docker's own click, to open it
        if (!wideNow && p.native) return;
        if (parked.delete(p.id)) {
            // still open from the other layout: it only has to show again
            const kind = o.page || (p.raise && (t.closest('#cwp_menu_item') ? 'persona' : 'char'));
            if (o.toggle || (kind && p.raise(kind))) stop();
            sync();
            return;
        }
        if (wideNow && t.closest(MENUS)) {
            o.page ||= p.raise && (t.closest('#cwp_menu_item') ? 'persona' : 'char');
            if (popOut(o, stop)) return;
        }
        const col = colOf(p.id), live = p.live(), showing = live && (wideNow ? front(col) === p.id && !isFolded(col) : narrowShow === p.id);
        if (p.native) {
            // a docked drawer's icon: bring its tab forward; when it's already in front, close it, as the icon always has
            stop();
            document.getElementById('options')?.style.setProperty('display', 'none');
            if (showing && o.toggle) { cfg().want[p.id] = false; p.close(); save(); sync(); return; }
            cfg().want[p.id] = true;
            activate(p.id);
            if (!live) bringBack(p.id);
            return;
        }
        // Muse's menu entry closes it when it's open: with its tab behind another, bring it to the front instead
        if (o.toggle && live) { if (showing) return; stop(); }
        const page = o.page || (p.raise && (t.closest('#cwp_menu_item') ? 'persona' : 'char'));
        if (page && p.raise(page)) stop();
        activate(p.id);
    }, true);
    // SillyTavern closes open drawers when you press anywhere else; Docker's own buttons aren't "anywhere else"
    for (const n of ['mousedown', 'touchstart']) window.addEventListener(n, e => { if (e.target?.closest?.(OURS) || picking) e.stopPropagation(); }, { capture: true, passive: true });
    window.addEventListener('pointerdown', e => {
        const t = e.target;
        if (!t?.closest || picking) return;
        const d = t.closest('[data-dkr-drag], [data-dkr-dock]');
        if (d) { startDrag(e, d); return; }
        const g = t.closest('.dkr-grip');
        if (g && !t.closest('button')) { startResize(e, g); return; }
        // a docked panel's top bar no longer drags its window about
        const p = working() && !t.closest(CONTROLS) && dockedAt(t);
        if (p && (t.closest(p.dragBar || '.drag-grabber') || t.closest('.drag-grabber'))) e.stopPropagation();
    }, true);
    window.addEventListener('pointermove', e => {
        if (!picking) return;
        const w = windowAt(e.target), q = w?.el.getBoundingClientRect();
        picking.mark.hidden = !q;
        if (q) Object.assign(picking.mark.style, { left: `${q.left}px`, top: `${q.top}px`, width: `${q.width}px`, height: `${q.height}px` });
    }, true);
    window.addEventListener('wheel', e => {
        const list = e.target.closest?.('.dkr-bar:not(.is-strip) .dkr-tabs');
        if (list && list.scrollWidth > list.clientWidth) { e.preventDefault(); list.scrollLeft += e.deltaY || e.deltaX; }
    }, { capture: true, passive: false });
    window.addEventListener('keydown', e => {
        const t = e.target;
        if (e.key === 'Escape') { onEscape(e); return; }
        const tab = t.closest?.('.dkr-tab');
        if (!tab || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const all = [...tab.parentElement.children], i = all.indexOf(tab);
        const n = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (/Left|Up/.test(e.key) ? -1 : 1) + all.length) % all.length;
        if (tab.closest('.is-strip')) all[n].focus(); else activate(all[n].dataset.id);
    }, true);
    document.addEventListener('change', e => {
        const w = e.target.closest?.('.dkr-w'), col = w && [...raw().cols, ...raw().home.cols].find(c => c.id === w.dataset.col);
        if (!col) return;
        col.w = clamp(Math.round(Number(w.value)) || 400, W_MIN, W_MAX);
        w.value = col.w;
        save();
        sync();
    });
}
/** Escape closes panels wherever the cursor is. Docked ones stay, and everything else Escape does still works. */
function onEscape(e) {
    const t = e.target, stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (picking) { stop(); stopPick(); return; }
    if (plan && !document.querySelector('dialog[open]')) { stop(); if (iconFor) showIcons(null); else if (armed) { armed = null; drawPlan(); } else closePlan(); return; }
    if ((!working() && !parked.size) || document.querySelector('dialog[open]')) return;
    if (working() && colOf('dossier') && panel('dossier').outPage()) { if (!t.closest?.('.muse-panel')) { stop(); panel('dossier').escape(); } return; }
    for (const id of out.keys()) {
        const p = panel(id);
        if (p.element()?.contains(t)) { if (!p.escAnywhere) return; }
        else if (!p.escAnywhere || !p.live()) continue;
        stop();
        if (document.querySelector('.lk-menu')) document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); else p.close();
        return;
    }
    const mine = PANELS.filter(p => working() && inCol(p.id) && p.ready() && p.live());
    const at = mine.find(p => p.escCloses && p.element().contains(t));
    // the Personas page closes on Escape by itself
    const lib = t.closest?.('.cwp-lib.is-overlay');
    if (lib && inCol('dossier')) { stop(); t.blur?.(); return; }
    if (at) { if (at.sel.includes('.is-float') && !at.element().matches(at.sel)) return; if (at.busy?.(at.element())) return; stop(); t.blur?.(); return; }
    // SillyTavern asks which of its panels are visible: for the length of this key press, the docked ones say they aren't
    const drawers = mine.filter(p => p.native).map(p => p.element());
    for (const el of drawers) {
        for (const k of ['offsetWidth', 'offsetHeight']) Object.defineProperty(el, k, { value: 0, configurable: true });
        el.getClientRects = () => [];
    }
    // pages that listen everywhere step aside for an open pop-up: so there is one, unseen, for as long
    let shade = null;
    if (mine.some(p => p.escAnywhere) || [...parked].some(id => panel(id).escAnywhere)) { shade = document.createElement('dialog'); shade.setAttribute('open', ''); shade.style.display = 'none'; root.append(shade); }
    setTimeout(() => {
        for (const el of drawers) { delete el.offsetWidth; delete el.offsetHeight; delete el.getClientRects; }
        shade?.remove();
    }, 0);
}
/** Folded on screen: by you, or because the window ran out of room. */
const isFolded = col => !!els.get(col.id)?.bar.classList.contains('is-strip');
function act(d) {
    const a = d.dataset.dkr, cid = d.dataset.col || d.closest('[data-col]')?.dataset.col, col = [...raw().cols, ...raw().home.cols].find(c => c.id === cid), id = d.dataset.id;
    if (a === 'tab') activate(id);
    else if (a === 'fold' && col) {
        const folded = isFolded(col);
        Object.assign(col, { folded: !folded, used: folded ? Date.now() : col.used });
        save();
        sync();
    } else if (a === 'layout') openPlan(null, d);
    else if (a === 'done') closePlan();
    else if (a === 'arm') { armed = armed === id ? null : id; iconFor = null; drawPlan(); }
    else if (a === 'icon') showIcons(iconFor === id ? null : id);
    else if (a === 'iconback') showIcons(null);
    else if (a === 'iconpick') pickIcon(Number(d.dataset.n));
    else if (a === 'iconown') ownIcon();
    else if (a === 'put' && armed && col) { const p = armed; armed = null; edit(() => dock(p, col.id)); drawPlan(); }
    else if (a === 'undock') { if (armed === id) armed = null; edit(() => undock(id)); drawPlan(); }
    else if (a === 'addcol') { edit(() => { const c = addColumn(d.dataset.side); if (c && armed) { const p = armed; armed = null; dock(p, c.id); } }); drawPlan(); }
    else if (a === 'rmcol' && col) { edit(() => removeColumn(col)); drawPlan(); }
    else if (a === 'place') { planPlace = id; drawPlan(); }
    else if (a === 'pickwin') startPick();
    else if (a === 'pickstop') stopPick();
    else if (a === 'forget') { const c = cfg(); c.custom = c.custom.filter(x => x.id !== id); for (const l of [raw(), raw().home]) for (const x of l.cols) x.tabs = x.tabs.filter(y => y !== id); dropCustom(id); forgetIcon(id); if (armed === id) armed = null; if (iconFor === id) iconFor = null; save(); sync(); }
}
function startResize(e, g) {
    if (e.button) return;
    e.preventDefault();
    const col = cfg().cols.find(c => c.id === g.dataset.col), x = measure().list.find(y => y.col === col);
    if (!x) return;
    const from = e.clientX, dir = col.side === 'left' ? 1 : -1;
    let q = 0;
    const move = ev => {
        col.w = clamp(Math.round(x.w + (ev.clientX - from) * dir), W_MIN, W_MAX);
        cancelAnimationFrame(q);
        q = requestAnimationFrame(draw);
    };
    const up = () => {
        for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) window.removeEventListener(n, f);
        flag('dkr-resizing', false);
        save();
        sync();
    };
    flag('dkr-resizing', true);
    for (const [n, f] of [['pointermove', move], ['pointerup', up], ['pointercancel', up]]) window.addEventListener(n, f);
}

// ───────────────────────────── other ways in ─────────────────────────────

/** Buttons in other extensions (Yggdrasil's shortcuts, the tracker's Chronicle links) and slash commands open
 *  panels through code: bring their tab to the front too. */
function hookOpeners() {
    const toFront = id => { if (parked.delete(id)) sync(); if (cfg().on && colOf(id) && !opening.has(id)) activate(id); };
    for (const p of PANELS) {
        const [obj, name] = p.hook?.() || [], was = obj?.[name];
        if (typeof was !== 'function') continue;
        obj[name] = function (...a) {
            if (out.has(p.id) || (p.raise && p.outward)) return was.apply(this, a);
            if (working() && colOf(p.id) && !opening.has(p.id) && Date.now() - menuAt < 600 && popOut({ p, page: 'char', toggle: false }, () => {})) return was.apply(this, a);
            if (p.raise && (colOf(p.id) || parked.has(p.id))) p.raise('char');
            toFront(p.id);
            // asked for its window, a docked Chronicle stays docked
            if (p.id === 'chronicle' && working() && colOf(p.id) && a[0]?.mode && a[0].mode !== 'full') a[0] = { ...a[0], mode: null };
            return was.apply(this, a);
        };
    }
    const cmds = ctx().SlashCommandParser?.commands || {};
    for (const [name, id] of [['lw', 'livingworld'], ['chronicle', 'chronicle'], ['muse', 'muse']]) {
        const cmd = cmds[name];
        if (!cmd?.callback) continue;
        const was = cmd.callback;
        cmd.callback = function (args, value, ...rest) {
            if (id === 'muse' || /^(open|window)?$/i.test(String(value ?? '').trim())) toFront(id);
            return was.call(this, args, value, ...rest);
        };
    }
}

function addEntryPoints() {
    const menu = document.getElementById('extensionsMenu');
    if (menu) {
        const it = document.createElement('div');
        it.id = 'dkr_menu';
        it.className = 'list-group-item flex-container flexGap5 interactable';
        it.tabIndex = 0;
        it.innerHTML = '<div class="extensionsMenuExtensionButton dkr-wand">' + DOCK_ICON + '</div><span>Dock layout</span>';
        it.addEventListener('click', () => setTimeout(openPlan, 0));
        menu.append(it);
    }
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;
    const c = cfg();
    host.insertAdjacentHTML('beforeend', `<div id="dkr_settings"><div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header"><b>Docker</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
        <div class="inline-drawer-content">
            <label class="checkbox_label"><input type="checkbox" id="dkr_on" ${c.on ? 'checked' : ''}><span>Dock panels in columns</span></label>
            <label class="checkbox_label"><input type="checkbox" id="dkr_names" ${c.tabNames ? 'checked' : ''}><span>Names on the tabs (off: icons only)</span></label>
            <button type="button" class="menu_button menu_button_icon" data-dkr="layout">${DOCK_ICON}<span>Dock layout</span></button>
            <small>Open panels have a ${DOCK_ICON} button: click it for the layout, or drag it straight to a column. Tabs can be dragged too. Turning Docker off puts every panel back in its own window or column.</small>
        </div></div></div>`);
    document.getElementById('dkr_on').addEventListener('change', e => setOn(e.target.checked));
    document.getElementById('dkr_names').addEventListener('change', e => { cfg().tabNames = e.target.checked; save(); sync(); });
}

function start() {
    started = true;
    place = hasChat() ? 'chat' : 'home';
    for (const c of cfg().custom) addCustom(c);
    // before 1.3.4 these could be marked closed by reopening a chat quickly, and their tabs stayed away
    if (!raw().fixed134) { raw().fixed134 = true; for (const l of [raw(), raw().home]) for (const id of l.cols.flatMap(c => c.tabs)) if (panel(id)?.coming !== undefined) l.want[id] = true; save(); }
    bind();
    watchAll();
    hookOpeners();
    addEntryPoints();
    const { eventSource, eventTypes } = ctx();
    for (const k of ['CHAT_DELETED', 'GROUP_CHAT_DELETED', 'CHARACTER_DELETED', 'ONLINE_STATUS_CHANGED']) if (eventTypes[k]) eventSource.on(eventTypes[k], later);
    eventSource.on(eventTypes.CHAT_CHANGED, () => { sync(); later(); for (const ms of [60, 700, 1800]) setTimeout(bringAllBack, ms); });
    for (const k of ['CHARACTER_EDITED', 'CHARACTER_DELETED', 'CHARACTER_RENAMED', 'CHARACTER_PAGE_LOADED', 'PERSONA_CHANGED', 'PERSONA_UPDATED', 'PERSONA_RENAMED']) if (eventTypes[k]) eventSource.on(eventTypes[k], () => setTimeout(sync, 60));
    sync();         // the first look counts as crossing the narrow line: it brings the docked panels up
    window.Docker = { dock, undock, activate, layout: openPlan, settings: cfg };
    console.log(LOG, 'ready');
}

jQuery(() => {
    const { eventSource, eventTypes } = ctx();
    // after every other extension has started
    eventSource.on(eventTypes.APP_READY, () => setTimeout(() => { try { start(); } catch (e) { console.error(LOG, 'failed to start', e); } }, 0));
});
