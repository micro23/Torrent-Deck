# Changes since the Electorrent fork

## 2.19.38 — live library tools and compact dashboards

- Switch between the full dashboard and a compact library in every theme. Inspect Darkhand speed history with the pointer or arrow keys.
- Filter live speeds, progress, queue positions and connected peers, pin searches locally and see matching counts. Shift-click a heading to break ties. The selection bar shows combined size and live speeds.
- Choose and undo column presets, search Preferences and jump directly to a page of files, peers or trackers.
- Check queue moves against the refreshed library. Filter completed or incomplete files and recheck progress before changing priorities.
- Review pending adds in any order. Keep file choices and check for existing transfers before retrying an interrupted add.
- Show tracker initials locally by default. Optional tracker icons load directly from the site. Removed the third-party icon service.
- Adapt Deluge Deck 1.0.120 theme fixes for desktop windows.

## 2.19.37 — readable transfer lists across all 38 themes

- Keep enabled fields visible when the library narrows. The torrent name spans up to three lines beside rows of metrics. Hover for the full name or click it to open Details.
- Open Layout from the columns button beside the Torrent heading. Drag a shared divider or use its arrow keys to resize both rows. Narrow layouts remember their own widths without changing the wide layout.
- Fit more transfers on short displays. Keep live values, progress percentages, search controls, and sidebar counts legible across the regular, holiday, and sports themes.
- Match Deluge Deck 1.0.118 and keep keyboard navigation and scrolling aligned with the full header in large libraries.

## 2.19.36 — Deluge WebUI updates for the desktop

- Review v2 and hybrid torrent files, including colliding filenames and padding. Drop a magnet or torrent URL onto the library, or open the existing transfer when its hash matches.
- Open a torrent by name or hash from the command palette, including transfers hidden by filters. Library search also understands states, storage paths and equivalent Unicode spellings. Keep visible selections when changing filters.
- Search and page through peers and trackers. Review every torrent in a bulk removal and retry failed items. Check a pending storage move, file priority or speed limit against what Deluge actually reports.
- Darkhand can show the Deluge Deck daemon’s recorded speeds and falls back to history collected on the desktop across themes. The chart preserves gaps during outages and labels one-minute views in seconds.
- Return online and refresh the library using the current session. Navigate Preferences and the theme gallery with the keyboard, protect unsaved edits, and reset or undo a column layout.

## 2.19.34 — client controls, System theme and macOS packaging

- Restore the Stop command in µTorrent and refresh torrent properties after saving a ratio limit.
- Apply the current OS appearance immediately when switching to System. Match native window colors to the Forest and Independence themes.
- Verify the versioned universal macOS ZIP before publishing and check that it contains both Intel and Apple Silicon builds.

## 2.19.33 — all 38 themes refreshed

- Sync the eight regular themes, six holiday themes, and 24 sports themes with Deluge Deck 1.0.111. Replace every gallery preview with its matching reference image.
- Bring the new CRT and Darkhand materials to the desktop. Carry the refreshed theme styling into the library, Details, and Add Torrent.
- Give sports themes full-width venue artwork, club-specific scorecards and typography, and coordinating Details panels.

## 2.19.32 — Deluge Deck WebUI parity

- Bring over the updated Forest and Matrix theme materials, a live transfer feature in Forest, and Matrix download and seeding filters.
- Search the theme gallery by theme, team, or sport. Search the transfer library by words across names, hashes, and tracker hosts, and jump to the first or last result with Home or End.
- See transfer progress, downloaded bytes, and ETA in Details. Search and page through files in Details and Add Torrent, and set the priority of matching files in Details.
- Rename Deluge files and folders in Details. The desktop waits for Deluge to confirm the returned paths, and folder operations stay within the selected folder.
- Paste a magnet or torrent URL from the toolbar for review. Add Torrent keeps its actions visible in short windows, and the Details file tools stay above the scrolling list.

## 2.19.31 — large library performance

- Scroll through the entire library while the table renders only the rows near the viewport. Wrapped filenames and keyboard navigation still work across the full list.
- Apply filters sooner and reuse search results across transfer updates when names and hashes stay the same.
- Reuse unchanged Deluge rows on each refresh and keep the base theme stylesheets loaded for faster switching.

## 2.19.30 — dashboards and themes at desktop and compact sizes

