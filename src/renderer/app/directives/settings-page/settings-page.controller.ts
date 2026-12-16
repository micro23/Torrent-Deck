import { connectionIdentity } from "@shared/server-address";
import { historyStorageKey } from "@renderer/app/directives/torrents-page/speed-history";
import { saveTrackerIcons, trackerIconsEnabled } from "../tracker-favicon/favicon-candidates";
import { matchingControl, preferenceIndex, preferenceTerms } from "./preference-search";
import type { AppMeta, ThemeInfo } from "@shared/ipc-contract";
import type { ElectorrentRootScope } from "@renderer/app/types/root-scope";

export class SettingsPageController {
    static $inject = ["$rootScope", "$scope", "$injector", "$bittorrent", "$btclients", "settingsService", "notificationService"];

    constructor(
        $rootScope: ElectorrentRootScope,
        $scope: any,
        $injector: angular.auto.IInjectorService,
        $bittorrent: any,
        $btclients: any,
        settingsService: any,
        $notify: any,
    ) {
        const electorrent = window.electorrent
        let serverCopy: any;
        let originalSettings: any;
        let originalMagnets: boolean;
        let originalIcons: boolean;
        let sectionText: Record<string, string>;
        $scope.settingsSections = [
            { id: "general", label: "General Settings", icon: "settings" },
            { id: "connection", label: "Connection", icon: "sitemap" },
            { id: "layout", label: "Layout", icon: "list layout" },
            { id: "servers", label: "Servers", icon: "server" },
            { id: "advanced", label: "Advanced", icon: "lab" },
            { id: "about", label: "About", icon: "at" },
        ];
        $scope.visibleSections = $scope.settingsSections;
        $scope.preferenceQuery = "";

        $scope.settings = {};
        $scope.server = {};
        $scope.themes = [];
        $scope.btclients = $btclients;
        $scope.is = {
            macOS: () => false,
            windows: () => false,
            linux: () => false,
        };
        $scope.general = {
            magnet: false,
        };
        $scope.renameData = {
            server: undefined,
            name: "",
            reset() {
                this.name = this.server.getNameAtAddress();
            },
        };
        $scope.appVersion = "";
        $scope.nodeVersion = "";
        $scope.chromeVersion = "";
        $scope.electronVersion = "";
        $scope.connecting = false;
        $scope.settingsReady = false;
        $scope.saving = false;
        $scope.settingsError = "";
        $scope.page = "general";
        $scope.layoutSortOptions = {
            handle: ".sort.handle",
            "ui-floating": true,
        };

        const loadPromise = Promise.all([
            Promise.resolve(settingsService.whenReady()),
            electorrent.settings.listThemes(),
            electorrent.app.getMeta(),
        ]).then(([_settingsReady, themes, meta]: [unknown, ThemeInfo[], AppMeta]) => {
            $scope.themes = themes;
            $scope.appVersion = meta.appVersion;
            $scope.nodeVersion = meta.versions.node;
            $scope.chromeVersion = meta.versions.chrome;
            $scope.electronVersion = meta.versions.electron;
            $scope.is = {
                macOS: () => meta.isMacOS,
                windows: () => meta.isWindows,
                linux: () => meta.isLinux,
            };
            sectionText = undefined;
            return loadAllSettings();
        }).catch(() => {
            $scope.settingsError = "Unable to load your settings. Restart Torrent-Deck before making changes.";
            $scope.settingsReady = false;
        }).finally(() => {
            $scope.$applyAsync();
        });

        function loadAllSettings(serverId?: string) {
            $scope.confirmDiscard = false;
            $scope.settingsReady = false;
            originalIcons = trackerIconsEnabled();
            $scope.layoutDraft = { fetchTrackerIcons: originalIcons };
            $scope.settings = settingsService.getAllSettingsCopy();
            loadServerReference(serverId);

            serverCopy = angular.copy($scope.server);
            originalSettings = angular.copy($scope.settings);

            return electorrent.app.getDefaultProtocolStatus("magnet").then((magnets: boolean) => {
                originalMagnets = magnets;
                $scope.general = {
                    magnets: magnets,
                };
                $scope.settingsReady = true;
            });
        }

        function loadServerReference(serverId?: string) {
            const selectedServerId = serverId || $rootScope.$server?.id;
            if (selectedServerId) {
                $scope.server = $scope.settings.servers.find((server: any) => {
                    return server.id === selectedServerId;
                });
            }
        }

        function subscribeToMagnets() {
            if ($scope.general.magnets) {
                return electorrent.app.setDefaultProtocolStatus("magnet", true);
            } else {
                return electorrent.app.setDefaultProtocolStatus("magnet", false);
            }
        }

        $scope.$on("setting:load", (_event: unknown, serverId?: string) => {
            clearSearch();
            Promise.resolve(loadPromise).then(() => {
                if (!$scope.settingsError) return loadAllSettings(serverId);
            }).catch(() => {
                $scope.settingsReady = false;
                $scope.settingsError = "Unable to load your settings. Restart Torrent-Deck before making changes.";
            }).finally(() => {
                $scope.$applyAsync();
            });
        });

        $scope.$on("setting:theme-picker", () => {
            clearSearch();
            $scope.page = "general";
        });

        function writeSettings() {
            return settingsService.saveAllSettings($scope.settings)
                .then(() => {
                    return subscribeToMagnets();
                }).catch((err: unknown) => {
                    $notify.alert("Settings could not be saved", err);
                    throw err;
                });
        }

        $scope.chooseWatchDirectory = () => {
            return electorrent.settings.chooseWatchDirectory($scope.settings.watchDirectory).then((watchDirectory: string | null) => {
                if (watchDirectory) {
                    $scope.settings.watchDirectory = watchDirectory;
                }
            }).finally(() => {
                $scope.$applyAsync();
            });
        };

        $scope.clearWatchDirectory = () => {
            $scope.settings.watchDirectory = "";
        };

        $scope.renameServer = () => {
            if (!$scope.renameData.name) {
                return false;
            }
            $scope.renameData.server.name = $scope.renameData.name;
            return true;
        };

        $scope.moveServerUp = (server: any) => {
            const index = $scope.settings.servers.indexOf(server);
            if (index && index > 0) {
                const previous = $scope.settings.servers[index - 1];
                $scope.settings.servers[index - 1] = server;
                $scope.settings.servers[index] = previous;
            }
        };

        $scope.close = () => {
            if ($scope.server.isConnected) {
                $scope.$emit("show:torrents");
                loadAllSettings();
            } else {
                $scope.$emit("show:servers");
            }
        };

        $scope.cancel = () => {
            const edited = $scope.settingsReady && ($scope.layoutDraft?.resetWidths || $scope.general.magnets !== originalMagnets
                || $scope.layoutDraft.fetchTrackerIcons !== originalIcons
                || !angular.equals($scope.settings, originalSettings));
            if (edited) {
                $scope.confirmDiscard = true;
                requestAnimationFrame(() => document.querySelector<HTMLButtonElement>("[data-role='keep-editing']")?.focus());
            } else {
                $scope.close();
            }
        };
        $scope.keepEditing = () => {
            $scope.confirmDiscard = false;
            requestAnimationFrame(() => document.querySelector<HTMLButtonElement>("#page-settings .actions .deny")?.focus());
        };

        $scope.navigateSections = (event: KeyboardEvent) => {
            const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll("button"));
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            if (index < 0) return;
            let target: number;
            switch (event.key) {
                case "ArrowDown": case "ArrowRight": target = (index + 1) % buttons.length; break;
                case "ArrowUp": case "ArrowLeft": target = (index + buttons.length - 1) % buttons.length; break;
                case "Home": target = 0; break;
                case "End": target = buttons.length - 1; break;
                default: return;
            }
            event.preventDefault();
            buttons[target].focus();
            buttons[target].click();
        };

