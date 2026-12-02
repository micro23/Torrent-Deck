# Deluge Deck source comparison and desktop port

Reviewed October 24, 2026. Electorrent fork created October 4 at 02:12:11 UTC.
Reference baseline: `619328af5f8549d6b7068fd228c61329f928b765` (1.0.73).
Latest theme reference reviewed is Deluge Deck 1.0.111 at `0a993af`.

## December 2, 2026 — Deluge Deck 1.0.113–1.0.117

Torrent-Deck 2.19.36 incorporates the desktop-applicable changes from the eight commits between `55c07f8` and `fbe04d7`, inclusive. The first commit includes the accumulated 1.0.113–1.0.116 changes. The final commit is tagged 1.0.117 in the reference project.

| WebUI area | Desktop integration |
| --- | --- |
| Torrent intake | Deluge file inspection handles v1, v2 and hybrid metadata, native file indexes, filename collisions and padding. The desktop queue accepts distinct files with the same name, detects repeat links and keeps rejected items available for review. |
| Library and Details | The command palette searches beyond the active filter. Library search includes state and save path, filters retain visible selections, and the native context menu resolves its targets against the current library. Peers and trackers support filtering and paging. |
| Transfer changes | Removal reviews list every target. Deluge file priorities, speed limits and storage moves use readback. A pending move can be checked again without issuing another move. |
| Settings and navigation | Desktop Preferences keeps edits when opening another section, supports keyboard category navigation and prompts before discarding a changed draft. The gallery supports spatial arrow navigation. Saved columns recover from invalid settings and support reset and undo. |
| Speed history and reconnection | The desktop records per-profile speeds across themes and can read the optional Deluge Deck daemon recorder. The chart shows interruptions and isolated samples. A restored network connection refreshes the active library and retries the current session before logging in again. |

The WebUI companion shares a login and overlapping reads across browser tabs. Torrent-Deck uses Electron sessions and separate saved server profiles. WebUI plugin installation, hosted CSS compression, service-worker and companion deployment, native Deluge plugin categories, and daemon-side recorder storage are maintained in Deluge Deck. Torrent-Deck uses its own desktop packages and bundled theme assets.

## November 30, 2026 — all 38 themes

Torrent-Deck 2.19.33 imports the Deluge Deck 1.0.111 theme styles and every published gallery preview. The eight regular themes use the updated materials, including Darkhand’s blue instrumentation and Terminal’s charcoal CRT frame. The six holiday themes use the refreshed telemetry, selection, and dialog colors. The 24 sports themes use full-width venue artwork, team-specific masthead typography, scorecards, and Details title bars.

The importer adapts WebUI selectors to the desktop library, Details, and Add Torrent controls. Window chrome, stacked views in short windows, and the measured torrent list use the desktop layouts.

## November 30, 2026 — Deluge Deck 1.0.106–1.0.109

| WebUI version | Torrent-Deck adaptation |
| --- | --- |
| 1.0.106 | Forest features the fastest active download or the latest transfer, with direct access to Details. Library search matches words across torrent names, hashes, and trackers. Home and End work throughout the virtual library. The desktop already reviews file, magnet, and URL uploads and uses separate profiles for each daemon. |
| 1.0.107 | Refreshed Forest and Matrix gallery previews and theme materials. The gallery searches by theme, team, or sport. Matrix shows live download and seeding filters. The desktop already compacts mastheads and telemetry when the window is short. |
| 1.0.108 | Details shows progress, downloaded bytes, and ETA. Details and Add Torrent search paths, paginate large result sets, and apply bulk changes only to matches while a filter is active. Deluge file and folder renames wait for a confirmed snapshot. File progress and priority use each file's Deluge index and the connected daemon's priority scale. |
| 1.0.109 | Add Torrent keeps its footer visible as the form scrolls in short windows. The transfer toolbar opens clipboard links for review. The Files toolbar stays above the scrollable list, filters Wanted or Skipped files, and keeps the list visible while a rename is confirmed. |

The reference's hosted sessions, native Deluge Web plugin shell, and phone navigation use WebUI-specific code. Torrent-Deck implements the corresponding desktop interactions through its Electron renderer, client feature flags, and per-profile state. Theme previews already load lazily, and the desktop table already skips width measurements on rate-only updates.

| Theme | Desktop integration |
| --- | --- |
| Midnight | Observatory dial, right navigation on wider windows, telemetry below the library, plus refreshed colors and artwork. |
| Paper | Notebook cover and spine, signature, ivory ledger, and ruling aligned with the active column widths. |
| Ocean | Live bandwidth and connection instruments, sonar contacts aggregated by state and progress, and state filters. The instruments move into a compact panel on narrower windows. |
| Sunset | Railway artwork, a ticket-style telemetry strip, the transfer manifest, and horizontal navigation on wider windows. |

The sync uses source theme styles, preview images, and local artwork. Layout controls and server statistics use the desktop components.