- Keep search and transfer controls in reach when the window gets narrow. Compact telemetry and smaller sidebars leave more room for torrent rows.
- Give torrent names more room in narrow tables, shorten column headings, and keep the select-all checkbox clear of the heading text.
- Refine Midnight’s observatory readouts, Forest’s artwork, Paper’s sidebar, and the contrast of Sunset’s manifest headers. Terminal uses a slimmer CRT frame in small windows.
- Keep server names clear of the desktop menu. The theme gallery adds collection shortcuts, a selected-theme marker, and a screenshot for Matrix.

## 2.19.27 — library navigation and file review

- The library shows a filtered result count and offers a way to clear filters when nothing matches. Browse transfers with the arrow keys while keeping bulk selections intact.
- Darkhand keeps torrent rows visible in compact windows, with the dashboard statistics accessible by scrolling.
- The connection form labels its fields, supplies Deluge’s default port, and keeps custom ports when resetting a path. Saved servers display their chosen names.
- The Files view in Add Torrent shows the selected file count and download size. Collapse folders, select all, or clear the selection before submitting. Clipboard links tolerate surrounding whitespace.
- Move between torrents with the same details tab open. Detail tabs support arrow keys, Home, and End. Slow detail requests can finish while the library continues refreshing.

## 2.19.26 — Deluge Deck dashboard redesigns

- Rebuild Midnight around the brass observatory dial, a right-hand navigation rail, and session telemetry below the torrent list.
- Give Paper a ring-bound notebook, new artwork, and ledger rules that follow the torrent column dividers.
- Add Ocean’s live bandwidth traces, connection instruments, and a library sonar with state filters and contacts grouped by completion.
- Refresh Sunset with desert railway artwork, a ticket telemetry strip, a transfer manifest, and a horizontal navigation rail on wide windows.
- Record transfer traces from successful server snapshots and reset them when changing profiles. Update the four theme-picker previews.

## 2.19.25 — desktop layout, file handling and upstream updates

- Sync Deluge Deck 1.0.104’s Paper, Ocean, and Sunset redesigns with refreshed artwork, sidebar and detail styling, and gallery previews.
- Select filtered torrents from the table header, open Details from a torrent’s name with the keyboard, and reorder columns with the arrow keys in Layout. Press Enter in the command palette to run the first match.
- Preserve the original torrent file indexes during upload review, exclude padding from the file picker and payload size, and report Deluge’s per-torrent result for magnet and URL adds.

- A resized details pane leaves room for the torrent list when the window shrinks and returns to its preferred size when space permits.
- Restore the app to a visible display after disconnecting a monitor. Native Wayland sessions let the compositor place the window.
- Read stable torrent files before upload. Automatic cleanup rechecks the original file after the server accepts the upload.
- Coordinate background and manual refreshes so an older snapshot cannot undo an upload on screen. Compute sidebar counts when the list or filters change.
- Repeated notices share one timer and one message. Success banners leave the Settings controls under them clickable.
- Settings panels and cards use each theme's panel corners. The Valentine’s theme keeps its rounded buttons without clipping navigation or the Save button.
- Incorporate Electorrent 2.17.3, including its Transmission performance improvements, qBittorrent priority and ratio fixes, and Electron 45.4.1 update.

## 2.19.24 — responsive columns and steadier refreshes

- Keep enabled columns within the pane. Drag a divider or use the arrow keys to resize, including with the details pane open. Wrapped filenames stay left aligned.
- Keep the torrent list available when Deluge's disk-space or label request fails, stop stale refreshes on profile changes, and keep transfer history separate for each server.
- Preserve the previous settings file when a save fails, validate Electron IPC senders, and update the packaged HTTP dependencies.
- Keep the Linux launcher icon available after an AppImage exits. Ship the universal macOS ZIP, Windows installer, Linux x86-64 AppImage, and Linux portable archive together.

## 2.19.23 — full-width left-aligned torrent names

- Left-align wrapped torrent names, use all remaining cell width, and reduce space around the row controls.

## 2.19.22 — readable State column

- Protect State with a readable width even when saved preferences or dragging request a tiny column. Keep the table fitted without horizontal scrolling.

## 2.19.21 — columns that fit the available pane

- Redistribute visible column widths to fill the available pane, including saved oversized preferences.
- Keep resizing within the pane and wrap long values vertically.
- Align the WebUI and desktop fitting policy across all themes.

## 2.19.20 — reliable tracker dialogs

