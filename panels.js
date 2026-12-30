/**
 * Docker: the panels it knows how to dock.
 *
 * Nothing in the other extensions is changed. Each entry says where a panel's element is, how to open it, and
 * which of its own settings to switch while it's docked (kept in `saved`, and put back when it's undocked).
 *
 *   id, name
 *   look      where the panel's own icon is (its menu entry, its drawer's button): its tab wears the same one
 *   icon      the one to wear when that isn't there
 *   sel       CSS selector of the panel while it can sit in a column
 *   base      CSS selector of the panel in any form
 *   element() the panel's element in any form (window, full screen), or null
 *   ready()   the extension is installed and on
 *   live()    the panel is on screen (or would be, if its tab were in front)
 *   save()    a copy of the settings apply() changes; restore(copy) puts them back
 *   apply(side, width)  switch the panel to the form that docks
 *   open()    bring it up
 *   openers   things you click elsewhere to open it: they bring its tab to the front
 *   button(el) puts the dock button in the panel's own top bar
 *   needs     what it can't open without ('a chat'); canOpen() checks it. It comes back by itself later.
 *   close()   closes it, for things that toggle (a drawer's icon)
 *   handle    it has no top bar to put a dock button in: Docker hangs one on its edge while it's open
 *   native    part of SillyTavern itself: on a narrow window it's left entirely alone
 *   fit       its class names: its own phone layout is used when the column is narrow (see fitCss in index.js)
 *   hook      [object, method] other extensions open it with
 *   stays     it has no close button worth keeping in a column: closed, it comes straight back
 *   gone()    why it left the screen: 'closed' (you closed it), 'full' (closed from full screen: back to the
 *             column), 'waiting' (nothing to show in this chat; the tab comes back by itself) or 'moved'
 */
import { dossierParts, one } from './dossier.js';

const ctx = () => SillyTavern.getContext();
const ext = () => ctx().extensionSettings;
const saveCfg = () => ctx().saveSettingsDebounced();
/** Docker's own icon: drawn here, since icon packs swap Font Awesome's for ones that look like something else. */
export const DOCK_ICON = '<svg class="dkr-svg" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M14.5 4.5v15"/><path d="M14.5 5h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4z" fill="currentColor" stroke="none"/></svg>';
/** Presses another extension's button. Its own .click() does nothing while that button is already being clicked through code. */
const press = el => el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o?.[k] ?? null]));