        async function saveServer() {
            const server = $scope.server;
            const active = $rootScope.$server;
            const previous = active && active !== server ? active : serverCopy;
            const changed = previous && connectionIdentity(previous) !== connectionIdentity(server);
            if (!changed && active && server.equals(serverCopy) && server.isConnected) {
                return;
            }
            $scope.connecting = true;
            if (changed) {
                $rootScope.$broadcast("stop:torrents");
                $rootScope.$broadcast("wipe:torrents", server);
                if (active) active.isConnected = false;
                server.isConnected = false;
                $rootScope.$server = null;
                $rootScope.$btclient = null;
                // An older installation may reach Preferences before its first successful snapshot.
                await historyStorageKey(previous.id, connectionIdentity(previous), localStorage);
            }
            await server.connect();
            serverCopy = angular.copy(server);
        }

        $scope.save = () => {
            if (!$scope.settingsReady || $scope.saving) return;
            $scope.saving = true;
            $scope.$emit("loading", "Applying Settings");

            Promise.resolve().then(() => {
                return saveServer();
            }).then(() => {
                return writeSettings();
            }).then(() => {
                if ($scope.layoutDraft.resetWidths) $rootScope.$broadcast("library:reset-widths", $scope.server.id);
                const iconChoice = $scope.layoutDraft.fetchTrackerIcons;
                let iconsSaved = true;
                if (iconChoice !== originalIcons) {
                    iconsSaved = saveTrackerIcons(iconChoice);
                    $rootScope.$broadcast("tracker-icons:changed");
                }
                $scope.close();
                $rootScope.$broadcast("new:settings", $scope.settings);
                if (iconsSaved) $notify.ok("Saved Settings", "Your settings have been updated");
                else $notify.warning("Tracker icons are off", "Unable to save icon access on this device. Check this setting after restarting.");
            }).catch((err: unknown) => {
                $scope.$emit("hide:loading");
                console.error("Settings Error", err);
            }).finally(() => {
                $scope.saving = false;
                $scope.connecting = false;
                $scope.$applyAsync();
            });
        };