- Prevent background refreshes and repeated submissions from sending duplicate tracker changes.
- Keep failed tracker removal dialogs open with the server error so they can be retried.
- Validate tracker addresses before sending them, preserve failed edits, and show accessible inline errors.
- Publish matching universal macOS and Windows installers.

## 2.19.19 — Deluge Deck 1.0.96 fix alignment

- Audit every Deluge Deck 1.0.96 fix and adapt the applicable desktop behavior while preserving its read-only reference checkout.
- Report refused torrent removal, read first/last-piece priority from the correct status key, and use Deluge's supported allocation option.
- Protect settings before loading and during saves, keep settings controls reachable after resizing, and dismiss child dropdowns before their parent dialogs.
- Keep Electorrent upstream fully included and publish matching macOS and Windows installers.

## 2.19.18 — readable torrent detail tables

- Preserve readable file, peer and tracker column widths in narrow details panels, with keyboard-accessible horizontal scrolling across themes.
- Keep table headings visible while scrolling, and pin tracker actions where there is enough space without covering the URL.
- Fit the Add tracker and close controls into narrow panels and prevent Info sections from overflowing their container.

## 2.19.17 — consolidated master and upstream updates

- Merge the pending status bar, tracker logo/dashboard and right-side detail fixes into master.
- Integrate all eight upstream updates, including dependency refreshes and keeping headless upload windows hidden.
- Verify macOS app/helper signatures, runtime entitlements and both universal architectures inside the release ZIP.
- Build matching macOS and Windows installers, with ad-hoc macOS signing when Developer ID credentials are unavailable.

## 2.19.16 — visible right-side torrent details

- Anchor Darkhand's right-side details card to the main panel instead of a zero-height wrapper, so its tabs and content remain visible.
- Check Info, Files, Peers and Trackers while switching an open torrent between bottom and right placement.

## 2.19.15 — tracker logos and WebUI dashboard alignment

- Retry tracker site, recognized site root and cached favicons in the WebUI's order; show a neutral network symbol only if every source fails.
- Prevent failed images from leaking Chromium's broken-image indicator through theme styling.
- Keep Darkhand statistics and chart captions above the fixed footer, and size short torrent tables to their contents.
- Match the WebUI's outline statistics icons, horizontal card layout, transfer-limit captions, active counts and clock labels.

## 2.19.14 — WebUI session status bar

- Match the Deluge Deck footer across all 38 themes: free-space badge, live sync state, DHT nodes, transfer rates and server public IP.
- Restore the shared theme styling for footer badges and sync indicators, including Terminal's text display.
- Keep Darkhand's sidebar above its full-width footer so it cannot cover session status.
- Preserve Deluge login cookies when the computer clock differs from the server.

## 2.19.13 — Deluge response and tracker reliability

- Reject malformed Deluge replies and snapshots instead of reporting false success or clearing the torrent list.
- Preserve unavailable disk-space values as unknown and retain tracker tier zero during edits.
- Wait for tracker sorting to render in the integration test.
- Validate all 24 Deluge suites (145 passing cases), 35 regression tests, and five native macOS file workflows.
- Publish the universal macOS ZIP and Windows installer together, with Windows updater metadata.

## 2.19.12 — Mac and Windows torrent workflow reliability

- Preserve dropped torrent files before the browser clears its drag data, including Option on macOS and Ctrl on Windows to show upload options.
- Report unreadable dropped files and continue adding valid files from the same drop.
- Keep toolbar dropdowns above the torrent table header across themes and content sizes; use visible coordinates in scaled layout and resizing tests.
- Recover from malformed update responses and cancelled downloads; guard updater callbacks after the window closes and handle downloads without a known size.
- Download macOS updates again rather than trusting an existing file based only on its size.
- Check file picker, File menu, native file-opening events, drops, paused uploads, immediate list updates, and removal on macOS and the packaged Windows app in CI, using a local Deluge protocol fixture. Real Deluge integration tests continue separately.

## 2.19.6 — universal macOS and Windows release

- Build and publish the Universal macOS ZIP alongside the Windows installer.
- When signing credentials are unavailable, publish an unsigned macOS build and identify its Gatekeeper limitation.

## 2.19.5 — complete Deck theme refresh

- Refresh theme materials from Deluge Deck 1.0.95 and show authentic stadium photography in every sports-team masthead.
- Preserve Darkhand and Terminal styling.
- Publish the Windows installer now; universal macOS packages remain gated on signing and notarization credentials.

