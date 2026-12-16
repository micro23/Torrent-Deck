# Releases and automatic updates

Installed builds check public GitHub Releases on `micro23/Torrent-Deck`. Windows uses electron-updater with NSIS and the `latest.yml`, installer, and blockmap assets. After you approve a download, **Restart And Update** installs it silently and relaunches the app. macOS downloads the matching architecture ZIP and opens it so you can move the extracted app into Applications to replace Torrent-Deck. Signing and notarization depend on the configured release credentials, as described below. Linux releases include an x64 AppImage, portable tar.gz, `latest-linux.yml`, and SHA-256 checksums. Use the AppImage for in-app updates; portable archive installations are replaced manually. See [Linux installation](linux.md). Development builds skip production checks. The `--update-url` override retains the legacy JSON downloader for local tests.

Windows releases contain one NSIS installer and the `latest.yml` and blockmap metadata required for in-app updates. macOS releases contain a Universal ZIP that supports both Intel and Apple Silicon. With signing credentials, the ZIP is signed and notarized; without them, the workflow still builds and publishes an ad-hoc signed ZIP with verified runtime entitlements, which still requires Gatekeeper approval because it is not notarized. GitHub also adds source-code archives automatically. Existing installations using the old repository URL follow GitHub’s rename redirect; new release builds and update checks use `micro23/Torrent-Deck`.

Choose **Check for Updates** in Help or the Settings → General update card. The dialog displays the installed version and latest stable GitHub version, reports checking and error states, and offers **Download Update** when a newer version exists. On Windows, choose **Restart And Update** after download. On macOS, choose **Open Downloaded ZIP**, extract the app, and replace Torrent-Deck in Applications.

## Publish a release

Current installer policy (2.19.13 onward): always build and publish both the
Universal macOS ZIP and Windows NSIS installer with matching versions. Include
the Windows blockmap and `latest.yml` so both platforms stay up to date together.

1. Increase the version in `package.json`; synchronize `app/package.json` and `package-lock.json` too.
2. Commit the finished code and push a matching tag, for example `v2.19.1` for version `2.19.1`.
3. GitHub Actions runs Deluge tests and builds the Windows installer and update metadata. It also builds a Universal macOS ZIP. When the GitHub Actions secrets `MACOS_CSC_LINK` (base64 Developer ID Application `.p12`), `MACOS_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, and `APPLE_TEAM_ID` are configured, the ZIP is signed and notarized, then checked with Gatekeeper and stapler. Without those credentials, it builds an ad-hoc signed ZIP. Both signing paths verify the packaged app, helper signatures, runtime entitlements, and Intel/Apple Silicon architectures.
4. Linux builds on Ubuntu 22.04, validates the AppImage and archive architecture, application version, matching ASAR contents, desktop entry, and updater hashes, then runs the extracted AppImage through the headless Deluge file workflow. It does not require FUSE for validation.
5. After validation and all three platform builds pass, GitHub Actions publishes the release automatically. Keep the Universal macOS ZIP, Windows NSIS installer, `latest.yml`, blockmap, Linux AppImage, tar.gz, `latest-linux.yml`, and `SHA256SUMS-linux.txt`. An empty release or source-only tag cannot update installed apps.

To add Linux assets to an existing, validated release without rebuilding unchanged macOS/Windows applications, dispatch the workflow with `linux_only=true` from a branch whose application source matches the release tag. Verify its Linux job and checksums before uploading the four Linux assets to that release. This backfill does not move the existing tag or replace other platforms' downloads.

Developer ID macOS releases are notarized by Apple; ad-hoc signed builds may be blocked by Gatekeeper. Installing an update remains a manual ZIP extraction and app replacement. Windows SmartScreen may warn about the unsigned installer; NSIS update metadata and SHA-512 asset verification are still enabled. Pull requests and manual workflow runs build artifacts without publishing releases.

The release repository must be publicly readable. No GitHub access token is embedded in the app. Drafts and prereleases are excluded from stable updates. A new release version must be higher than the installed version; downgrades are disabled.

## Validation

Run `npm run lint`, `npm run build`, and focused Deluge tests: `npm test -- --client deluge:2 --spec test/specs/standard/torrent-uploads.spec.ts --headless`.

CI defaults to Deluge 2 only. Do not run other client tests until explicitly requested. Cross-platform source and packaging configurations remain maintained. Native macOS and packaged Windows tests use a local Deluge JSON-RPC fixture to verify real file bytes through the picker, File menu, OS file-opening events, drag-and-drop, immediate list updates, and removal. The OS picker response and file-opening events are automated; Chromium supplies disk-backed dropped files. These checks do not physically operate Finder or Explorer or install a downloaded update. Separate Docker integration tests exercise a real Deluge daemon. Signed macOS release jobs verify Gatekeeper acceptance and notarization; ad-hoc signed builds cannot pass Gatekeeper. Windows SmartScreen prompts still require manual verification.

## Torrent-Deck identity

The repository and update feed are `micro23/Torrent-Deck`. The application, bundle ID, executable, installer names, and icons use Torrent-Deck from 2.19.0. Install Torrent-Deck once and launch it to migrate profiles and register .torrent files. See [file-opening instructions](file-associations.md).

## Set up another Mac

Use the same release tag or branch on each Mac. Install Xcode Command Line Tools, Git, GitHub CLI, Docker Desktop and a Node version manager. From the repository root, select the version in `.nvmrc` (Node 22), check `node --version`, `npm --version`, `gh auth status` and `xcode-select -p`, then run `npm ci` with the checked-in lockfile. Avoid copying dependencies or build output between machines. Use `gh` with `--repo micro23/Torrent-Deck` so a fork checkout targets this release feed.

Before packaging, run `npm run lint`, `npm run build`, then the headless Deluge tests described above. Start Docker Desktop with `docker desktop start`, confirm `docker info` succeeds before integration tests, and use `docker desktop stop` when finished. Each Mac with repository write access can trigger the shared three-platform release by pushing a matching version tag.

For a local signing check, use Keychain Access to compare the public Developer ID Application certificate fingerprint with the leaf certificate on the last signed release. Verify the extracted app with `codesign --verify --deep --strict --verbose=2` and inspect it with `codesign -dv --verbose=4`. An ad-hoc signature has no certificate fingerprint. If a Developer ID is needed, transfer the original identity privately in an encrypted export and import it into the protected login keychain. Keep signing material, passwords and notarization credentials out of the repository, shell history, and logs. Confirm Gatekeeper and stapler checks for a notarized build.