        $scope.activeOn = (page: string) => {
            return $scope.page === page ? "active" : "";
        };

        function clearSearch() {
            $scope.preferenceQuery = "";
            $scope.visibleSections = $scope.settingsSections;
        }

        function findSections(query: string) {
            const terms = preferenceTerms(query);
            if (!terms.length) return $scope.settingsSections;
            sectionText ??= preferenceIndex($scope.is.linux());
            const columns = $scope.server?.columns?.map(col => col.name).join(" ").toLowerCase() || "";
            return $scope.settingsSections.filter(section => {
                const names = section.id === "layout" ? columns : "";
                const text = `preferences ${section.label.toLowerCase()} ${sectionText[section.id]} ${names}`;
                return terms.every(term => text.includes(term));
            });
        }

        function showMatch(focus = false) {
            requestAnimationFrame(() => {
                const section = document.getElementById("page-settings-" + $scope.page);
                if (!section) return;
                const target = matchingControl(section, preferenceTerms($scope.preferenceQuery));
                if (!target) return;
                target.scrollIntoView({ block: "nearest" });
                if (focus) {
                    if (target.tabIndex < 0) target.tabIndex = -1;
                    target.focus({ preventScroll: true });
                }
            });
        }

        $scope.filterSections = () => {
            const matches = findSections($scope.preferenceQuery);
            $scope.visibleSections = matches;
            if (matches.length && !matches.some(section => section.id === $scope.page)) $scope.page = matches[0].id;
            if (matches.length && $scope.preferenceQuery) showMatch();
        };

        $scope.searchKey = (event: KeyboardEvent) => {
            const matches = $scope.visibleSections;
            if (event.key === "Escape" && $scope.preferenceQuery) {
                event.preventDefault();
                event.stopPropagation();
                clearSearch();
            } else if (matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                event.preventDefault();
                const current = matches.findIndex(section => section.id === $scope.page);
                const offset = event.key === "ArrowDown" ? 1 : -1;
                $scope.gotoPage(matches[(current + offset + matches.length) % matches.length].id);
            } else if (event.key === "Enter" && matches.length) {
                event.preventDefault();
                showMatch(true);
            }
        };

        $scope.$on("shortcut:find-sections", (_event: unknown, query: string, matches: Array<{ id: string; label: string }>) => {
            matches.push(...findSections(query));
        });

        $scope.toggleDefaultServer = (server: any) => {
            if (server.default === true) {
                $scope.settings.servers.forEach((_server: any) => {
                    if (server !== _server) {
                        _server.default = false;
                    }
                });
            }
        };

        $scope.disableInsecureTls = (server: any) => {
            server.tlsSecurity = "default";
            server.certificate = undefined;
            server.certificateData = undefined;
        };

        $scope.removeServer = (server: any) => {
            if ($rootScope.$server?.id === server.id) {
                $notify.alert("Server in use", "Can't remove a server that is currently being used");
            } else {
                $scope.settings.servers = $scope.settings.servers.filter((item: any) => {
                    return item.id !== server.id;
                });
            }
        };

        $scope.gotoPage = (page: string) => {
            $scope.page = page;
            showMatch();
        };

        $scope.$on("settings:page", (event: unknown, page: string, force: boolean) => {
            clearSearch();
            $scope.force = force || false;
            $scope.gotoPage(page);
        });
    }
}
