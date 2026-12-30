/**
 * Docker: Dossier in one tab.
 *
 * Dossier is several full-screen pages: the character editor, the persona editor and the Personas page. In a column
 * they share a tab, and since closing the last one would leave nothing there, Docker puts a home page underneath:
 * the character and persona in use, the ways into Dossier's pages, and every character. Backing out ends up here.
 */
const ctx = () => SillyTavern.getContext();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = n => `<i class="fa-solid ${n}" aria-hidden="true"></i>`;
const api = () => window.CharacterWorkspace;
const MOST = 80;

const HOME = '.dkr-home';
const CHAR = '.cw:not(.cwp)', PERSONA = '.cw.cwp:not(.cwsl)', LIST = '.cwp-lib.is-overlay';
const PAGES = [CHAR, PERSONA, LIST];
/** A page opened from a menu button: full width, as if it weren't docked. The column keeps the rest. */
const OUT = 'data-dkr-out';

let home = null, homeSig = '', query = '';
let front = null;                       // the page in front; a newly opened one takes over
const seen = new WeakSet();

/** The first element for a selector. Looked up many times over, and a long chat is slow to search: the browser keeps
 *  lists by class name and by id, so those are used where the selector is just that. */
export const one = sel => (/^\.[\w-]+$/.test(sel) ? document.getElementsByClassName(sel.slice(1))[0] || null : /^#[\w-]+$/.test(sel) ? document.getElementById(sel.slice(1)) : document.querySelector(sel));
const all = [document.getElementsByClassName('cw'), document.getElementsByClassName('cwp-lib')], ANY = PAGES.join(', ');
const every = () => all.flatMap(l => [...l]).filter(p => p.matches(ANY)).sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
const pages = () => every().filter(p => !p.hasAttribute(OUT));

function look() {
    const c = ctx(), me = c.groupId ? null : c.characters?.[c.characterId];
    const av = document.querySelector('#user_avatar_block .avatar-container.selected')?.dataset.avatarId || '';
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const all = (c.characters || []).filter(x => x?.avatar && words.every(w => x.name.toLowerCase().includes(w)));
    all.sort((a, b) => a.name.localeCompare(b.name));
    return { me, av, persona: c.name1 || '', all };
}
const thumb = (kind, av) => (av ? `<img src="${esc(ctx().getThumbnailUrl(kind, av))}" alt="" loading="lazy" decoding="async">` : `<span class="dkr-nopic">${icon('fa-user')}</span>`);

function drawHome() {
    if (!home) return;
    const s = look();
    const sig = JSON.stringify([s.me?.avatar, s.me?.name, s.av, s.persona, query, s.all.length, s.all.slice(0, MOST).map(x => x.avatar + x.name)]);
    if (sig === homeSig) return;
    homeSig = sig;
    home.querySelector('.dkr-hnow').innerHTML = `
        ${s.me ? `<button type="button" class="dkr-hcard" data-dh="char">${thumb('avatar', s.me.avatar)}<span><b>${esc(s.me.name)}</b><small>Edit the character</small></span></button>` : ''}
        ${s.persona ? `<button type="button" class="dkr-hcard" data-dh="persona">${thumb('persona', s.av)}<span><b>${esc(s.persona)}</b><small>Edit your persona</small></span></button>` : ''}`;
    home.querySelector('.dkr-hlist').innerHTML = s.all.slice(0, MOST).map(x => `<button type="button" class="dkr-hrow" data-dh="pick" data-av="${esc(x.avatar)}">${thumb('avatar', x.avatar)}<span>${esc(x.name)}</span></button>`).join('')
        + (s.all.length > MOST ? `<p>${s.all.length - MOST} more. Search to find them.</p>` : '') || `<p>${query ? 'No character has that name.' : 'No characters yet.'}</p>`;
}
function build() {
    home = document.createElement('section');
    home.className = 'dkr-home';
    home.setAttribute('aria-label', 'Dossier');
    homeSig = '';
    home.innerHTML = `<header><h2>Dossier</h2></header>
        <div class="dkr-hscroll"><div class="dkr-hnow"></div>
        <nav><button type="button" data-dh="personas">${icon('fa-users')}<span>All personas</span></button><button type="button" data-dh="sections">${icon('fa-box-archive')}<span>Sections library</span></button>
        <button type="button" data-dh="newchar">${icon('fa-user-plus')}<span>New character</span></button><button type="button" data-dh="newpersona">${icon('fa-user-plus')}<span>New persona</span></button></nav>
        <h3>Characters</h3><p>Choosing one opens its chat, then its card.</p>
        <input type="search" class="text_pole" placeholder="Search characters" aria-label="Search characters" autocomplete="off" value="${esc(query)}">
        <div class="dkr-hlist"></div></div>`;
    home.querySelector('input').addEventListener('input', e => { query = e.target.value; drawHome(); });
    home.addEventListener('click', e => {
        const b = e.target.closest('[data-dh]');
        if (b) go(b.dataset.dh, b.dataset.av).catch(err => console.error('[Docker] Dossier', err));
    });
    document.body.append(home);
    drawHome();
}
async function go(what, av) {
    const a = api(), c = ctx();
    if (what === 'char') return a.open();
    if (what === 'persona') return a.editPersona();
    if (what === 'personas') return a.openPersonas();
    if (what === 'sections') return a.sections.open();
    if (what === 'newchar') return a.create();
    if (what === 'newpersona') return a.createPersona();
    const i = c.characters.findIndex(x => x.avatar === av);
    if (i < 0) return;
    if (c.groupId || Number(c.characterId) !== i) {
        await c.selectCharacterById(i);
        // refused while a reply is being written, for one: then it isn't this character's card that would open
        if (Number(ctx().characterId) !== i) return;
    }
    return a.open();
}

export const dossierParts = {
    sel: `:is(${[HOME, ...PAGES].join(', ')}):not([${OUT}])`, base: `:is(${PAGES.join(', ')})`,
    /** Marks the page in front. True when a page has just been opened. */
    settle(docked) {
        const all = every().filter(p => !seen.has(p));
        for (const p of all) { seen.add(p); if (docked && this.outward) p.setAttribute(OUT, ''); }
        this.opened = all.length > 0;
        const now = pages(), fresh = all.filter(p => !p.hasAttribute(OUT));
        if (fresh.length) front = fresh.at(-1);
        else if (!front?.isConnected || front === home || front.hasAttribute(OUT)) front = now.at(-1) || home;
        for (const p of home ? [home, ...now] : now) if (p.hasAttribute('data-dkr-front') !== (p === front)) p.toggleAttribute('data-dkr-front', p === front);
        drawHome();
        return fresh.length > 0;
    },
    element() { return front?.isConnected && !front.hasAttribute(OUT) ? front : pages().at(-1) || home; },
    all: () => (home ? [home, ...pages()] : pages()),
    page: () => pages().at(-1) || null,
    /** The next page opens full width: it was asked for from a menu button, or from a page that is. */
    outward: false,
    opened: false,
    outPage: () => every().filter(p => p.hasAttribute(OUT)).at(-1) || null,
    /** A menu button asked for a page that's open in the column: out it comes. */
    pop(kind) {
        const p = kind === 'char' ? document.querySelector(CHAR) : document.querySelector(PERSONA) || document.querySelector(LIST);
        p?.setAttribute(OUT, '');
        p?.removeAttribute('data-dkr-front');
        return !!p;
    },
    unpop() { for (const p of every()) p.removeAttribute(OUT); },
    popAll() { for (const p of every()) p.setAttribute(OUT, ''); },
    /** Escape on a full-width page: a menu first, then a card's details, then the page. */
    escape() {
        const p = this.outPage();
        if (document.querySelector('.cw-menu')) document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        else (p.querySelector('.lrt-lib-card.is-open') && p.querySelector('[data-pact="close"]') || p.querySelector('[data-act="back"], [data-pact="shut"]'))?.click();
    },
    /** Asked for a page that's already open behind another: bring it forward. */
    raise(kind) {
        const p = document.querySelector(kind === 'char' ? CHAR : `${PERSONA}, ${LIST}`);
        if (p) front = kind === 'char' ? p : document.querySelector(PERSONA) || p;
        return !!p;
    },
    home(on) {
        if (on && !home) build();
        else if (!on && home) { home.remove(); home = null; }
    },
    close() {
        document.querySelector(`${LIST} [data-pact="shut"]`)?.click();
        document.querySelector(`${PERSONA} [data-act="back"]`)?.click();     // asks first when something isn't saved
        api().close();
    },
    /** Back: from a section to the page's list of sections first, as on a phone. */
    back(t) {
        const page = t.closest('[data-act="back"]') && t.closest('.cw');
        if (page?.dataset.view !== 'main') return false;
        page.dataset.view = 'list';
        return true;
    },
    HOME, LIST,
};
