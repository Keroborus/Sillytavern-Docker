/**
 * Docker: the icons on tabs.
 *
 * A tab wears the icon its panel has everywhere else: it's read off the extension's own menu entry, or the drawer's
 * button in the menu bar, each time the tabs are drawn. `icon` in panels.js is only for when there's nothing to read.
 * One you choose goes before both. It's kept with the settings as a drawing, so it needs nothing loaded to show.
 *
 * The sets to choose from are the ones Yggdrasil comes with (icons/full), read when the picker asks for them.
 */
import { one } from './dossier.js';

const ctx = () => SillyTavern.getContext();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kept = () => ctx().extensionSettings.docker.icons ??= {};
const fa = c => `<i class="${c}" aria-hidden="true"></i>`;

// ───────────────────────────── what a panel wears ─────────────────────────────

/** Font Awesome's classes for style, size and movement: not which icon it is. */
const NOT_ICON = /^fa-(solid|regular|light|thin|brands|sharp|duotone|classic|fw|2?x[sl]|sm|lg|\d+x|ul|li|border|inverse|spin.*|pulse|beat.*|bounce|fade|shake|flip.*|rotate.*|stack.*|pull-.*|layers.*)$/;
const named = el => [...el?.classList || []].find(c => c.startsWith('fa-') && !NOT_ICON.test(c));
/** The icon the panel has in its own menu, as classes. */
function own(p) {
    let el = typeof p.look === 'function' ? p.look() : p.look ? one(p.look) : null;
    if (el && !named(el)) el = [...el.querySelectorAll('[class*="fa-"]')].find(named);
    const n = named(el);
    return n ? `${el.classList.contains('fa-brands') ? 'fa-brands' : 'fa-solid'} ${n}` : `fa-solid ${p.icon}`;
}
/** Only ever a plain drawing. */
const drawing = s => typeof s === 'string' && /^<svg[\s>]/.test(s) && !/<\s*(script|foreignObject|image|use|a|style|animate|set)\b|\son\w+\s*=|javascript:/i.test(s);
const picture = w => (w?.set === 'fa' && w.g ? `<i class="dkr-ic dkr-fa" aria-hidden="true">${esc(w.g)}</i>` : drawing(w?.svg) ? `<i class="dkr-ic" aria-hidden="true">${w.svg}</i>` : '');
export const face = p => picture(kept()[p.id]) || fa(own(p));
/** What to compare to know whether a tab has to be drawn again. */
export const faceKey = p => { const w = kept()[p.id]; return w ? `${w.set}/${w.name}` : own(p); };
export const chosen = id => kept()[id];
export const forgetIcon = id => { delete kept()[id]; };

// ───────────────────────────── the sets ─────────────────────────────