## Deluge Deck 1.0.97–1.0.104

| WebUI version | Torrent-Deck behavior |
| --- | --- |
| 1.0.97 | Confirm the individual result for Deluge magnet and URL adds. The native upload queue already keeps failed items for retry. |
| 1.0.98 | Browser cookie restoration belongs to the hosted WebUI. Torrent-Deck reconnects through its existing desktop server profiles. |
| 1.0.99–1.0.101 | Enabled columns fit the pane. The Uploaded column is configurable and filenames use the full width from the left edge. |
| 1.0.102 | Keyboard-accessible Details and column order, a searchable command palette with Enter activation, and responsive resizing. The desktop table still progressively renders rows on scroll. |
| 1.0.103 | Filtered bulk selection includes a mixed state and drops stale targets after a refresh. Upload review excludes padding and preserves file indexes. Team logos already load as separate local assets. |
| 1.0.104 | Use the Paper, Ocean, and Sunset mastheads, colors, artwork, gallery previews, and matching detail tabs with the desktop layout. |

Hosted login, sign-out, plugin packaging, phone navigation, and daemon-side speed history remain native WebUI features. The desktop records chart samples per profile while it is open.
The intervening source changes through 1.0.95 were reviewed; the later cleanup
commit removes unused source assets and recompresses the stadium photography.

The original `deluge-deck-reference` checkout is read-only and remains unchanged.
A separate, ignored checkout under `.dream-loop/deck-latest` supplied the current
source, artwork, typography and visual reference screenshots.

## Every commit since the fork

| Commit | Update | Electorrent implementation |
| --- | --- | --- |
| `f00dc0f` | 1.0.74: consistent column defaults | Shared order on every theme; migration of exact old defaults; custom orders and saved resize widths preserved. |
| `c928de8` | 1.0.75: compact Darkhand table/details | Compact rows, content-sized short table, blank details until selection, controls within the dashboard. |
| `4cd3c4a` | 1.0.76: Darkhand default and shortcuts | Darkhand on a new installation, direct D shortcut, Darkhand first in the canonical theme order, configured connection password focus. Existing theme preferences remain saved. |
| `ba26ca3` | Matrix and tighter spacing | Complete Matrix colors, typography, code rain SVG, identity, card finishes, table/sidebar materials and reduced-motion support; compact table spacing. |
| `25d40e3` | 1.0.78 cinematic Matrix rebuild | Actual atmosphere artwork, Matrix glyph identity, cinematic masthead, horizontal telemetry cards, clean data table and updated typefaces. |
| `f801582` | 1.0.77 release | Matrix appears in theme selection and T/Shift+T cycling; Regular, Holiday and Sports categories. |
| `0e543bc` | 1.0.87 Terminal label cleanup | Expanded shelf reads `[ Menu ]`; collapsed shelf retains `[ > ]`; preview refreshed. |
| `bb6b91b` | 1.0.88 core theme redesign | Ported distinct Midnight, Paper, Ocean, Forest and Sunset identities, artwork, opaque palettes, typography, dashboard symbols, progress patterns and reduced-motion behavior. |
| `4fe589a` | 1.0.89 theme gallery refresh | Refreshed the bundled theme previews from the latest source. Web plugin packaging and README screenshots do not apply to the Electron app. |
| `65bed43` | 1.0.90 refreshed core themes | Imported the revised palette, typography and surface materials across the core themes. |
| `ac10760` | 1.0.91 Forest AAA and centered search | Imported Forest contrast refinements and centered-search materials while retaining the desktop toolbar adapter. |
| `faa8c2f` | 1.0.92 centered statistics and spacing | Imported centered card statistics, simplified stat icons and tightened checkbox spacing. |
| `f179441` | 1.0.93 real stadium photography | Imported authentic venue photography and refined sports masthead branding. |
| `42e115b` | 1.0.94 base-aware stadium paths | Imported corrected asset URL resolution for Electron-bundled sports artwork. |
| `55a6c1e` | 1.0.95 authentic venue photos | Replaced sports venue backdrops with current photography; all 24 club assets are bundled locally. |
| `39b5882` | source asset cleanup | Kept the latest optimized sports backdrops and omitted source-only unused files from the desktop port. |
| `9c64c8c` | 1.0.96 menu/action repairs | Ported applicable Deluge result/status/allocation fixes, protected settings loading, responsive settings geometry and child-menu Escape handling. See the coverage audit below. |

Latest default columns: Torrent, State, Size, Progress, Download, Upload, ETA,
Ratio, Seeds, Peers, Seeding time. Optional columns remain in the existing
column chooser. Seeding time comes from clients that report it; unavailable
statistics are shown as unavailable rather than inferred from active time.

## 1.0.96 fix coverage

Deluge Deck is a separate React/WebUI application, so its commit is reviewed and
adapted rather than merged into the Electron/Angular history. Every fix in
`9c64c8c` has the following disposition:

