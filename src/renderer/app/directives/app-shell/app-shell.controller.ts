import { IScope } from "angular";
import type { SortChange } from "../sorting/sorting.controller";
import { PendingTorrentUploadFile, PendingTorrentUploadLink } from "@renderer/app/directives/add-torrent-modal/add-torrent-modal.directive";
import { createMenuActionHandler } from "@renderer/app/lib/menu-action-handler";
import type { ElectorrentRootScope } from "@renderer/app/types/root-scope";
import type { AppMeta, LaunchPayload, MenuAction } from "@shared/ipc-contract";

interface AppShellScope extends IScope {
    servers: any[];
    connectedServerName: () => string;
    showSyncConnectionIndicator: () => boolean;
    syncConnectionState: () => string;
    syncConnectionMessage: () => string;
    showTorrents: boolean;
    showLoading: boolean;
    statusText: string;
    connectToServer: (server: any) => void;
    showSettings: () => boolean;
    showWelcome: () => boolean;
    showServers: () => boolean;
    currentPage: () => string | null;
    showTitleBarMenu: () => boolean;
    hasBrowserTitleBarMenu: boolean;
    commandPaletteOpen: boolean;
    palette: {
        query: string;
        torrents: Array<{ id: string; name: string }>;
        sections: Array<{ id: string; label: string }>;
        pins: Array<{ query: string; count: number }>;
        total: number;
        pinnable?: string;
        sort?: SortChange;
    };
    [key: string]: any;
}

export class AppShellController {
    static $inject = ["$rootScope", "$scope", "$timeout", "$bittorrent", "settingsService", "notificationService"];