const SETS = [['fa', 'Font Awesome'], ['lucide', 'Lucide'], ['tabler', 'Tabler'], ['phosphor', 'Phosphor'], ['phosphor-bold', 'Phosphor Bold'], ['phosphor-duotone', 'Phosphor Duotone'], ['phosphor-fill', 'Phosphor Fill']];
/** The set Yggdrasil draws the rest of SillyTavern with. */
const inUse = () => { const s = ctx().extensionSettings.yggdrasil?.ui?.icons?.set; return SETS.some(([k]) => k === s) ? s : 'fa'; };
function home() {
    for (const e of document.querySelectorAll('script[src], link[href]')) {
        const m = (e.src || e.href).match(/^.*\/third-party\/[^/]*yggdrasil[^/]*\//i);
        if (m) return m[0];
    }
    return '/scripts/extensions/third-party/SillyTavern-Yggdrasil/';
}
const files = new Map();
function file(name) {
    if (!files.has(name)) files.set(name, fetch(`${home()}icons/full/${name}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null).then(j => { if (!j) files.delete(name); return j; }));
    return files.get(name);
}
/** Font Awesome's own characters, from its style sheet: used as they are, or the set in use would draw over them. */
function glyphs() {
    const out = new Map();
    for (const sheet of document.styleSheets) {
        if (!/\/fontawesome[^/]*\.css/i.test(sheet.href || '')) continue;
        try {
            for (const r of sheet.cssRules) {
                const g = r.style?.content?.match(/^["'](.+)["']$/)?.[1];
                if (g && r.selectorText) for (const m of r.selectorText.matchAll(/\.fa-([a-z0-9-]+)::?before/g)) out.set(m[1], g);
            }
        } catch { /* a sheet that can't be read */ }
    }
    return out;
}
/** Every icon in a set: [name, words it's found by, what's kept when it's chosen]. */
async function load(set) {
    const words = await file(`${set.startsWith('phosphor') ? 'phosphor' : set}.tags`) || {};
    if (set === 'fa') {
        const all = [...glyphs()], listed = all.filter(([n]) => n in words);
        return (listed.length > 300 ? listed : all).map(([name, g]) => ({ name, words: words[name] || '', w: { set, name, g } })).sort((a, b) => a.name.localeCompare(b.name));
    }
    const lib = await file(set);
    return lib && Object.entries(lib).filter(([, svg]) => drawing(svg)).map(([name, svg]) => ({ name, words: words[name] || '', w: { set, name, svg } })).sort((a, b) => a.name.localeCompare(b.name));
}
/** The best matches first: called that, then starting with it, then having it in the name, then only about it. */
function find(list, text) {
    const q = text.toLowerCase().split(/[\s-]+/).filter(Boolean), whole = q.join('-');
    if (!q.length) return list;
    const out = [];
    for (const x of list) {
        const parts = x.name.split('-'), tags = x.words.toLowerCase();
        let s = x.name === whole ? 0 : x.name.startsWith(whole) ? 1 : 2;
        for (const w of q) {
            const n = parts.includes(w) ? 0 : parts.some(p => p.startsWith(w)) ? 1 : tags.split(' ').includes(w) ? 3 : x.name.includes(w) || tags.includes(w) ? 5 : -1;
            if (n < 0) { s = -1; break; }
            s += n;
        }
        if (s >= 0) out.push([s, x]);
    }
    return out.sort((a, b) => a[0] - b[0]).map(o => o[1]);
}

// ───────────────────────────── the picker ─────────────────────────────

const STEP = 240;
let view = null;
/** The picker, for the planner to put where its columns are. The same element each time, so your place in it is kept. */
export function picker(p, onPick) {
    if (!view) {
        const el = document.createElement('div');
        el.className = 'dkr-icons';
        el.innerHTML = `<div class="dkr-iconhead"><button type="button" class="dkr-iback" data-dkr="iconback">${fa('fa-solid fa-arrow-left')}<span>Columns</span></button>
            <div class="dkr-inow"><i class="dkr-inowic"></i><b></b></div><button type="button" class="dkr-iown" data-dkr="iconown">Use its own icon</button></div>
            <div class="dkr-iconbar"><input type="search" class="dkr-isearch" placeholder="Search icons" aria-label="Search icons" autocomplete="off" spellcheck="false">
            <select class="dkr-iset" aria-label="Icon set"></select></div>
            <div class="dkr-igrid" role="group" aria-label="Icons"></div><p class="dkr-inote" role="status"></p>`;
        const now = inUse();
        el.querySelector('select').innerHTML = [...SETS].sort((a, b) => (b[0] === now) - (a[0] === now)).map(([k, n]) => `<option value="${k}">${n}${k === now && now !== 'fa' ? ' (your set)' : ''}</option>`).join('');
        view = { el, all: null, list: [], shown: 0, turn: 0, top: 0 };
        const grid = el.querySelector('.dkr-igrid');
        let wait = 0;
        el.querySelector('input').addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(show, 80); });
        el.querySelector('select').addEventListener('change', fetchSet);
        grid.addEventListener('scroll', () => { view.top = grid.scrollTop; if (grid.scrollTop + grid.clientHeight > grid.scrollHeight - 400) more(); }, { passive: true });
        fetchSet();
    }
    view.p = p;
    view.onPick = onPick;
    mark();
    return view.el;
}
/** Taken out and put back by the planner, the grid would be at its top again. */
export const settlePicker = () => { if (view) view.el.querySelector('.dkr-igrid').scrollTop = view.top; };
export function dropPicker() { view = null; }

const note = t => { view.el.querySelector('.dkr-inote').textContent = t; };
async function fetchSet() {
    const v = view, turn = ++v.turn, set = v.el.querySelector('select').value;
    v.all = null;
    v.el.querySelector('.dkr-igrid').innerHTML = '';
    note('Loading…');
    const all = await load(set);
    if (view !== v || v.turn !== turn) return;
    v.all = all;
    if (!all) { note('This set comes with Yggdrasil, and it could not be read. Font Awesome is always here.'); return; }
    show();
}
function show() {
    if (!view?.all) return;
    const grid = view.el.querySelector('.dkr-igrid'), q = view.el.querySelector('input').value.trim();
    view.list = find(view.all, q);
    view.shown = 0;
    grid.innerHTML = '';
    grid.scrollTop = view.top = 0;
    more();
    note(view.list.length ? `${view.list.length.toLocaleString()} icons` : `Nothing called “${q}” in this set. Try another word, or another set.`);
}
function more() {
    if (!view || view.shown >= view.list.length) return;
    const w = chosen(view.p.id), from = view.shown;
    view.el.querySelector('.dkr-igrid').insertAdjacentHTML('beforeend', view.list.slice(from, from + STEP).map((x, i) => `<button type="button" class="dkr-ione" data-dkr="iconpick" data-n="${from + i}" title="${esc(x.name)}" aria-label="${esc(x.name)}" aria-pressed="${w?.set === x.w.set && w.name === x.name}">${picture(x.w)}</button>`).join(''));
    view.shown += STEP;
}
/** What's chosen now, up top and in the grid. */
function mark() {
    const { el, p } = view, w = chosen(p.id);
    el.querySelector('.dkr-inowic').innerHTML = face(p);
    el.querySelector('.dkr-inow b').textContent = p.name;
    el.querySelector('.dkr-iown').disabled = !w;
    for (const b of el.querySelectorAll('.dkr-ione')) { const x = view.list[b.dataset.n]; b.setAttribute('aria-pressed', !!w && w.set === x?.w.set && w.name === x.name); }
}
export function pickIcon(n) {
    const x = view?.list[n];
    if (!x) return;
    kept()[view.p.id] = { ...x.w };
    view.onPick();
}
export function ownIcon() {
    if (!view) return;
    forgetIcon(view.p.id);
    view.onPick();
}
