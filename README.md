# Docker

Columns beside the chat for your SillyTavern panels. Pick how many columns you want, which side they're on and how wide they are, then drag in SillyTavern's own drawers, your extensions' windows, or any other window you point at. When a column holds more than one panel, they become tabs.

(It docks panels. It has nothing to do with Docker containers.)

## What it does

- **Columns:** up to three on each side of the chat, each 300 to 760 pixels wide. Drag a column's edge to resize it, or type a width in the Dock layout window.
- **Tabs only when needed:** a panel alone in a column fills it, with no bar on top. The tab bar appears once a second panel joins it.
- **Two layouts:** one for when a chat is open, one for when none is (the Library or start page). The second starts empty, so nothing covers the Library unless you put it there.
- **Menu buttons stay as they were:** opening a panel from the top bar, the wand menu or the ☰ menu gives you its usual window or full-width page. Close it and it goes back to its column.
- **Quick switching:** a tab that isn't in front stays open behind the others, so it keeps its scroll position and anything you were typing.
- **Matching icons:** each tab copies the icon its panel uses in its own menu. You can pick another for any of them.

## What can be docked

| Group | Panels |
| --- | --- |
| Extensions | Scribe, Scribe editor, Chronicle, Living World, Muse, Lorekeeper, Dossier (characters and personas), Sections library, Wardrobe, Name Dealer, and Archivist's Chats and Old chat reader |
| SillyTavern | Characters, Lorebooks, Personas, Extensions, AI response settings, AI formatting, API connections, User settings, Backgrounds, Author's Note, CFG scale, Token probabilities |
| Added by you | Any other floating window: see [Adding another window](#adding-another-window) |

Only panels from extensions you have installed and switched on are listed.

## Requirements

- SillyTavern, in a browser window at least 1001 pixels wide. On anything narrower the columns are off and panels open in their own way; your layout is kept for when there's room.
- Every extension above is optional.
- Optional: Yggdrasil. Its icon packs are what the icon picker offers besides Font Awesome.

## Install

Extensions → Install extension → paste `https://github.com/Keroborus/Sillytavern-Docker`. Or clone it into `public/scripts/extensions/third-party/`. Reload the page afterwards.

## Using it

### Setting up your columns

Open **Dock layout** from the wand menu, or from Docker's section in the Extensions panel. Everything in the window applies straight away, and it stays open until you press **Done** or Esc.

- **Choose the layout** at the top: *In a chat* or *No chat open*.
- **Dock a panel:** drag it from the list on the left into a column. Or click it, then click **Put … here** in the column you want.
- **Move it** by dragging it to another column. **Undock it** with its ✕, or by dragging it back to the list.
- **Add a column** with the **+** on either side of the chat. **Remove one** with its trash button, which also undocks whatever is in it.
- **Set the width** in the box at the bottom of each column.

### Docking an open panel

Open panels have a dock button. Click it to open Dock layout with that panel ready to place, or drag it straight onto a column.

### Working with tabs

- Click a tab to bring it to the front. With the keyboard, use the arrow keys, Home and End.
- Drag a tab to reorder it, move it to another column, or drop it over the chat to undock it.
- The arrows at the end of the tab bar fold the column into a thin strip of icons. Click an icon or the arrows to open it again.
- If the window gets too tight to leave room for the chat, columns shrink first. After that, the ones you used least recently fold by themselves.

### Changing icons

1. In Dock layout, click the icon beside a panel's name.
2. Search by name or idea ("music", "heart"), and switch sets with the menu beside the search box: Font Awesome, plus Lucide, Tabler and four styles of Phosphor from Yggdrasil. It opens on the set Yggdrasil is using.
3. Click an icon. The tab changes at once and the picker stays open, so you can go on to the next panel in the list.

**Use its own icon** goes back to the panel's own. A chosen icon is saved as a drawing, so it stays the same if you change Yggdrasil's set or remove Yggdrasil.

### Adding another window

For a window that isn't in the list: open it, click **Add another window** in Dock layout, then click the window. It joins the list under *Added by you* and can be docked like the rest. Docker can't open these windows itself, so each one takes its place in the column when you open it.

### Settings

In the Extensions panel, under **Docker**:

- **Dock panels in columns:** turns Docker on or off. Off, every panel goes back to its own window or column.
- **Names on the tabs:** off shows icons only.

## Where things are saved

Everything is in SillyTavern's settings, under `extension_settings.docker`: both layouts, column widths, chosen icons, windows you added, and each docked panel's own window settings from before, which are put back when you undock it. Docker makes no model calls and doesn't change your chats, lorebooks or other extensions' files.

## If something looks wrong

- **A tab is missing.** Some panels need something first: Chronicle, Author's Note, CFG scale and Token probabilities need an open chat, and Scribe needs a message with a tracker. Dock layout says what a docked panel is waiting for. If you closed the panel yourself, open it again from its usual button.
- **No columns at all.** Check that the window is at least 1001 pixels wide, that Docker is on, and which layout you're in: columns set up for *In a chat* don't show in the Library.
- **An extension's window won't take its place.** Docker knows each panel by its place on the page, so a big update to SillyTavern or an extension can break it. Undocking the panel gives you its normal window back.
- **Changes don't show after an update.** Reload with Ctrl+F5.

## For developers

Docker never moves a panel in the page. It lays each one over its column with a generated stylesheet, so extensions still find their elements where they left them.

| File | What it holds |
| --- | --- |
| `index.js` | Columns, tabs, layouts, the Dock layout window, dragging |
| `panels.js` | The list of panels, and how each is opened, closed and fitted to a column. Add new panels here |
| `dossier.js` | Dossier's several pages, shown as one tab |
| `icons.js` | Tab icons and the icon picker |

Other extensions can use `window.Docker`:

| Call | What it does |
| --- | --- |
| `Docker.dock(id, columnId)` | Docks a panel, for example `Docker.dock('muse', 'c2')` |
| `Docker.undock(id)` | Undocks it |
| `Docker.activate(id)` | Brings a docked panel's tab to the front |
| `Docker.layout()` | Opens Dock layout |
| `Docker.settings()` | The current settings |

Panel ids are in `panels.js`. The first two columns are `c1` (left) and `c2` (right) in a chat, and `h1` and `h2` when none is open.

## License

MIT