## 2.19.4 — Deluge Deck theme sync

- Sync the desktop theme materials and sports venue artwork with Deluge Deck 1.0.95.
- Refine Darkhand dashboard spacing while preserving Torrent-Deck's desktop controls and multi-client support.
- Require Developer ID signing and Apple notarization for macOS releases; block tagged releases without the signing credentials.
- Document the complete upstream comparison through 1.0.95.

## 2.19.3 — streamlined downloads and update overlays

- Ship one manual-update package format per platform: architecture-specific macOS ZIPs and the Windows NSIS installer with its required update metadata.
- Download the matching macOS ZIP from the in-app updater and explain the manual replacement steps.
- Keep the torrent drag-and-drop prompt above the page content and improve Darkhand lower-panel spacing.

## 2.19.2 — tracker favicons across themes

- Restore tracker favicon icons in the shared torrent table so they appear consistently in every theme.
- Derive safe HTTPS favicon URLs from tracker metadata and hide unavailable icons cleanly.

## 2.19.1 — renamed repository and desktop updates

- Renamed the GitHub repository to `micro23/Torrent-Deck` and updated app metadata, release links, update feeds, workflow names, and documentation.
- Build Windows NSIS installers and publish the `latest.yml`, installer, and blockmap assets required for in-app updates.
- Keep macOS update checks and compatible DMG downloads working with the renamed GitHub release URLs; report download and installer-open errors in the app.
- Document platform update behavior: Windows installs approved updates through NSIS; unsigned macOS builds open a DMG for manual replacement.

## 2.19.0 — Torrent-Deck identity and file opening

- New Torrent-Deck name, layered-deck icon, macOS bundle ID, Windows executable and handler registration, Linux desktop entry, and separate settings folder.
- Migrate existing fork profiles and certificates without modifying their original copies.
- macOS uses the current NSWorkspace default-app API and verifies the selected installed path; the deprecated API could report success while leaving the old app selected.
- Reclaim torrent file associations on installed macOS/Linux launches; Windows registers capabilities and offers the required Default Apps selection. Help provides a repeatable default-app setup command.
- Version-aware handler registration avoids replacing a recorded newer installation with an older Torrent-Deck copy. When a newer version starts while an older Torrent-Deck instance is running, the older instance relaunches the newer executable.
- Opening a torrent retains the actual file bytes even when optional preview metadata cannot be parsed. Deluge decides whether the file is supported.
- Updated README, explicit upstream author/contributor credits, and a downloadable icon archive attached to releases.

## 2.18.4 — interface, updates, and Deluge upload repairs

- Deluge torrent files use authenticated core JSON-RPC and preserve server defaults. Failed adds display errors and retain files for retry.
- GitHub update dialog shows installed/latest versions, progress, failures, and download actions. Unsigned macOS builds use manual DMG installation.
- Darkhand toolbar, centered search, themed start/pause controls, details docking, sidebar collapse/padding, theme picker, and panel layout repairs.
- Terminal collapsed-sidebar repairs and a bottom selection action menu across all 38 themes.
- Torrent-only versus torrent-and-data removal options; row details separate from checkbox selection; close/Escape restore details layout.
- Double-click column dividers to fit contents and explicit checking, verifying, queued, paused, stopped, seeding, and error states.
- Deck artwork/reference synchronization through 1.0.95 (`39b5882`), including Forest artwork and progress effects, seasonal and sports themes, optimized previews, and bundled local assets.
- Client connection port validation and aria2 JSON-RPC endpoint fixes already incorporated before testing was restricted to Deluge.
- Client integration tests now target Deluge only. Shared Windows/macOS/Linux source remains maintained; only macOS installers are compiled during refinement.

## 2.18.0–2.18.3 — initial fork development

- Modernized Electron/TypeScript code, isolated preload/IPC APIs, client integrations, and platform startup behavior.
- Multi-client Deck-inspired themed interface, customizable columns, bulk actions, notifications, torrent details, file priorities/selection where supported, saved upload locations, and transfer history.
- Theme gallery, five redesigned core styles, seasonal/sports themes, and locally bundled artwork.
- Fork-owned GitHub release/update pipeline, unsigned macOS packaging, asset names identifying their OS and architecture, and separate remote-client test profiles.

The original Electorrent supplied the app's foundational remote-client functionality. See [CREDITS.md](CREDITS.md) and Git history for attribution and detailed implementation history.