/** Adds the dock button before `before` in `bar` (once; panels redraw their top bars often). */
function addButton(bar, before, cls, id, name) {
    if (!bar || bar.querySelector('[data-dkr-dock]')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `${cls} dkr-btn`;
    b.dataset.dkrDock = id;
    b.title = `Dock ${name}: choose where it goes`;
    b.setAttribute('aria-label', b.title);
    b.innerHTML = DOCK_ICON;
    if (before?.parentElement) before.before(b); else bar.append(b);
}

const tracker = {
    id: 'tracker', name: 'Scribe', needs: 'a tracked message', icon: 'fa-layer-group', look: '#tks-wand',   // 2026-12-24: Scribe's display (Tracker Styles moved into Scribe); id kept so saved places still apply
    sel: '#tks-banner.tks-bn-mode-dock', base: '#tks-banner',
    openers: '',
    cfg: () => ext().trackerStyles,
    element: () => document.getElementById('tks-banner'),
    ready: () => !!window.TrackerStyles?.refresh && !!ext().trackerStyles,
    live() { return this.element()?.dataset.mode === 'dock'; },
    save() { return pick(this.cfg(), ['banner', 'bannerMode', 'dockSide']); },
    restore(o) { Object.assign(this.cfg(), o); saveCfg(); window.TrackerStyles.refresh(); },
    apply(side) {
        const s = this.cfg();
        if (s.banner && s.bannerMode === 'dock' && s.dockSide === side) return;
        Object.assign(s, { banner: true, bannerMode: 'dock', dockSide: side });
        saveCfg();
        window.TrackerStyles.refresh();
    },
    open() { window.TrackerStyles.refresh(); },
    /** Folded to its own strip (time, place, faces). */
    folded: () => document.documentElement.classList.contains('tks-bn-dock-min'),
    toggleFold() { this.element()?.querySelector('[data-bn="min"]')?.click(); },
    button(el) {
        const bar = el.querySelector('.tks-bn-head .tks-col-bar') || el.querySelector('.tks-bn-head');
        addButton(bar, bar?.querySelector('[data-bn="min"]'), 'tks-bn-btn', this.id, this.name);
    },
    gone() { const s = this.cfg(); return s?.banner && s.bannerMode === 'dock' ? 'waiting' : 'moved'; },
};

const chronicle = {
    id: 'chronicle', name: 'Chronicle', needs: 'a chat', icon: 'fa-book-journal-whills', look: '#chronicle_menu',
    sel: '.chr-ws.is-float', base: '.chr-ws',
    dragBar: '.chr-top',
    openers: '#chronicle_menu, #chr_open, #chr_open_win, #chr_open_dock, .chr-dock',
    cfg: () => ext().chronicle?.ui,
    element: () => one('.chr-ws'),
    hasChat: () => !!ctx().getCurrentChatId?.() && !ctx().groupId,
    ready: () => !!window.Chronicle?.open && !!ext().chronicle,
    live() { const e = this.element(); return !!e && !e.hidden; },
    save() { return pick(this.cfg(), ['mode', 'dockSide', 'dockW', 'dockOpen', 'minimized', 'prevMode', 'x', 'y', 'w', 'h']); },
    restore(o) {
        const c = this.cfg();
        if (!c) return;
        const up = this.live();
        Object.assign(c, o);
        saveCfg();
        // it stays open where it used to be (a column of its own, or a window), not suddenly full screen
        if (up) window.Chronicle.open({ mode: o.mode === 'dock' ? 'dock' : 'float' });
    },
    apply(side, width) {
        const c = ext().chronicle.ui ??= {};
        const full = c.mode === 'full' && this.live() && c.prevMode;   // being read full screen: it goes back by itself
        Object.assign(c, { dockSide: side, dockW: Math.max(320, Math.min(600, width)), dockOpen: true, minimized: false });
        if (full) c.prevMode = 'dock'; else Object.assign(c, { mode: 'dock', prevMode: null });
        saveCfg();
    },
    canOpen() { return this.hasChat(); },
    hook: () => [window.Chronicle, 'open'],
    open() { if (this.hasChat()) window.Chronicle.open(); },
    button(el) { const bar = el.querySelector('.chr-top'); addButton(bar, bar?.querySelector('.chr-more'), 'chr-icon-btn', this.id, this.name); },
    gone() { const c = this.cfg(); return !this.hasChat() || c?.dockOpen ? 'waiting' : 'closed'; },
};

/** Living World, Wardrobe and Name Dealer share one kind of window: "full" or "float", hidden when closed. */
const floating = ({ id, name, icon, look, cls, openers, ui, api, hook }) => ({
    id, name, icon, look, openers, hook,
    sel: `.${cls}-ws.is-float`, base: `.${cls}-ws`, dragBar: `.${cls}-top`, grip: `.${cls}-grip`,
    escCloses: cls !== 'lw',
    cfg: ui,
    element: () => one(`.${cls}-ws`),
    ready() { return !!api() && !!ui(); },
    live() { const e = this.element(); return !!e && !e.hidden; },
    save() { return pick(ui(), ['mode', 'x', 'y', 'w', 'h']); },
    restore(o) {
        const c = ui();
        if (!c) return;
        Object.assign(c, o);
        saveCfg();
        if (!this.live()) return;
        c.mode = 'float';       // it stays open as a window, not suddenly full screen
        return api().open();
    },
    apply() { const c = ui(); if (c.mode !== 'float') { c.mode = 'float'; saveCfg(); } },
    open() { return api().open(); },
    button(el) { const bar = el.querySelector(`.${cls}-top`); addButton(bar, bar?.querySelector('[data-act="mode-full"], [data-act="mode-float"]'), `${cls}-icon-btn ${cls}-small`, id, name); },
    gone() { return ui()?.mode === 'full' ? 'full' : 'closed'; },
});
const livingWorld = floating({
    id: 'livingworld', name: 'Living World', icon: 'fa-earth-europe', look: '#lw_menu', cls: 'lw',
    openers: '#lw_menu, #lw_open, #lw_ticker, [data-act="lw-open"]',
    ui: () => window.LivingWorld?.settings?.()?.ui, api: () => window.LivingWorld, hook: () => [window.LivingWorld, 'open'],
});
const wardrobe = floating({
    id: 'wardrobe', name: 'Wardrobe', icon: 'fa-shirt', look: '#wardrobe_open', cls: 'wd', openers: '#wardrobe_open',
    ui: () => ext().wardrobe?.ui, api: () => window.Wardrobe, hook: () => [window.Wardrobe, 'open'],
});
// 2026-12-25: Scribe's tracker editor became a window of the same kind (Scribe 0.9.0)
const scribeEditor = floating({
    id: 'scribeeditor', name: 'Scribe editor', icon: 'fa-feather-pointed', look: () => document.querySelector('.scr-ws .scr-kicker i'), cls: 'scr', openers: '',
    ui: () => ext().scribe?.ui, api: () => (window.Scribe?.open ? window.Scribe : null), hook: () => [window.Scribe, 'edit'],
});
const nameDealer = floating({
    id: 'namedealer', name: 'Name Dealer', icon: 'fa-dice', look: '#name_dealer_open', cls: 'nd', openers: '#name_dealer_open',
    ui: () => ext().nameDealer?.ui, api: () => window.NameDealer, hook: () => [window.NameDealer, 'open'],
});

const muse = {
    id: 'muse', name: 'Muse', icon: 'fa-feather-pointed', look: '#muse_menu_item',
    sel: '.muse-panel', base: '.muse-panel',
    openers: '#muse_menu_item, #muse_wi_btn, #muse_char_btn',
    toggles: '#muse_menu_item',     // clicking it while Muse is open closes Muse
    hook: () => [window.Muse, 'open'],
    escCloses: true, busy: el => !el.querySelector('.muse-stop')?.hidden,
    element: () => one('.muse-panel'),
    ready: () => !!window.Muse?.open,
    live() { return !!this.element(); },
    save: () => ({}),
    /** Undocked, Muse lies over the edge of the window: it closes, unless it's in the middle of writing. */
    restore() { const el = this.element(); if (el && !this.busy(el)) window.Muse.close(); },
    apply() {},
    async open() {
        if (this.live()) return;
        // Muse puts the cursor in its box when it opens; coming back after a reload it shouldn't take it from the chat
        const was = document.activeElement;
        await window.Muse.open();
        setTimeout(() => {
            if (!this.element()?.contains(document.activeElement)) return;
            if (was?.isConnected && was !== document.body) was.focus?.(); else document.activeElement.blur();
        }, 70);
    },
    button(el) { const bar = el.querySelector('.muse-head'); addButton(bar, bar?.querySelector('[data-a="close"]'), 'muse-ib', this.id, this.name); },
    gone: () => 'closed',
};


/** Extensions that fill the whole screen: in a column they use their own phone layout. */
const page = o => ({ openers: '', live() { return !!this.element(); }, element() { return one(this.sel); }, save: () => ({}), restore() { this.close?.(); }, apply() {}, escAnywhere: true, gone: () => 'waiting', ...o, base: o.sel });
const lorekeeper = page({
    id: 'lorekeeper', name: 'Lorekeeper', icon: 'fa-book-atlas', look: '#lorekeeper_menu_ws', sel: '.lk-ws', fit: /\.lk-/, stays: true,
    openers: '#lorekeeper_menu_ws, #lorekeeper_wi_ws',
    hook: () => [window.Lorekeeper, 'openWorkspace'],
    ready: () => !!window.Lorekeeper?.openWorkspace,
    /** Its setting: SillyTavern's World Info button opens Lorekeeper. */
    takesButton: () => !!ext().Lorekeeper?.worldInfoButton,
    open() { return window.Lorekeeper.openWorkspace(); },
    close() { this.element()?.querySelector('[data-act="close"]')?.click(); },
    button(el) { addButton(el.querySelector('.lk-side-head'), null, 'lk-icon-btn', this.id, this.name); },
    /** One column shows the list or the entry. Lorekeeper switches by the window's width, so Docker does it here. */
    clicked(e) {
        if (!e.target.closest('.lk-entry, .lk-hit, [data-uid], [data-act]')) return;
        const S = window.Lorekeeper._workspace, was = S?.sel, book = S?.book;
        if (!S || e.target.closest('[data-act="back"]')) return;
        for (const ms of [30, 250, 700]) setTimeout(() => {
            if (!S.root || S.sel == null || (S.sel === was && S.book === book && !e.target.closest?.('.lk-entry, .lk-hit'))) return;
            S.narrowView = 'main';
            S.root.dataset.view = 'main';
        }, ms);
    },
});
const dossier = page({
    ...dossierParts,
    id: 'dossier', name: 'Dossier', icon: 'fa-pen-ruler', look: '#cw_menu_item', fit: /\.(cw|lrt-lib)/, stays: true,
    openers: '#cw_menu_item, #cw_open_button, #cwp_menu_item',
    hook: () => [window.CharacterWorkspace, 'open'],
    ready: () => !!window.CharacterWorkspace?.openPersonas,
    /** Its settings: SillyTavern's character and persona buttons open Dossier. */
    takesButton: holder => {
        const s = ext().CharacterWorkspace || {}, c = ctx();
        if (holder === 'persona-management-button') return s.personaButton !== false ? 'persona' : null;
        return holder === 'rightNavHolder' && s.topButton && !c.groupId && c.characters[c.characterId] ? 'char' : null;
    },
    open() { this.home(true); this.settle(); },
    restore() { this.close(); this.home(false); },
    button(el) {
        if (el.matches('.dkr-home')) return addButton(el.querySelector('header'), null, 'dkr-hbtn', this.id, this.name);
        if (el.matches('.lrt-lib')) return addButton(el.querySelector('.lrt-lib-bar'), null, 'lrt-lib-btn', this.id, this.name);
        const bar = el.querySelector('.cw-top');
        addButton(bar, bar?.querySelector('.cw-save'), 'cw-icon-btn cw-small', this.id, this.name);
    },
    /** The Personas page's phone rules, for the docked page only: the page shown when no chat is open shares its classes. */
    only: ':not([data-dkr-out], [data-dkr-out] *, .cwsl, .cwsl *)',
    scope: sel => (/lrt-lib/.test(sel) && !/\.cwp-lib/.test(sel) ? (/^\.lrt-lib(?![\w-])/.test(sel) ? sel.replace(/^\.lrt-lib/, '.cwp-lib.is-overlay') : `.cwp-lib.is-overlay ${sel}`) : sel),
});
const wand = o => page({ ready: () => !!one(o.openers), open() { if (!this.live()) document.querySelector(o.openers)?.click(); }, ...o });
const sections = wand({
    id: 'sections', name: 'Sections library', icon: 'fa-box-archive', look: '#cwsl_menu_item', sel: '.cwsl', fit: /\.cw/, only: ':is(.cwsl, .cwsl *)', stays: true, openers: '#cwsl_menu_item',
    close() { this.element()?.querySelector('[data-sl="close"]')?.click(); },
    button(el) { const bar = el.querySelector('.cw-top'); addButton(bar, bar?.querySelector('.cw-muse-btn'), 'cw-icon-btn cw-small', this.id, this.name); },
});

/** SillyTavern's drawers. Docked, a drawer is "pinned" (what SillyTavern's own lock does), so clicking elsewhere doesn't close it. */
const drawer = (id, name, icon, sel, pin) => ({
    id, name, icon, native: true, handle: true, openers: '',
    look: () => one(sel)?.parentElement?.querySelector('.drawer-icon'),
    sel: `${sel}.openDrawer`, base: sel,
    element: () => one(sel),
    ready() { return !!this.element(); },
    live() { return !!this.element()?.classList.contains('openDrawer'); },
    set(open, pinned) {
        const el = this.element(), i = el.parentElement?.querySelector('.drawer-icon');
        // no fade on the way out: undocked, it would flash at full size
        if (!open) { el.style.setProperty('transition', 'none', 'important'); setTimeout(() => el.style.removeProperty('transition'), 60); }
        el.classList.toggle('openDrawer', open);
        el.classList.toggle('closedDrawer', !open);
        el.classList.toggle('pinnedOpen', pinned);
        i?.classList.toggle('openIcon', open);
        i?.classList.toggle('closedIcon', !open);
        i?.classList.toggle('drawerPinnedOpen', pinned);
    },
    save: () => ({}),
    apply() {},
    open() {
        const was = this.live();
        this.set(true, true);
        if (!was && id === 'characters') document.getElementById('rm_print_characters_block')?.dispatchEvent(new Event('scroll'));
    },
    close() { this.set(false, !!pin && !!document.querySelector(pin)?.checked); },
    restore() { this.close(); },
    gone: () => 'closed',
});

/** SillyTavern's small floating panels, opened from the ☰ menu beside the message box. */
const chatPanel = (id, name, icon, sel, opener, closer) => ({
    id, name, icon, look: opener, native: true, handle: true, sel, base: sel, openers: opener, toggles: opener, watchStyle: true, needs: 'a chat',
    element: () => one(sel),
    ready() { return !!this.element() && !!one(opener); },
    live() { const e = this.element(); return !!e && e.style.display !== 'none' && getComputedStyle(e).display !== 'none'; },
    canOpen: () => (ctx().characterId !== undefined || !!ctx().groupId) && !document.querySelector(opener)?.classList.contains('not-in-chat'),
    save: () => ({}), restore() { this.close(); }, apply() {},
    /** These fade out: for that long they look open but are on their way out, and their buttons only toggle. So opening
     *  one waits for the fade first. `wish` is what Docker asked for last. */
    wish: null, leaving: 0, coming: null,
    open() {
        this.wish = true;
        if (this.coming) return this.coming;
        const go = async () => {
            // closed, it can still count as shown for the length of a fade; its button goes by that, and would close it again
            const fading = () => { const e = this.element(); return this.live() ? Date.now() < this.leaving : !!e && getComputedStyle(e).display !== 'none'; };
            for (let n = 0; n < 60 && this.wish && fading(); n++) await new Promise(r => setTimeout(r, 25));
            if (this.wish && !this.live() && this.canOpen()) press(one(opener));
        };
        const run = this.coming = go();
        return run.finally(() => { if (this.coming === run) this.coming = null; });
    },
    close() {
        this.wish = false;
        if (!this.live() || Date.now() < this.leaving) return;
        this.leaving = Date.now() + 1500;
        press(document.querySelector(closer));
    },
    gone: () => 'closed',
});

/** Any other window, pointed at in the planner. It docks whenever you open it. */
const custom = c => ({
    id: c.id, name: c.name, icon: 'fa-window-maximize', custom: true, sel: c.sel, base: c.sel, openers: '', watchStyle: true, needs: 'you to open it',
    element: () => { try { return document.querySelector(c.sel); } catch { return null; } },
    ready: () => true,
    live() { return !!this.element()?.getClientRects().length; },
    canOpen: () => false,
    save: () => ({}), restore() {}, apply() {}, open() {},
    gone: () => 'closed',
});

// 2026-12-29: Archivist's two windows. 'chatlist' was Top Info Bar's chat list; the id is kept so its saved place still applies
const archivist = (id, name, icon, sel, which) => ({
    id, name, icon, sel, base: sel, openers: '', escCloses: true, dragBar: '.arv-win-head',
    hook: () => [window.Archivist?.[which], 'open'],
    element: () => one(sel),
    ready: () => !!window.Archivist?.[which],
    live() { const e = this.element(); return !!e && !e.hidden; },
    save: () => ({}), restore() {}, apply() {},
    open() { return window.Archivist[which].open(); },
    close() { window.Archivist[which].close(); },
    button(el) { const bar = el.querySelector('.arv-win-head'); addButton(bar, bar?.querySelector('[data-do="close"]'), 'arv-ic', id, name); },
    gone: () => 'closed',
});
const chatList = archivist('chatlist', 'Chats', 'fa-comments', '#arv-chats', 'chats');
const oldChats = archivist('oldchats', 'Old chat reader', 'fa-book-open', '#arv-reader', 'reader');
const EXTENSIONS = [tracker, scribeEditor, chronicle, livingWorld, muse, lorekeeper, dossier, sections, wardrobe, nameDealer, chatList, oldChats];
const CORE = [
    drawer('characters', 'Characters', 'fa-address-card', '#right-nav-panel', '#rm_button_panel_pin'),
    drawer('worldinfo', 'Lorebooks', 'fa-book', '#WorldInfo', '#WI_panel_pin'),
    drawer('personas', 'Personas', 'fa-face-smile', '#PersonaManagement'),
    drawer('extensions', 'Extensions', 'fa-cubes', '#rm_extensions_block'),
    drawer('aiconfig', 'AI response settings', 'fa-sliders', '#left-nav-panel', '#lm_button_panel_pin'),
    drawer('formatting', 'AI formatting', 'fa-font', '#AdvancedFormatting'),
    drawer('api', 'API connections', 'fa-plug', '#rm_api_block'),
    drawer('usersettings', 'User settings', 'fa-user-gear', '#user-settings-block'),
    drawer('backgrounds', 'Backgrounds', 'fa-panorama', '#Backgrounds'),
    chatPanel('authorsnote', "Author's Note", 'fa-note-sticky', '#floatingPrompt', '#option_toggle_AN', '#ANClose'),
    chatPanel('cfgscale', 'CFG scale', 'fa-scale-balanced', '#cfgConfig', '#option_toggle_CFG', '#CFGClose'),
    chatPanel('logprobs', 'Token probabilities', 'fa-pie-chart', '#logprobsViewer', '#option_toggle_logprobs', '#logprobsViewerClose'),
];
for (const p of EXTENSIONS) p.group = 'Extensions';
for (const p of CORE) p.group = 'SillyTavern';

export const PANELS = [...EXTENSIONS, ...CORE];
export const panel = id => PANELS.find(p => p.id === id);
export function addCustom(c) { const p = custom(c); p.group = 'Added by you'; PANELS.push(p); return p; }
export function dropCustom(id) { const i = PANELS.findIndex(p => p.id === id && p.custom); if (i >= 0) PANELS.splice(i, 1); }