    constructor(
        $rootScope: ElectorrentRootScope,
        $scope: AppShellScope,
        $timeout: angular.ITimeoutService,
        $bittorrent: any,
        settingsService: any,
        $notify: any,
    ) {
        const electorrent = window.electorrent
        const MAX_LOADING_TIME = 10000;

        const PAGE_SETTINGS = "settings";
        const PAGE_WELCOME = "welcome";
        const PAGE_SERVERS = "servers";
        const PAGE_TORRENTS = "torrents";

        let loadingTimer: angular.IPromise<void> | undefined;
        let page: string | null = null;
        let activeConnectionId = 0;
        let settingsReturnFocus: HTMLElement | null = null;
        let initialLaunchPayloadDelivered = false;
        let initialLaunchPayloadPromise: Promise<LaunchPayload> | null = null;
        const pendingMagnets: Array<PendingTorrentUploadLink & { askUploadOptions?: boolean }> = [];
        const pendingTorrentFiles: Array<PendingTorrentUploadFile & { askUploadOptions?: boolean }> = [];

        $scope.servers = settingsService.getServers();
        $scope.connectedServerName = () => $rootScope.$server?.getDisplayName() || "";
        $scope.syncConnectionState = () => $rootScope.$syncConnection?.state || "normal";
        $scope.showSyncConnectionIndicator = () => $scope.syncConnectionState() !== "normal";
        $scope.syncConnectionMessage = () => {
            if ($scope.syncConnectionState() === "broken") {
                return "Connection lost. Trying to reconnect.";
            }
            return "Server response is slower than usual.";
        };
        $scope.showTorrents = false;
        $scope.showLoading = true;
        $scope.statusText = "Loading";
        $scope.hasBrowserTitleBarMenu = false;
        $scope.currentPage = () => page;
        $scope.showTitleBarMenu = () => $scope.hasBrowserTitleBarMenu;
        $scope.commandPaletteOpen = false;
        $scope.palette = { query: "", torrents: [], sections: [], pins: [], total: 0 };
        $scope.searchExamples = [
            { label: "Transferring now", query: "is:transferring" },
            { label: "Finishing soon", query: "state:downloading eta:<=15m" },
            { label: "Waiting for seeds", query: "state:downloading connected-seeds:0" },
            { label: "Fast downloads", query: "down:>=1MiB/s" },
        ];
        $scope.closePalette = () => { $scope.commandPaletteOpen = false; };
        $scope.matchesCommand = (label: string) => label.toLowerCase().includes($scope.palette.query.trim().toLowerCase());
        $scope.findPaletteTorrents = (opening = false) => {
            const query = $scope.palette.query.trim();
            Object.assign($scope.palette, { sections: [], torrents: [], pins: [], pinnable: "", total: 0 });
            if (query && (page === PAGE_TORRENTS || page === PAGE_SETTINGS)) {
                $scope.$broadcast("shortcut:find-sections", query, $scope.palette.sections);
            }
            if (page === PAGE_TORRENTS) $scope.$broadcast("shortcut:library", $scope.palette, opening);
        };
        $scope.$on("library:updated", () => {
            if ($scope.commandPaletteOpen && page === PAGE_TORRENTS) $scope.findPaletteTorrents();
        });
        $scope.changePin = (query: string, remove = false) => {
            $scope.$broadcast("shortcut:pin", query, remove);
            $scope.findPaletteTorrents();
            $timeout(() => document.querySelector<HTMLInputElement>("#command-palette-search")?.focus());
        };
        $scope.applySearch = (query: string) => {
            if (!query || page !== PAGE_TORRENTS) return;
            $scope.closePalette();
            $scope.$broadcast("shortcut:apply-search", query);
        };
        $scope.applySort = () => {
            $scope.closePalette();
            $scope.$broadcast("library:sort", $scope.palette.sort);
            $timeout(() => document.getElementById("torrentTable")?.focus({ preventScroll: true }));
        };
        $scope.openPaletteTorrent = (id: string) => {
            $scope.closePalette();
            if (page === PAGE_TORRENTS) $scope.$broadcast("shortcut:open-torrent", id);
        };
        $scope.openPaletteSection = (id: string) => {
            $scope.closePalette();
            $scope.$emit("show:settings", id);
        };

        const shortcutKeyDown = (event: KeyboardEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            const typingSelector = 'input,textarea,select,[contenteditable="true"],[role="textbox"]';
            const typing = !!target?.closest(typingSelector) || !!document.activeElement?.matches(typingSelector);
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                $scope.commandPaletteOpen = true;
                $scope.palette.query = "";
                $scope.findPaletteTorrents(true);
                $scope.$applyAsync();
                $timeout(() => document.querySelector<HTMLInputElement>("#command-palette-search")?.focus());
                return;
            }
            if (event.key === "Escape" && $scope.commandPaletteOpen) {
                event.preventDefault();
                $scope.commandPaletteOpen = false;
                $scope.$applyAsync();
                return;
            }
            if (event.key === "Escape") {
                if (document.querySelector(".ui.modal.active, .ui.modal.visible")) return;
                if (document.querySelector('[data-role="torrent-details-panel"]')) event.preventDefault();
                $rootScope.$broadcast("shortcut:escape");
                return;
            }
            if ($scope.commandPaletteOpen || typing || event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
            if (event.key === "/") {
                const search = document.querySelector<HTMLInputElement>("input[search]");
                if (search) {
                    event.preventDefault();
                    search.focus();
                }
            } else if (event.key.toLowerCase() === "a") {
                event.preventDefault();
                $rootScope.$broadcast("shortcut:add-torrent");
            }
        };
        window.addEventListener("keydown", shortcutKeyDown);
        $scope.$on("$destroy", () => window.removeEventListener("keydown", shortcutKeyDown));

        $scope.runCommand = (command: string) => {
            $scope.commandPaletteOpen = false;
            if (command === "dashboard") $rootScope.$broadcast("dashboard:toggle");
            if (command === "add") $rootScope.$broadcast("shortcut:add-torrent");
            if (command === "preferences") $scope.$emit("show:settings");
            if (command === "refresh") $rootScope.$broadcast("shortcut:refresh-torrents");
            if (command === "search") $timeout(() => document.querySelector<HTMLInputElement>("input[search]")?.focus());
        };
        $scope.navigatePalette = (event: KeyboardEvent) => {
            if (event.isComposing || event.target instanceof HTMLSelectElement) return;
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && page === PAGE_TORRENTS && $scope.palette.query.trim()) {
                event.preventDefault();
                $scope.applySearch($scope.palette.query.trim());
                return;
            }
            const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".deck-command-list button:not(:disabled)"));
            const index = buttons.indexOf(event.target as HTMLButtonElement);
            if (event.key === "Enter" && index === -1) {
                event.preventDefault();
                buttons[0]?.click();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const next = index + (event.key === "ArrowDown" ? 1 : -1);
                if (next < 0) document.querySelector<HTMLInputElement>("#command-palette-search")?.focus();
                else buttons[Math.min(next, buttons.length - 1)]?.focus();
            }
        };

        $rootScope.$on("ready", () => {
            Promise.all([settingsService.whenReady(), electorrent.app.getMeta()]).then(([_, meta]: [unknown, AppMeta]) => {
                $scope.hasBrowserTitleBarMenu = meta.isWindows || meta.isLinux || meta.forceTitleBarMenu;
                const settings = settingsService.getAllSettings();
                const automaticUpdates = settings?.automaticUpdates;
                if (!meta.isDebug && automaticUpdates !== false) {
                    electorrent.updates.check();
                }

                if (!settings.servers.length) {
                    pageWelcome();
                    return;
                }

                if (settings.startup === "default") {
                    const server = settingsService.getDefaultServer();
                    if (server) {
                        if (server.isClientKnown()) {
                            connectToServer(server);
                        } else {
                            pageServers();
                        }
                    } else {
                        pageServers();
                        $notify.ok("No default server", "Please choose a server to connect to");
                    }
                } else if (settings.startup === "latest") {
                    const server = settingsService.getRecentServer();
                    if (server) {
                        if (server.isClientKnown()) {
                            connectToServer(server);
                        } else {
                            pageServers();
                        }
                    } else {
                        pageServers();
                        $notify.ok("No recent servers", "Please choose a server to connect to");
                    }
                } else {
                    pageServers();
                }
            }).finally(() => {
                $scope.$applyAsync();
            });
        });

        $scope.connectToServer = (server: any) => {
            connectToServer(server);
        };

        const queueMagnetLinks = (magnets: PendingTorrentUploadLink[], askUploadOptions = false) => {
            pendingMagnets.push(...magnets.map((link) => ({
                ...link,
                askUploadOptions: link.askUploadOptions ?? askUploadOptions,
            })));
        };

        const queueTorrentFiles = (files: Array<PendingTorrentUploadFile & { askUploadOptions?: boolean }>) => {
            pendingTorrentFiles.push(...files);
        };

        const broadcastTorrentFile = (file: PendingTorrentUploadFile, askUploadOptions: boolean) => {
            const pendingFile: PendingTorrentUploadFile = {
                type: "file",
                data: new Uint8Array(file.data),
                filename: file.filename,
                metadata: file.metadata,
                sourcePath: file.sourcePath,
            };
            $scope.$broadcast("torrents:add", pendingFile, askUploadOptions);
        };

        const broadcastTorrentLink = (link: PendingTorrentUploadLink, askUploadOptions: boolean) => {
            $scope.$broadcast("torrents:add", {
                type: "link",
                uri: link.uri,
                metadata: link.metadata,
            }, askUploadOptions);
        };

        const drainPendingLaunchPayloads = () => {
            if (!$rootScope.$btclient || !$rootScope.$server?.isConnected) {
                return;
            }

            pendingMagnets.splice(0).forEach((magnet) => {
                broadcastTorrentLink(magnet, !!magnet.askUploadOptions);
            });

            pendingTorrentFiles.splice(0).forEach((file) => {
                broadcastTorrentFile(file, !!file.askUploadOptions);
            });
        };

        electorrent.launch.onMagnets((magnets: PendingTorrentUploadLink[]) => {
            queueMagnetLinks(magnets);
            drainPendingLaunchPayloads();
            $scope.$applyAsync();
        });

        electorrent.launch.onTorrentFiles((files: Array<PendingTorrentUploadFile & { askUploadOptions?: boolean }>) => {
            queueTorrentFiles(files);
            drainPendingLaunchPayloads();
            $scope.$applyAsync();
        });

        const handleMenuAction = createMenuActionHandler({
            $rootScope,
            $scope,
            $bittorrent,
            settingsService,
            currentPage: () => page,
        });
        const unsubscribeMenuActions = electorrent.menu.onAction((action: MenuAction) => {
            handleMenuAction(action);
        });
        $scope.$on("$destroy", unsubscribeMenuActions);

        const pageTorrents = (fullupdate?: boolean) => {
            $scope.showTorrents = true;
            $scope.$broadcast("start:torrents", fullupdate);
            page = PAGE_TORRENTS;
        };

        const cancelLoadingTimeout = () => {
            if (loadingTimer) {
                $timeout.cancel(loadingTimer);
                loadingTimer = undefined;
            }
        };

        const startLoadingTimeout = () => {
            cancelLoadingTimeout();
            loadingTimer = $timeout(() => {
                loadingTimer = undefined;
                $scope.showLoading = false;
                $notify.alert("Loading took too long", "There seems to be something wrong with loading");
            }, MAX_LOADING_TIME);
        };

        const pageLoading = () => {
            $scope.showLoading = true;
            startLoadingTimeout();
        };

        const pageSettings = (settingsPage?: string, serverId?: string) => {
            $scope.$broadcast("setting:load", serverId);
            $scope.showLoading = false;
            if (settingsPage) {
                $scope.$broadcast("settings:page", settingsPage, true);
            }
            page = PAGE_SETTINGS;
        };

        const pageServers = () => {
            $scope.showLoading = false;
            $scope.showTorrents = false;
            page = PAGE_SERVERS;
        };

        const pageWelcome = () => {
            $scope.showLoading = false;
            page = PAGE_WELCOME;
        };

        // Preferences can repoint an existing profile while an OS launch event is queued.
        $scope.$on("wipe:torrents", (_event, replacement?: any) => {
            if (!replacement) return;
            activeConnectionId++;
            pendingMagnets.length = 0;
            pendingTorrentFiles.length = 0;
            ($rootScope as any).$activeServer = replacement;
        });

        const connectToServer = (server: any, notifyOnConnect = false) => {
            const previousServer = ($rootScope as any).$activeServer;
            if (previousServer && previousServer.id !== server.id) {
                pendingMagnets.length = 0;
                pendingTorrentFiles.length = 0;
            }
            const connectionId = ++activeConnectionId;
            const isCurrentConnection = () => connectionId === activeConnectionId;

            pageLoading();
            $scope.closePalette();
            $scope.$broadcast("stop:torrents");
            $scope.$broadcast("wipe:torrents");
            ($rootScope as any).$activeServer = server;
            $rootScope.$btclient = null;
            $rootScope.$server = null;
            const serverName = typeof server?.getDisplayName === "function"
                ? server.getDisplayName()
                : (server?.name || server?.ip || "server");
            $scope.statusText = "Connecting to " + serverName;

            server.connect().then(() => {
                if (!isCurrentConnection()) {
                    return;
                }

                $scope.statusText = "Loading Torrents";
                settingsService.updateServer(server);
                if (notifyOnConnect) {
                    $notify.ok("Success!", "Hooray! Welcome to Torrent-Deck");
                }
                pageTorrents(true);
                if (initialLaunchPayloadDelivered) {
                    drainPendingLaunchPayloads();
                    return;
                }
                initialLaunchPayloadPromise ||= electorrent.launch.getPending();
                return initialLaunchPayloadPromise.then((payload: LaunchPayload) => {
                    if (!isCurrentConnection() || initialLaunchPayloadDelivered) {
                        return;
                    }

                    initialLaunchPayloadDelivered = true;
                    queueMagnetLinks(payload.magnets || []);
                    queueTorrentFiles(payload.torrentFiles || []);
                    drainPendingLaunchPayloads();
                });
            }).catch((err: unknown) => {
                console.error(err);
                if (isCurrentConnection()) {
                    pageSettings("connection", server.id);
                }
            }).then(() => {
                $scope.$applyAsync();
            });
        };

        $scope.$on("add:server", () => {
            $scope.$broadcast("stop:torrents");
            ($rootScope as any).$activeServer = null;
            $rootScope.$btclient = null;
            pageWelcome();
            $scope.$applyAsync();
        });

        $scope.$on("connect:server", (event: unknown, server: any, notifyOnConnect?: boolean) => {
            connectToServer(server, notifyOnConnect);
        });

        function loadSettingsOnEntry() {
            if (page === PAGE_SETTINGS) return;
            const focused = document.activeElement;
            settingsReturnFocus = page === PAGE_TORRENTS && focused instanceof HTMLElement && focused.closest("#page-torrents") ? focused : null;
            $scope.$broadcast("setting:load");
        }

        $scope.$on("show:settings", (_event: unknown, section?: string) => {
            if (page === PAGE_WELCOME || page === PAGE_SERVERS) {
                return;
            }
            loadSettingsOnEntry();
            if (section) $scope.$broadcast("settings:page", section);
            page = PAGE_SETTINGS;
            $scope.$applyAsync();
        });

        $scope.$on("show:theme-picker", () => {
            loadSettingsOnEntry();
            $scope.$broadcast("setting:theme-picker");
            page = PAGE_SETTINGS;
            $timeout(() => {
                const picker = document.querySelector<HTMLElement>(".deck-theme-gallery");
                picker?.scrollIntoView({ block: "center" });
                picker?.querySelector<HTMLButtonElement>(".is-selected, button")?.focus({ preventScroll: true });
            });
        });

        $scope.$on("show:servers", () => {
            pageServers();
        });

        $rootScope.$on("hide:loading", () => {
            cancelLoadingTimeout();
            $scope.showLoading = false;
        });

        $scope.$on("show:welcome", () => {
            page = PAGE_WELCOME;
            $scope.$applyAsync();
        });

        $scope.$on("show:torrents", () => {
            const returnTo = page === PAGE_SETTINGS ? settingsReturnFocus : null;
            settingsReturnFocus = null;
            pageTorrents();
            drainPendingLaunchPayloads();
            if (returnTo) $timeout(() => {
                if (page === PAGE_TORRENTS) (returnTo.isConnected && returnTo.getClientRects().length
                    ? returnTo : document.getElementById("torrentTable"))?.focus({ preventScroll: true });
            });
            // Settings saves show a loading overlay while applying changes.
            // A save does not necessarily change the torrent rows, so the
            // repeat-render callback may never run to dismiss that overlay.
            $rootScope.$broadcast("hide:loading");
        });

        $scope.$on("emit:new:settings", (event: unknown, data: unknown) => {
            $scope.$broadcast("new:settings", data);
        });

        $scope.$on("loading", (event: unknown, message: string) => {
            $scope.statusText = message;
            $scope.showLoading = true;
            startLoadingTimeout();
        });

        $scope.showSettings = () => page === PAGE_SETTINGS;
        $scope.showWelcome = () => page === PAGE_WELCOME;
        $scope.showServers = () => page === PAGE_SERVERS;
    }
}