| Reference fix | Desktop disposition |
| --- | --- |
| Settings/menu spacing and reachable actions at narrow widths | Settings use a flexible frame with wrapping navigation below 900px, shrinkable fields and fixed reachable footer controls. The frame fits below the native title bar. |
| Floating menus/dialogs escape transformed or clipped theme containers | Already implemented through the separate Electron context-menu window and Fomantic body-level modal container. Escape now dismisses an active child dropdown before its parent modal. |
| Settings cannot be edited/saved before loading | Settings fields and Save remain disabled until persisted values load; failed loads show an error. Duplicate saves are blocked and failed writes permit retry. |
| Daemon settings require readback; cache units use 16 KiB blocks and accept -1 | No desktop daemon-preferences editor exists. Torrent-Deck preferences are local configuration persisted through the existing acknowledged settings IPC. No unsupported daemon/cache controls are copied. |
| `is_auto_managed` status writes `auto_managed` | Existing status mapping already prefers `is_auto_managed`. No desktop auto-management editor sends the incorrect status key as an option. |
| `prioritize_first_last` status differs from the write option | Details now read the correct status field, preserving false and retaining a legacy fallback. Uploads already write `prioritize_first_last_pieces`. |
| Allocation writes `pre_allocate_storage` | URL/WebUI upload defaults now use `pre_allocate_storage: false`, replacing ignored `compact_allocation`. Direct file uploads preserve server defaults unless options are explicitly provided. |
| Successful RPC envelopes can contain failed removals | Desktop uses individual `core.remove_torrent` calls rather than the WebUI batch API. Both removal modes now require a true acknowledgment for each hash and report refused/malformed results. |
| Repeated bridge injection, stock login masks, ExtJS page relayout and native widget scoping | Web-plugin-only fixes: the Electron app does not load the bridge or ExtJS. Its reference project and plugin files remain unchanged. |

The reference theme CSS, sports metadata and artwork are byte-for-byte unchanged
between 1.0.95 and 1.0.96; regenerated WebUI bundle manifests are plugin packaging,
not new desktop theme assets. The generated desktop theme header therefore keeps
its accurate 1.0.95 material baseline.

## Theme material port

All 38 theme choices share `src/shared/deck-themes.ts`. The importer takes materials
from 25 reference stylesheets and writes `deck-reference.less`. The native
Angular/Electron geometry is in `deck-reference-adapter.less`. It also refreshes
local artwork, fonts, club metadata, and all published gallery previews.

```sh
node scripts/sync-deck-reference.mjs /absolute/path/to/reference-copy
npm run build
```

The importer only writes to Electorrent. Artwork, fonts, sport logos, stadiums,
card ornaments and gallery previews are local assets. Sports have their actual
club wordmarks, motifs and mastheads; Mets retains its bespoke skyline/cap mark.
Terminal uses the new CRT surfaces with a transparent native window drag region
across its top edge. Search and buttons stay interactive beneath the bezel.

The desktop adaptation retains Electorrent's selected-torrent Start/Pause
controls alongside global Pause/Resume, Add torrent, preferences, its native
client support and torrent details/files/peers/trackers. The user's larger bold
text, centered data/header labels, and percentage labels beneath progress bars
are intentional differences from the web reference. Holiday SVG fills retain
the previous completion fixes.

Darkhand includes saved stats/detail placements, six live statistics, transfer
history range choices from 5 minutes to 90 days, custom range entry, and saved
resizable bottom/right details. The chart stores samples per server while
Electorrent is open, keeps fine samples for an hour, minute samples thereafter,
and draws at most 600 points. It does not claim to record while the application
is closed or install/change the Deluge Deck daemon plugin. Deluge's existing
snapshot supplies session network statistics; other clients show unavailable
session-only fields as a dash.

## Verification

- Run `npm run lint`, `npm run build`, then targeted headless Deluge tests.
- Unit regressions cover refused/partial removal, first/last status versus option
  keys, allocation defaults, settings load failures and duplicate/failed saves.
- Deluge integration covers settings after window resizing, child dropdown
  dismissal, supported torrent actions, uploads and populated details.
- The existing theme sweep checks all 38 theme choices, detail column readability,
  content sizing and the full-width session footer.
- Release validation compiles matching universal macOS and Windows installers,
  exercises native file workflows and verifies published asset hashes.

This is a desktop adaptation of the actual theme source, not a claim that every
pixel of the React web application is identical. Web-only authentication,
Deluge plugin packaging and mobile navigation are not substituted for
Electorrent's desktop connection/client architecture.

## October 29, 2026 — shared fit policy

The user explicitly authorized improving both projects. Torrent-Deck 2.19.21 and Deluge Deck 1.0.99 use proportional width preferences constrained to the available pane. Desktop narrow detail tables reflow into labeled fields; main tables retain enabled columns and wrap values. Existing explicit column visibility choices remain intact.
