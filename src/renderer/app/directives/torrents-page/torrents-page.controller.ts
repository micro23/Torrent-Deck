import { readTransferLink } from "@shared/transfer-link";
import type { SpeedRecording } from "@shared/ipc-contract";
import { connectionIdentity } from "@shared/server-address";
import { compactSpeedHistory, historyStorageKey, nearestSpeedPoint, speedPlot, validSpeedSample } from "./speed-history";
import { compileLibraryQuery, searchFields, selectionTotals } from "./library-search";
import Fuse from "fuse.js";
import type { Torrent } from "@renderer/app/bittorrent/abstracttorrent";
import { TorrentUploadOptions } from "@renderer/app/bittorrent/torrentclient";
import { PendingTorrentUploadItem, PendingTorrentUploadList } from "@renderer/app/directives/add-torrent-modal/add-torrent-modal.directive";
import { ModalController } from "@renderer/app/directives/modal/modal.controller";
import { Column, type ColumnProps } from "@renderer/app/services/column";
import type { SortChange } from "@renderer/app/directives/sorting/sorting.controller";
import { matchesLabelFilter } from "@renderer/app/directives/torrent-sidebar/torrent-label-filter";
import { DEFAULT_TABLE_RESIZE_OPTIONS } from "@renderer/app/lib/table-resize-options";
import type { ElectorrentRootScope } from "@renderer/app/types/root-scope";
import type { TorrentActionItem } from "@shared/torrent-actions";
import { prepareQueueMove, queueSelection } from "@shared/queue-position";
import { getOceanTrace, summarizeOceanLibrary } from "./ocean-telemetry";

interface TorrentControllerScope extends angular.IScope {
    pendingTorrentFiles: PendingTorrentUploadList;
    deleteModalref?: ModalController;
    deleteConfirmation?: {
        action: ((torrents: any[]) => Promise<void>) | null;
        removeAction?: ((torrents: any[]) => Promise<void>) | null;
        deleteDataAction?: ((torrents: any[]) => Promise<void>) | null;
        mode?: "confirm" | "remove-options";
        serverId?: string;
        busy?: boolean;
        error?: string;
        label: string;
        torrents: any[];
    };
    speedLimitModalRef?: { open(torrents: any[]): void };
    setRatioModalRef?: { open(torrents: any[]): void };
    setLocationModalRef?: { open(torrents: any[]): void };
    setLabelModalRef?: { open(torrents: any[]): void };
    [key: string]: any;
}

export class TorrentsPageController {
    static $inject = ["$rootScope", "$scope", "$timeout", "$filter", "$q", "$bittorrent", "notificationService", "settingsService"];

    constructor(
        $rootScope: ElectorrentRootScope,
        $scope: TorrentControllerScope,
        $timeout: angular.ITimeoutService,
        $filter: angular.IFilterService,
        $q: angular.IQService,
        $bittorrent: any,
        $notify: any,
        settingsService: any,
    ) {
        const SIDEBAR_STATUSES = ["all", "active", "downloading", "finished", "seeding", "paused", "stopped", "error"];
        const SYNC_LATENCY_SAMPLE_SIZE = 5;
        const MIN_SLOW_LATENCY_MS = 1000;
        const MAX_SLOW_LATENCY_MS = 2000;
        const SLOW_LATENCY_FACTOR = 3;

        let selected: any[] = [];
        let allTorrents: Torrent[] = [];
        let searchCache: { ids: Map<string, string[]>; fields: Map<string, string[]> } | undefined;
        let nameOrder: { descending: boolean; ids: string[]; names: Map<string, string> } | undefined;
        let contextIds: string[] = [];
        let detailsTorrent: any = null;
        let selectionRange: { anchor: string; base: Set<string> } | undefined;
        let timeout: angular.IPromise<void> | undefined;
        let reconnect: angular.IPromise<void> | undefined;
        let pollingGeneration = 0;
        let activeRefresh: angular.IPromise<void> | undefined;
        let queuedFullRefresh: angular.IPromise<void> | undefined;
        let slowSyncTimer: angular.IPromise<void> | undefined;
        let slowConnectionTimer: angular.IPromise<void> | undefined;
        let uploadSession = 0;
        let intakeQueue = Promise.resolve();
        let deferredUploads: Array<{ item: PendingTorrentUploadItem; askUploadOptions: boolean }> = [];

        let settings = settingsService.getAllSettings();
        let refreshRate = settings.refreshRate || 2000;

        $rootScope.$syncConnection = $rootScope.$syncConnection || { state: "normal", responseTimes: [] };

        $scope.settings = settingsService.getAllSettings();
        $scope.connectionLost = false;
        $scope.torrents = {};
        $scope.arrayTorrents = [];
        $scope.statusCounts = {};
        $scope.totalDownloadSpeed = 0;
        $scope.librarySize = 0;
        $scope.libraryReady = false;
        $scope.compactColumnLabels = {
            decodedName: "Name",
            percent: "Done",
            downloadSpeed: "Down",
            uploadSpeed: "Up",
            uploaded: "Sent",
            seedingTime: "Time",
            dateAdded: "Added",
            dateCompleted: "Finished",
            downloadLimit: "↓ Limit",
            uploadLimit: "↑ Limit",
            ratioLimit: "Max ratio",
        };
        $scope.totalUploadSpeed = 0;
        $scope.totalDownloaded = 0;
        $scope.totalUploaded = 0;
        $scope.connectedPeers = 0;
        $scope.sessionStats = {};
        $scope.activeTorrentCount = 0;
        $scope.downloadingTorrentCount = 0;
        $scope.seedingTorrentCount = 0;
        const layoutKey = "electorrent-deck-layout";
        const readStored = (key: string, fallback: any) => {
            try { return JSON.parse(localStorage.getItem(key) || "null") || fallback; } catch { return fallback; }
        };
        const savedLayout = readStored(layoutKey, {});
        $rootScope.deckLayout = {
            stats: savedLayout.stats === "above" ? "above" : "below",
            details: savedLayout.details === "right" ? "right" : "bottom",
        };
        $scope.setDeckPlacement = (key: "stats" | "details", value: string) => {
            $rootScope.deckLayout[key] = value;
            try { localStorage.setItem(layoutKey, JSON.stringify($rootScope.deckLayout)); } catch { /* Storage may be unavailable. */ }
        };
        const compactKey = "torrent-deck.compact-dashboard";
        $rootScope.compactDashboard = readStored(compactKey, false) === true;
        $scope.toggleDashboard = () => {
            $rootScope.compactDashboard = !$rootScope.compactDashboard;
            try { localStorage.setItem(compactKey, JSON.stringify($rootScope.compactDashboard)); } catch { /* Keep this window usable. */ }
            if (!$rootScope.compactDashboard && $rootScope.deckTheme === "darkhand") {
                renderDeckHistory();
                void refreshRecorder();
            }
        };
        $scope.$on("dashboard:toggle", $scope.toggleDashboard);
        const savedMinutes = Number(readStored("electorrent-deck-chart-minutes", 5));
        const chart: { minutes: number; customMinutes?: number } = $scope.deckChart = { minutes: Number.isInteger(savedMinutes) && savedMinutes >= 1 && savedMinutes <= 129600 ? savedMinutes : 5 };
        let historyKey = "";
        let endpoint: string | undefined;
        let pendingHistoryKey: Promise<string>;
        let speedHistory: number[][] = [];
        let lastHistorySave = 0;
        let interrupted = false;
        let recording: SpeedRecording | null = null;
        let nextHistoryRead = 0;
        let historyGeneration = 0;
        let historyReading = false;

        let graph: ReturnType<typeof speedPlot>;
        const sampleTime = new Intl.DateTimeFormat(undefined, {
            month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
        });
        function showSample(index: number) {
            const point = graph?.points[index];
            $scope.inspected = point && {
                index, time: point[0], label: sampleTime.format(point[0]),
                download: point[1], upload: point[2],
                x: 100 * (point[0] - graph.start) / graph.span,
                downY: (110 - point[1] / graph.max * 100) * .8,
                upY: (110 - point[2] / graph.max * 100) * .8,
            };
        }
        $scope.inspectChart = (event?: MouseEvent) => {
            if (!graph?.points.length) return;
            if (!event) {
                showSample($scope.inspected?.index ?? graph.points.length - 1);
                return;
            }
            const rect = (event.currentTarget as Element).getBoundingClientRect();
            showSample(nearestSpeedPoint(graph.points, graph.start + graph.span * (event.clientX - rect.left) / rect.width));
        };
        $scope.chartKey = (event: KeyboardEvent) => {
            if (!graph?.points.length) return;
            const last = graph.points.length - 1;
            const index = $scope.inspected?.index ?? last;
            const keys: Record<string, number> = {
                Home: 0, End: last, ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1,
                PageDown: index - 10, PageUp: index + 10,
            };
            if (event.key === "Escape") (event.currentTarget as HTMLElement).blur();
            else if (Object.prototype.hasOwnProperty.call(keys, event.key)) showSample(Math.min(last, Math.max(0, keys[event.key])));
            else return;
            event.preventDefault();
            event.stopPropagation();
        };

        function resetRecorder() {
            $scope.inspected = undefined;
            historyGeneration++;
            nextHistoryRead = 0;
            historyReading = false;
            recording = null;
            $scope.daemonHistoryStale = false;
        }

        $scope.updateDeckChart = (minutes: number) => {
            if (!Number.isInteger(minutes) || minutes < 1 || minutes > 129600) return;
            chart.minutes = minutes;
            chart.customMinutes = minutes;
            try { localStorage.setItem("electorrent-deck-chart-minutes", JSON.stringify(minutes)); } catch { /* Storage may be unavailable. */ }
            resetRecorder();
            renderDeckHistory();
            void refreshRecorder();
        };
        chart.customMinutes = chart.minutes;
        function saveDeckHistory() {
            if (!historyKey || !speedHistory.length) return;
            try { localStorage.setItem(historyKey, JSON.stringify(speedHistory)); } catch { /* Chart still works in memory. */ }
        }

        function loadDeckHistory(nextKey: string) {
            if (historyKey === nextKey) return;
            saveDeckHistory();
            resetRecorder();
            historyKey = nextKey;
            const saved = readStored(historyKey, []);
            speedHistory = Array.isArray(saved) ? saved.filter(validSpeedSample).sort((a, b) => a[0] - b[0]) : [];
            lastHistorySave = 0;
        }

        function renderDeckHistory() {
            graph = speedPlot(recording?.samples ?? speedHistory, recording?.now ?? Date.now(), chart.minutes, recording?.interval);
            $scope.sampleCount = graph.points.length;
            if ($scope.inspected) showSample(nearestSpeedPoint(graph.points, $scope.inspected.time));
            $scope.deckChartMax = graph.max;
            $scope.deckHistoryPaths = graph.paths;
            $scope.deckChartLabels = graph.labels;
            $scope.usingDaemonHistory = !!recording;
        }

        async function refreshRecorder() {
            const client = $rootScope.$btclient;
            if ($rootScope.compactDashboard || $rootScope.deckTheme !== "darkhand" || !client?.getSpeedHistory || !historyKey ||
                historyReading || Date.now() < nextHistoryRead) return;
            const generation = historyGeneration;
            historyReading = true;
            try {
                const result = await client.getSpeedHistory(chart.minutes);
                if (generation !== historyGeneration) return;
                recording = result;
                $scope.daemonHistoryStale = false;
                nextHistoryRead = Date.now() + (result ? (chart.minutes > 60 ? 60000 : 5000) : 300000);
            } catch {
                if (generation !== historyGeneration) return;
                $scope.daemonHistoryStale = !!recording;
                nextHistoryRead = Date.now() + 15000;
            } finally {
                if (generation === historyGeneration) {
                    historyReading = false;
                    renderDeckHistory();
                    $scope.$evalAsync();
                }
            }
        }

        function recordDeckHistory(key: string) {
            loadDeckHistory(key);
            const now = Date.now();
            let last = speedHistory[speedHistory.length - 1];
            if (last && last[0] > now) {
                speedHistory = speedHistory.filter(row => row[0] <= now);
                last = speedHistory[speedHistory.length - 1];
                interrupted = true;
                lastHistorySave = 0;
            }
            if (!last || interrupted || now - last[0] >= 15000) {
                const stats = $scope.sessionStats;
                const sample = [now, stats.download_rate ?? $scope.totalDownloadSpeed, stats.upload_rate ?? $scope.totalUploadSpeed, interrupted ? 1 : 0];
                if (validSpeedSample(sample)) {
                    speedHistory.push(sample);
                    interrupted = false;
                }
            }
            if (now - lastHistorySave >= 60000) {
                speedHistory = compactSpeedHistory(speedHistory, now);
                saveDeckHistory();
                lastHistorySave = now;
            }
            if (($rootScope.deckTheme === "darkhand" && !$rootScope.compactDashboard) || !$scope.libraryReady) renderDeckHistory();
            void refreshRecorder();
        }
        $scope.downloadChart = "";
        $scope.uploadChart = "";
        const downloadHistory: number[] = [];
        const uploadHistory: number[] = [];
        $scope.oceanLibrary = summarizeOceanLibrary([]);
        $scope.oceanTrace = getOceanTrace([], []);
        $scope.oceanInstrumentsExpanded = false;
        $scope.toggleOceanInstruments = () => {
            $scope.oceanInstrumentsExpanded = !$scope.oceanInstrumentsExpanded;
        };
        $scope.$watch(() => $rootScope.deckTheme, theme => {
            if (theme === "darkhand") {
                renderDeckHistory();
                nextHistoryRead = 0;
                void refreshRecorder();
            }
            if (theme === "ocean") $scope.oceanLibrary = summarizeOceanLibrary(allTorrents);
            if (theme === "forest") refreshForestFeature();
        });
        $scope.libraryHeading = () => ({
            active: "Active now", downloading: "Downloading", seeding: "Seeding", paused: "Paused",
            finished: "Finished", stopped: "Stopped", error: "Failed",
        }[$scope.filters.status as string] || ($rootScope.deckTheme === "sunset" ? "Transfer manifest" : "Torrents"));
        const chartPoints = (samples: number[]) => {
            const values = samples.length ? samples : [0];
            const max = Math.max(1, ...values);
            return values.map((value, index) => `${Math.round(index * 120 / Math.max(values.length - 1, 1))},${Math.round(25 - value / max * 21)}`).join(" ");
        };
        $scope.freeDiskSpace = null;
        $scope.alternativeSpeedLimitsEnabled = false;
        $scope.contextMenu = null;
        $scope.showDragAndDrop = false;
        $scope.labelsDrowdown = null;
        setLabels([]);
        $scope.trackers = [];
        $scope.guiBusy = true;
        $scope.pendingTorrentFiles = [];
        $scope.tableResizeOptions = DEFAULT_TABLE_RESIZE_OPTIONS;
        $scope.uploadAdvancedOptionsKey = "Ctrl";
        $scope.deleteConfirmation = {
            action: null,
            removeAction: null,
            deleteDataAction: null,
            mode: "confirm",
            label: "",
            torrents: [],
        };

        window.electorrent.app.getMeta().then((meta) => {
            $scope.uploadAdvancedOptionsKey = meta.isMacOS ? "⌥" : "Ctrl";
        });

        $scope.filters = {
            status: "all",
            search: "",
        };

        const fuseOptions = {
            tokenize: true,
            matchAllTokens: true,
            findAllMatches: true,
            threshold: 0.15,
            location: 0,
            distance: 100,
            maxPatternLength: 32,
            minMatchCharLength: 1,
            keys: [
                "decodedName",
            ],
        };

        const fuse = new Fuse(allTorrents, fuseOptions);

        const stopListeningForDrop = $rootScope.$on("show:draganddrop", (event: unknown, show: boolean) => {
            $scope.showDragAndDrop = show;
            $scope.$applyAsync();
        });

        $scope.$on("new:settings", (event: unknown, data: any) => {
            refreshRate = data.refreshRate;
            settings = settingsService.getAllSettings();
            $scope.settings = settingsService.getAllSettings();
            if (isServerReady()) void $scope.update(true).catch(() => undefined);
        });

        $scope.debug = () => {
            for (let index = 0; index < selected.length; index += 1) {
                console.info(selected[index]);
            }
            return $q.when();
        };

        $scope.renderDone = () => {
            $scope.guiBusy = false;
            $timeout(() => {
                $rootScope.$broadcast("hide:loading");
            }, 100);
        };

        const isServerReady = () => {
            return !!($rootScope.$btclient && $rootScope.$server?.isConnected);
        };

        const supportsMagnetUploadOptions = () => {
            return Object.values($rootScope.$btclient?.features.uploadOptions || {}).some(Boolean);
        };

        $scope.supportsUploadOptions = supportsMagnetUploadOptions;

        const shouldPromptForUploadOptions = (item: PendingTorrentUploadItem, askUploadOptions: boolean) => {
            const wantsPrompt = settings.alwaysPromptUploadOptions === true || askUploadOptions === true;
            if (!wantsPrompt) {
                return false;
            }

            if (item.type === "link") {
                return supportsMagnetUploadOptions();
            }

            return true;
        };

        const addTorrentMetadata = async (item: PendingTorrentUploadItem) => {
            if (item.type === "link") {
                const link = readTransferLink(item.uri);
                const problem = !link ? "Choose a valid magnet link or an HTTP or HTTPS torrent URL." : link.problem ||
                    (link.v2Only && $rootScope.$btclient?.features.requiresV1Magnet
                        ? "Deluge needs a v1 info-hash in magnet links. Use the .torrent file for this v2 transfer." : undefined);
                if (link) item.uri = link.uri;
                item.metadata = { files: [], announce: [], name: link?.name, infoHash: link?.hash, problem };
                return;
            }
            try {
                item.metadata = await window.electorrent.torrents.parse({ data: item.data });
            } catch (error) {
                // A client without native preview support may accept formats the desktop cannot read.
                console.warn("Could not parse torrent metadata", error);
            }
        };

        const processUploadItem = (item: PendingTorrentUploadItem, askUploadOptions: boolean) => {
            const generation = uploadSession;
            const server = $rootScope.$server;
            const isCurrent = () => generation === uploadSession && server === $rootScope.$server;
            // Preserve selection order across a mixture of native files, links and slow v2 inspections.
            intakeQueue = intakeQueue.then(async () => {
                if (!isCurrent()) return;
                await addTorrentMetadata(item);
                if (!isCurrent()) return;

                const hash = item.metadata?.infoHash;
                if (hash && !item.metadata.problem) {
                    if (item.type === "link" && $rootScope.$btclient?.features.torrentDetails) {
                        const existing = allTorrents.find(torrent => torrent.hash?.toLowerCase() === hash);
                        if (existing && $scope.revealTorrent(existing.id)) return;
                    }
                    if ($scope.pendingTorrentFiles.some(queued => queued.metadata?.infoHash === hash)) {
                        $notify.warning("Torrent already queued", item.metadata.name || hash);
                        return;
                    }
                }
                if (item.metadata?.problem || shouldPromptForUploadOptions(item, askUploadOptions)) {
                    $scope.pendingTorrentFiles.push(item);
                } else {
                    try {
                        if (item.type === "file") {
                            await $scope.uploadTorrent(item.data, item.filename, undefined, item.sourcePath);
                        } else {
                            await $scope.uploadTorrentURL(item.uri);
                        }
                    } catch (error) {
                        if (!isCurrent()) return;
                        item.unconfirmed = true;
                        $scope.pendingTorrentFiles.push(item);
                        $notify.alert("Could not confirm torrent", error instanceof Error ? error.message : String(error));
                    }
                }
            }).catch((error: unknown) => {
                if (isCurrent()) $notify.alert("Could not inspect torrent", error instanceof Error ? error.message : String(error));
            }).finally(() => $scope.$applyAsync());
        };

        const flushDeferredUploads = () => {
            if (!isServerReady() || deferredUploads.length === 0) {
                return;
            }
            const uploads = deferredUploads;
            deferredUploads = [];
            uploads.forEach(({ item, askUploadOptions }) => {
                processUploadItem(item, askUploadOptions);
            });
        };

        $scope.$on("start:torrents", (event: unknown, fullupdate: boolean) => {
            stopTimer();
            pollTorrents(!!fullupdate, pollingGeneration);
            flushDeferredUploads();
        });

        $scope.$on("wipe:torrents", () => {
            if ($scope.deleteConfirmation?.torrents.length) $scope.deleteModalref?.hideModal();
            clearDeleteConfirmation();
            uploadSession++;
            intakeQueue = Promise.resolve();
            deferredUploads = [];
            $scope.pendingTorrentFiles = [];
            saveDeckHistory();
            historyKey = "";
            resetRecorder();
            interrupted = false;
            speedHistory = [];
            renderDeckHistory();
            downloadHistory.length = 0;
            uploadHistory.length = 0;
            $scope.downloadChart = "";
            $scope.uploadChart = "";
            $scope.oceanLibrary = summarizeOceanLibrary([]);
            $scope.oceanTrace = getOceanTrace([], []);
            $scope.sessionStats = {};
            $scope.freeDiskSpace = null;
            $scope.connectionLost = false;
            setSyncConnectionState("normal");
            deselectAll();
            detailsTorrent = null;
            clearAll();
            syncDetailsPanel();
            $scope.filters = {
                status: "all",
            };
            $notify.enableAll();
        });

        $scope.$on("torrents:add", (event: unknown, item: PendingTorrentUploadItem, askUploadOptions: boolean) => {
            if (!isServerReady()) {
                deferredUploads.push({ item, askUploadOptions: !!askUploadOptions });
            } else {
                processUploadItem(item, !!askUploadOptions);
            }
            $scope.$applyAsync();
        });

        $scope.uploadTorrent = async (torrent: Uint8Array, filename: string, options?: TorrentUploadOptions, sourcePath?: string) => {
            try {
                if (!$rootScope.$btclient) throw new Error("Connect to a torrent server before adding a torrent.");
                await $rootScope.$btclient.uploadTorrent(torrent, filename, options, sourcePath);
                await syncAfterTorrentMutation();
            } catch (e) {
                console.error(e);
                throw e;
            }
        };

        $scope.uploadTorrentURL = async (uri: string, options?: TorrentUploadOptions) => {
            try {
                if (!$rootScope.$btclient) throw new Error("Connect to a torrent server before adding a torrent.");
                await $rootScope.$btclient.addTorrentUrl(uri, options);
                await syncAfterTorrentMutation();
            } catch (err) {
                console.error(err);
                throw err;
            }
        };

        $scope.pasteTorrentLink = () => $bittorrent.uploadFromClipboard(true).catch((error: unknown) => {
            $notify.alert("Could not paste a torrent link", String(error));
        });

        $scope.openTorrentFiles = () => {
            const generation = uploadSession;
            window.electorrent.torrents.openFiles(true).then((files) => {
                if (generation !== uploadSession) return;
                files.forEach((file) => {
                    $scope.$broadcast("torrents:add", {
                        ...file,
                        data: new Uint8Array(file.data),
                    }, true);
                });
                $scope.$applyAsync();
            }).catch((err: unknown) => {
                console.error("Could not open torrent files", err);
                $notify.alert("Could not open torrent files", "Select a valid .torrent file and try again");
            });
        };

        $scope.$on("shortcut:add-torrent", () => $scope.openTorrentFiles());
        const pinStorageKey = () => `torrent-deck.pins.${$rootScope.$server?.id}`;
        const sessionPins = new Map<string, string[]>();
        const savedSearches = (): string[] => {
            const key = pinStorageKey();
            const stored = sessionPins.get(key) || readStored(key, []);
            const pins: string[] = Array.isArray(stored) ? stored.filter(value => typeof value === "string" && value.trim()) : [];
            return [...new Set(pins)];
        };
        $scope.$on("shortcut:library", (_event, palette, opening: boolean) => {
            if (opening) {
                $scope.torrentSearch?.query?.$commitViewValue();
                palette.sort = {
                    sortKey: $scope.filters.sort || "dateAdded", descending: $scope.filters.order ?? true,
                    secondary: $scope.filters.secondary || "", secondaryDescending: $scope.filters.secondaryDescending ?? true,
                };
            }
            const query = palette.query.trim();
            const pins = savedSearches();
            const current = $scope.filters.search?.trim();
            palette.pinnable = current && !pins.includes(current) ? current : "";
            const words = query.toLowerCase().split(/\s+/);
            palette.pins = pins.filter(pin => words.every(word => ("pinned searches " + pin.toLowerCase()).includes(word)))
                .map(pin => ({ query: pin, count: searchLibrary(pin).length }));
            const results = query ? searchLibrary(query) : [];
            palette.total = results.length;
            palette.torrents = results.slice(0, 8).map(torrent => ({ id: torrent.id, name: torrent.name || torrent.decodedName }));
        });
        $scope.$on("shortcut:pin", (_event, query: string, remove: boolean) => {
            const pins = savedSearches().filter(pin => pin !== query);
            if (!remove) pins.unshift(query);
            const key = pinStorageKey();
            try {
                if (pins.length) localStorage.setItem(key, JSON.stringify(pins));
                else localStorage.removeItem(key);
                sessionPins.delete(key);
            } catch {
                sessionPins.set(key, pins);
                $notify.warning("Local storage unavailable", "This change to your pinned searches lasts until you close the app.");
            }
        });
        $scope.$on("shortcut:apply-search", (_event, search: string) => {
            $scope.torrentSearch?.query?.$rollbackViewValue();
            Object.assign($scope.filters, { search, status: "all", label: undefined, tracker: undefined });
            $scope.statusCounts = countTorrentsByStatus(allTorrents);
            applyLibraryFilters();
            $timeout(() => document.getElementById("torrentTable")?.focus({ preventScroll: true }));
        });
        $scope.$on("shortcut:open-torrent", (_event, id: string) => $scope.revealTorrent(id));
        $scope.revealTorrent = (id: string) => {
            const torrent = $scope.torrents[id];
            if (!torrent) return false;
            if (!$scope.arrayTorrents.includes(torrent)) {
                $scope.torrentSearch?.query?.$rollbackViewValue();
                Object.assign($scope.filters, { search: "", status: "all", label: undefined, tracker: undefined });
                $scope.statusCounts = countTorrentsByStatus(allTorrents);
                applyLibraryFilters();
            }
            openTorrentDetails(torrent);
            $scope.$broadcast("library:reveal", $scope.arrayTorrents.indexOf(torrent));
            return true;
        };
        $scope.$on("shortcut:refresh-torrents", () => {
            if (isServerReady()) void $scope.update(true).catch(() => undefined);
        });

        $scope.$on("stop:torrents", () => {
            stopTimer();
        });

        const resumeOnline = () => {
            if (reconnect) {
                $timeout.cancel(reconnect);
                startReconnect(0);
            } else if (timeout) {
                $timeout.cancel(timeout);
                timeout = undefined;
                pollTorrents(true, pollingGeneration);
            }
        };
        window.addEventListener("online", resumeOnline);

        $scope.$on("show:settings", () => {
            stopTimer();
        });

        $scope.$on("select:torrents", () => {
            selectAll();
        });

        $scope.$on("remove:torrents", () => {
            remove();
        });

        $scope.$on("remove-and-delete:torrents", () => {
            const deleteAction = findContextActionByRole($rootScope.$btclient?.contextMenu || [], "delete");
            if (deleteAction && selected.length > 0) {
                if (settings.confirmTorrentDeletion !== false) {
                    openDeleteConfirmation(deleteAction.click, deleteAction.label);
                } else {
                    runContextAction(deleteAction.click, selected);
                }
            }
        });

        $scope.$on("torrent-action", (_event: unknown, item: TorrentActionItem) => {
            if (selected.length === 0 && item.requiresTorrentSelection !== false) {
                return;
            }
            const bound = $rootScope.$btclient?.bindContextAction(item);
            if (bound && "click" in bound) {
                $scope.doContextAction(bound.click, bound.label, bound);
            }
        });

        $scope.$on("$destroy", () => {
            window.removeEventListener("online", resumeOnline);
            stopTimer();
            stopListeningForDrop();
            saveDeckHistory();
            resetRecorder();
            void window.electorrent.bittorrent.setSelectedTorrents([]);
        });

        function clearDeleteConfirmation() {
            $scope.deleteConfirmation = {
                action: null,
                removeAction: null,
                deleteDataAction: null,
                mode: "confirm",
                serverId: $rootScope.$server?.id,
                label: "",
                torrents: [],
            };
        }

        function getCurrentDetailsTorrent() {
            return detailsTorrent;
        }
        $scope.isCurrentTorrent = (torrent: any) => torrent === detailsTorrent;

        function syncDetailsPanel() {
            if (detailsTorrent) {
                detailsTorrent = $scope.torrents[detailsTorrent.id] || null;
            }
            $rootScope.$emit("torrentDetails:sync", getCurrentDetailsTorrent(), false);
            syncSelectedTorrents();
        }

        function openTorrentDetails(torrent: any, keepRange = false) {
            const currentTorrent = torrent && $scope.torrents[torrent.id];
            if (!currentTorrent) return;
            if (!keepRange) selectionRange = undefined;
            detailsTorrent = currentTorrent;
            $rootScope.$emit("torrentDetails:open", currentTorrent);
        }

        function syncSelectedTorrents() {
            $scope.selectionTotals = selectionTotals(selected);
            void window.electorrent.bittorrent.setSelectedTorrents(selected.map((torrent) => torrent.id), queueSelection(selected));
        }

        function syncAfterTorrentMutation() {
            return $scope.update(true).catch((err: unknown) => {
                console.error("Torrent sync error", err);
                $notify.alert("Refresh failed", "The torrent list could not be refreshed");
            });
        }

        function openDeleteConfirmation(action: (torrents: any[]) => Promise<void>, label: string, torrents = selected) {
            $scope.deleteConfirmation = {
                action,
                mode: "confirm",
                serverId: $rootScope.$server?.id,
                label,
                torrents: torrents.slice(),
            };
            $scope.deleteModalref?.showModal();
        }

        function findContextActionByRole(items: any[], role: string): any | null {
            for (const item of items) {
                if (item.role === role) {
                    return item;
                }

                const nestedAction = findContextActionByRole(item.menu || [], role);
                if (nestedAction) {
                    return nestedAction;
                }
            }

            return null;
        }

        function getDeleteConfirmationTarget(torrents: any[]) {
            if (torrents.length !== 1) {
                return `${torrents.length} selected torrents`;
            }

            const [torrent] = torrents;
            return `"${torrent.decodedName || torrent.name || "this torrent"}"`;
        }

        $scope.getDeleteConfirmationMessage = () => {
            const label = ($scope.deleteConfirmation?.label || "Delete").toLowerCase();
            const torrents = $scope.deleteConfirmation?.torrents || [];
            if ($scope.deleteConfirmation?.mode === "remove-options") {
                if (!$scope.deleteConfirmation.deleteDataAction) {
                    return `Remove ${getDeleteConfirmationTarget(torrents)} from the client?`;
                }
                return `Choose whether to remove ${getDeleteConfirmationTarget(torrents)} from the client only or remove it with its downloaded files.`;
            }
            return `Are you sure you want to ${label} ${getDeleteConfirmationTarget(torrents)}?`;
        };

        $scope.cancelDelete = () => {
            clearDeleteConfirmation();
        };

        function actionErrorMessage(error: unknown) {
            const message = error && typeof error === "object" && "message" in error ? error.message : null;
            return typeof message === "string" && message.trim()
                ? message
                : "The action could not be performed because the server responded with a faulty reply";
        }

        function runContextAction(action: ((torrents: any[]) => Promise<void>) | undefined, torrents: any[]) {
            if (!action) {
                return $q.resolve();
            }

            return action.call($rootScope.$btclient, torrents)
                .then(() => {
                    return syncAfterTorrentMutation();
                })
                .catch((err: unknown) => {
                    console.error("Context action error", err);
                    $notify.alert("Invalid action", actionErrorMessage(err));
                });
        }

        async function removeConfirmed(action?: (targets: any[]) => Promise<void>) {
            const confirmation = $scope.deleteConfirmation;
            if (!action || !confirmation || confirmation.busy) return;
            confirmation.busy = true;
            confirmation.error = undefined;
            const failures: any[] = [];
            let message = "";
            const client = $rootScope.$btclient;
            const targets = confirmation.torrents;
            try {
                for (let offset = 0; offset < targets.length; offset += 8) {
                    if (confirmation !== $scope.deleteConfirmation) return;
                    if (client !== $rootScope.$btclient || confirmation.serverId !== $rootScope.$server?.id) {
                        confirmation.error = "The active server changed. Reopen the removal on the current server.";
                        return;
                    }
                    const batch = targets.slice(offset, offset + 8);
                    const results = await Promise.all(batch.map(async torrent => {
                        try {
                            await action.call(client, [torrent]);
                            return null;
                        } catch (err) {
                            return actionErrorMessage(err);
                        }
                    }));
                    results.forEach((error, index) => {
                        if (!error) return;
                        message ||= error;
                        failures.push(batch[index]);
                    });
                }
                if (confirmation !== $scope.deleteConfirmation || confirmation.serverId !== $rootScope.$server?.id) return;
                if (failures.length) {
                    confirmation.torrents = failures;
                    confirmation.error = `${targets.length - failures.length} of ${targets.length} removed. ${message}`;
                } else {
                    $scope.deleteModalref?.hideModal();
                }
                await syncAfterTorrentMutation();
            } finally {
                confirmation.busy = false;
                $scope.$evalAsync();
            }
        }

        $scope.confirmDelete = () => {
            void removeConfirmed($scope.deleteConfirmation?.action);
            return false;
        };

        $scope.confirmRemoveSelection = (deleteData: boolean) => {
            const confirmation = $scope.deleteConfirmation;
            return removeConfirmed(deleteData ? confirmation?.deleteDataAction : confirmation?.removeAction);
        };

        $scope.removeSelected = () => {
            if (!selected.length) return $q.resolve();
            const torrentClient = $rootScope.$btclient;
            const configuredDeleteAction = findContextActionByRole(torrentClient?.contextMenu || [], "delete");
            const deleteDataAction = configuredDeleteAction?.deletesLocalData ? configuredDeleteAction : null;
            $scope.deleteConfirmation = {
                action: null,
                removeAction: torrentClient?.deleteTorrents || null,
                deleteDataAction: deleteDataAction?.click || null,
                mode: "remove-options",
                serverId: $rootScope.$server?.id,
                label: "Remove",
                torrents: selected.slice(),
            };
            $scope.deleteModalref?.showModal();
            return $q.resolve();
        };

        function remove() {
            const selectedTorrents = $scope.arrayTorrents.filter(({ selected: isSelected }: { selected: boolean }) => isSelected);
            if (selectedTorrents.length > 1 && settings.confirmTorrentDeletion !== false) return $scope.removeSelected();
            if (selectedTorrents.length === 0) {
                return $q.resolve();
            }
            return $rootScope.$btclient?.deleteTorrents(selectedTorrents)
                .then(() => {
                    return syncAfterTorrentMutation();
                })
                .catch((err: unknown) => {
                    console.error("Remove torrents error", err);
                    $notify.alert("Invalid action", actionErrorMessage(err));
                });
        }

        function selectAll() {
            deselectAll();
            for (let index = 0; index < $scope.arrayTorrents.length; index += 1) {
                const torrent = $scope.arrayTorrents[index];
                torrent.selected = true;
                selected.push(torrent);
            }
            syncDetailsPanel();
            $scope.$applyAsync();
        }

        function startTimer(fullupdate?: boolean) {
            if (reconnect) {
                $timeout.cancel(reconnect);
                reconnect = undefined;
            }
            if (timeout) {
                $timeout.cancel(timeout);
            }
            const generation = pollingGeneration;
            timeout = $timeout(() => {
                timeout = undefined;
                pollTorrents(fullupdate, generation);
            }, refreshRate);
        }

        function pollTorrents(fullupdate: boolean | undefined, generation: number) {
            if (generation !== pollingGeneration) return;
            $scope.update(fullupdate)
                .then(() => {
                    if (generation !== pollingGeneration) return;
                    startTimer();
                    $scope.connectionLost = false;
                    setSyncConnectionState("normal");
                }).catch(() => {
                    if (generation !== pollingGeneration) return;
                    $notify.alert("Connection lost", "Trying to reconnect");
                    $scope.connectionLost = true;
                    setSyncConnectionState("broken");
                    startReconnect();
                });
        }

        function startReconnect(delay = refreshRate) {
            const server = $rootScope.$server;
            if (!server) return;
            const generation = pollingGeneration;
            const isCurrent = () => generation === pollingGeneration && server === $rootScope.$server;
            $notify.disableAll();
            reconnect = $timeout(() => {
                reconnect = undefined;
                if (!isCurrent()) return;
                const reconnectServer = () => {
                    if (!isCurrent()) return $q.resolve();
                    return server.connect().then(() => {
                        if (isCurrent()) return $scope.update(true);
                    });
                };
                // The previous request can fail while the Web session is still valid.
                const recovery = isServerReady() ? $scope.update(true).catch(reconnectServer) : reconnectServer();
                recovery.then(() => {
                        if (!isCurrent()) return;
                        flushDeferredUploads();
                        $notify.enableAll();
                        $notify.ok("Reconnected", "The connection has been reestablished");
                        $scope.connectionLost = false;
                        setSyncConnectionState("normal");
                        startTimer(true);
                    }).catch((err: unknown) => {
                        if (!isCurrent()) return;
                        startReconnect();
                        console.error(err);
                    });
            }, delay);
        }

        function clearAll() {
            allTorrents = [];
            $scope.forestFeatured = undefined;
            searchCache = undefined;
            nameOrder = undefined;
            contextIds = [];
            $scope.contextMenu?.hide?.();
            $scope.torrents = {};
            $scope.arrayTorrents = [];
            $scope.librarySize = 0;
            $scope.libraryReady = false;
            $scope.statusCounts = {};
            setLabels([]);
            if ($rootScope.$server?.id) {
                $rootScope.currentLabelsByServer = $rootScope.currentLabelsByServer || {};
                $rootScope.currentLabelsByServer[$rootScope.$server.id] = $scope.labels;
            }
            $scope.trackers = [];
        }

        function setLabels(labels: string[]) {
            $rootScope.labels = labels;
            $scope.labels = labels;
        }

        function stopTimer() {
            pollingGeneration++;
            activeRefresh = undefined;
            queuedFullRefresh = undefined;
            if (timeout) {
                $timeout.cancel(timeout);
                timeout = undefined;
            }
            if (reconnect) {
                $timeout.cancel(reconnect);
                reconnect = undefined;
            }
            cancelSlowSyncTimer();
        }

        function cancelSlowSyncRequestTimer() {
            if (slowSyncTimer) {
                $timeout.cancel(slowSyncTimer);
                slowSyncTimer = undefined;
            }
        }

        function cancelSlowSyncTimer() {
            cancelSlowSyncRequestTimer();
            if (slowConnectionTimer) {
                $timeout.cancel(slowConnectionTimer);
                slowConnectionTimer = undefined;
            }
        }

        function getSyncConnectionStatus() {
            $rootScope.$syncConnection = $rootScope.$syncConnection || { state: "normal", responseTimes: [] };
            return $rootScope.$syncConnection;
        }

        function setSyncConnectionState(state: "normal" | "slow" | "broken", lastResponseTime?: number, slowThreshold?: number) {
            const status = getSyncConnectionStatus();
            status.state = state;
            if (typeof lastResponseTime === "number") {
                status.lastResponseTime = lastResponseTime;
            }
            if (typeof slowThreshold === "number") {
                status.slowThreshold = slowThreshold;
            }
            $rootScope.$applyAsync();
        }

        function scheduleSlowConnectionTimer(serverId?: string | number) {
            if (slowConnectionTimer) {
                $timeout.cancel(slowConnectionTimer);
            }
            const slowThreshold = getSlowSyncThreshold();
            slowConnectionTimer = $timeout(() => {
                if (!$scope.connectionLost && serverId === $rootScope.$server?.id) {
                    setSyncConnectionState("slow", undefined, slowThreshold);
                }
            }, refreshRate + slowThreshold);
        }

        function getSlowSyncThreshold() {
            const responseTimes = getSyncConnectionStatus().responseTimes;
            if (!responseTimes.length) {
                return MIN_SLOW_LATENCY_MS;
            }

            const sortedResponseTimes = responseTimes.slice().sort((left, right) => left - right);
            const medianResponseTime = sortedResponseTimes[Math.floor(sortedResponseTimes.length / 2)];
            return Math.min(MAX_SLOW_LATENCY_MS, Math.max(MIN_SLOW_LATENCY_MS, medianResponseTime * SLOW_LATENCY_FACTOR));
        }

        function trackSyncRequestLatency(startedAt: number, serverId?: string | number) {
            if (serverId !== $rootScope.$server?.id) {
                return;
            }

            const responseTime = Math.round(window.performance.now() - startedAt);
            if (slowConnectionTimer) {
                $timeout.cancel(slowConnectionTimer);
                slowConnectionTimer = undefined;
            }
            const status = getSyncConnectionStatus();
            status.responseTimes.push(responseTime);
            if (status.responseTimes.length > SYNC_LATENCY_SAMPLE_SIZE) {
                status.responseTimes.splice(0, status.responseTimes.length - SYNC_LATENCY_SAMPLE_SIZE);
            }
            setSyncConnectionState("normal", responseTime, getSlowSyncThreshold());
            scheduleSlowConnectionTimer(serverId);
        }

        function applyLibraryFilters() {
            selectionRange = undefined;
            $scope.$broadcast("library:reset-scroll");
            refreshTorrents();
            if (detailsTorrent && !$scope.arrayTorrents.includes(detailsTorrent)) detailsTorrent = null;
            syncDetailsPanel();
        }

        $scope.filterByStatus = (status: string) => {
            $scope.filters.status = status;
            applyLibraryFilters();
        };

        $scope.filterBySearch = applyLibraryFilters;

        $scope.filterByLabel = (label?: string) => {
            $scope.filters.label = label;
            $scope.statusCounts = countTorrentsByStatus(allTorrents);
            applyLibraryFilters();
        };

        $scope.filterByTracker = (tracker?: string) => {
            $scope.filters.tracker = tracker;
            $scope.statusCounts = countTorrentsByStatus(allTorrents);
            applyLibraryFilters();
        };

        $scope.hasLibraryFilters = () => Boolean($scope.filters.search || $scope.filters.label || $scope.filters.tracker || $scope.filters.status !== "all");
        $scope.clearLibraryFilters = () => {
            $scope.torrentSearch.query.$rollbackViewValue();
            Object.assign($scope.filters, { search: "", status: "all", label: undefined, tracker: undefined });
            $scope.statusCounts = countTorrentsByStatus(allTorrents);
            applyLibraryFilters();
            $rootScope.$broadcast("search:torrent");
        };

        $scope.showContextMenu = (event: Event, torrent: any) => {
            const contextActionTorrents = torrent.selected ? selected.slice() : [torrent];
            contextIds = contextActionTorrents.map(item => item.id);
            $scope.contextMenu.show(event, contextActionTorrents);
        };

        $scope.openTorrentDetails = (torrent: any) => {
            openTorrentDetails(torrent);
        };
        $scope.openDetailsFromButton = (event: MouseEvent, torrent: any) => {
            event.stopPropagation();
            $scope.setSelected(event, torrent);
        };

        $scope.noneSelected = () => {
            return selected.length === 0;
        };
        $scope.selectedCount = () => selected.length;
        $scope.allResultsSelected = () => selected.length > 0 && selected.length === $scope.arrayTorrents.length;
        $scope.toggleResultSelection = (event: MouseEvent) => {
            event.stopPropagation();
            if ($scope.allResultsSelected()) {
                deselectAll();
                syncDetailsPanel();
            } else {
                selectAll();
            }
        };

        function toggleSelect(target: any) {
            selectionRange = undefined;
            const torrent = $scope.torrents[target.id];
            if (!torrent.selected) {
                selected.push(torrent);
            } else {
                selected = selected.filter((item) => {
                    return item.id !== torrent.id;
                });
            }
            torrent.selected = !torrent.selected;
            syncDetailsPanel();
        }

        function deselectAll() {
            selectionRange = undefined;
            for (let index = 0; index < selected.length; index += 1) {
                selected[index].selected = false;
            }
            selected = [];
        }

        $scope.setSelected = (event: MouseEvent, torrent: any) => {
            openTorrentDetails(torrent);

            (event.currentTarget as HTMLElement).closest("table")?.focus({ preventScroll: true });
        };

        $scope.toggleTerminalSelection = (event: MouseEvent, torrent: any) => {
            event.stopPropagation();
            toggleSelect(torrent);
            (event.currentTarget as HTMLElement).closest("table")?.focus({ preventScroll: true });
        };

        $scope.navigateFromSearch = (event: KeyboardEvent) => {
            if (event.key !== "ArrowDown" || event.isComposing) return;
            // Flush the debounced input before deciding which result receives focus.
            $scope.torrentSearch.query.$commitViewValue();
            const target = $scope.arrayTorrents[0];
            if (!target) return;
            event.preventDefault();
            document.getElementById("torrentTable")?.focus({ preventScroll: true });
            openTorrentDetails(target);
            $scope.$broadcast("library:reveal", 0);
        };

        $scope.navigateSelection = (event: KeyboardEvent) => {
            if (event.target === event.currentTarget && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
                event.preventDefault();
                selectAll();
                return;
            }
            if (event.target === event.currentTarget && event.key === "Escape" && selected.length) {
                event.preventDefault();
                event.stopPropagation();
                deselectAll();
                syncSelectedTorrents();
                return;
            }
            const boundary = event.key === "Home" || event.key === "End";
            if (event.target !== event.currentTarget || (!boundary && event.key !== "ArrowUp" && event.key !== "ArrowDown") || $scope.arrayTorrents.length === 0) {
                return;
            }

            event.preventDefault();
            const direction = event.key === "ArrowUp" ? -1 : 1;
            const torrents = $scope.arrayTorrents;
            let currentIndex = torrents.indexOf(detailsTorrent);
            if (!selectionRange && event.shiftKey && selected.length && !detailsTorrent?.selected) {
                currentIndex = direction < 0 ? torrents.findIndex((torrent: any) => torrent.selected)
                    : torrents.findLastIndex((torrent: any) => torrent.selected);
            }
            if (currentIndex < 0 && direction < 0) currentIndex = torrents.length;
            const lastIndex = torrents.length - 1;
            const targetIndex = boundary ? (event.key === "Home" ? 0 : lastIndex) : Math.max(0, Math.min(currentIndex + direction, lastIndex));
            const target = $scope.arrayTorrents[targetIndex];

            if (event.shiftKey) {
                let anchor = selectionRange ? torrents.findIndex((row: Torrent) => row.id === selectionRange.anchor) : -1;
                if (anchor < 0) {
                    anchor = torrents[currentIndex] ? currentIndex : targetIndex;
                    selectionRange = { anchor: torrents[anchor].id, base: new Set(selected.map(row => row.id)) };
                }
                const first = Math.min(anchor, targetIndex);
                const last = Math.max(anchor, targetIndex);
                selected = torrents.filter((row: Torrent, index: number) => {
                    row.selected = (index >= first && index <= last) || selectionRange.base.has(row.id);
                    return row.selected;
                });
                syncSelectedTorrents();
            }
            openTorrentDetails(target, event.shiftKey);
            $scope.$broadcast("library:reveal", targetIndex);
        };

        $scope.doAction = (action: any, name: string, data: any, ...args: any[]) => {
            return action.call($rootScope.$btclient, selected, data, ...args)
                .then(() => {
                    return syncAfterTorrentMutation();
                })
                .catch((err: unknown) => {
                    console.error("Action error", err);
                    $notify.alert("Invalid action", actionErrorMessage(err));
                });
        };

        $scope.doAllAction = (role: string) => {
            const client = $rootScope.$btclient;
            const item = client.actionHeader.find((action: any) => action.role === role);
            if (!item || item.type !== "button" || !$scope.arrayTorrents.length) return;
            return item.click.call(client, $scope.arrayTorrents.slice())
                .then(() => syncAfterTorrentMutation())
                .catch((err: unknown) => {
                    console.error("Session action error", err);
                    $notify.alert("Invalid action", actionErrorMessage(err));
                });
        };

        $scope.syncAfterTorrentMutation = () => {
            return syncAfterTorrentMutation();
        };

        $scope.setAlternativeSpeedLimitsMode = (enabled: boolean) => {
            return $rootScope.$btclient.setAlternativeSpeedLimitsMode(enabled)
                .then(() => syncAfterTorrentMutation())
                .catch((err: unknown) => {
                    console.error("Alternative speed limits error", err);
                    $notify.alert("Invalid action", "The alternative rate limits mode could not be changed");
                });
        };

        $scope.doContextAction = (action: any, label: string, item: any, contextTorrents?: any[]) => {
            const actionTorrents = contextTorrents ? contextTorrents.map(item => $scope.torrents[item.id]) : selected;
            if (contextTorrents && actionTorrents.some(item => !item || !$scope.arrayTorrents.includes(item))) return $q.resolve();
            if (item?.role === "details") {
                openTorrentDetails(actionTorrents[0] || detailsTorrent || selected[0]);
                return $q.resolve();
            }
            if (item?.role === "set-location") {
                if (actionTorrents.length >= 1) {
                    $scope.setLocationModalRef?.open(actionTorrents.slice());
                }
                return $q.resolve();
            }
            if (item?.role === "set-label") {
                if (actionTorrents.length >= 1) {
                    $scope.setLabelModalRef?.open(actionTorrents.slice());
                }
                return $q.resolve();
            }
            if (item?.role === "set-speed-limits") {
                if (actionTorrents.length >= 1) {
                    $scope.speedLimitModalRef?.open(actionTorrents.slice());
                }
                return $q.resolve();
            }
            if (item?.role === "set-ratio") {
                if (actionTorrents.length >= 1) {
                    $scope.setRatioModalRef?.open(actionTorrents.slice());
                }
                return $q.resolve();
            }
            if ((item?.role === "delete" || item?.role === "remove" && actionTorrents.length > 1) && settings.confirmTorrentDeletion !== false) {
                openDeleteConfirmation(action, label, actionTorrents);
                return $q.resolve();
            }
            if (item?.queueDirection) {
                const move = prepareQueueMove(item.queueDirection, actionTorrents);
                if (move.disabledReason) {
                    $notify.warning("Queue", move.disabledReason);
                    return $q.resolve();
                }
                const generation = pollingGeneration;
                const client = $rootScope.$btclient;
                const current = () => generation === pollingGeneration && $rootScope.$btclient === client;
                return action.call(client, actionTorrents).then(() => {
                    if (!current()) return;
                    // A null RPC result doesn't guarantee a move. Use the same
                    // full refresh as other mutations, even for a large selection.
                    return $scope.update(true).then(() => {
                        if (current()) $notify.ok("Queue", move.describeResult($scope.torrents));
                    }, () => {
                        if (current()) $notify.warning("Queue", "Request sent. Could not check the new position.");
                    });
                }, (err: unknown) => {
                    if (current()) $notify.alert("Queue", actionErrorMessage(err));
                });
            }
            return runContextAction(action, actionTorrents);
        };

        $scope.changeSorting = ({ sortKey, descending, secondary, secondaryDescending }: SortChange) => {
            selectionRange = undefined;
            $scope.$broadcast("library:reset-scroll");
            Object.assign($scope.filters, { sort: sortKey, order: descending, secondary, secondaryDescending });
            refreshTorrents();
        };

        function torrentSorter() {
            const { sort, order, secondary, secondaryDescending } = $scope.filters;
            const columns = $rootScope.$server?.columns;
            const primary = columns?.find(column => column.attribute === sort) || columns?.find(column => column.attribute === "dateAdded");
            const next = secondary ? columns?.find(column => column.attribute === secondary) : undefined;
            if (!primary) return () => 0;
            const compare = (column: ColumnProps, descending: boolean) => {
                const { attribute, sort } = column;
                const reverse = (sort === Column.ALPHABETICAL || sort === Column.NATURAL_NUMBER_ASC) === descending;
                const missing = (value: unknown) => value == null || Number.isNaN(value) ||
                    (typeof value === "number" && (value < 0 || (!value && (attribute === "eta" || attribute === "torrentQueueOrder"))));
                return (a: any, b: any) => {
                    const left = attribute === "statusMessage" ? a.manualStatusText?.() || a[attribute] : a[attribute];
                    const right = attribute === "statusMessage" ? b.manualStatusText?.() || b[attribute] : b[attribute];
                    const absent = Number(missing(left)) - Number(missing(right));
                    if (absent || left === right) return absent;
                    return sort(left, right) * (reverse ? -1 : 1);
                };
            };
            const first = compare(primary, order ?? true);
            const second = next && compare(next, secondaryDescending);
            return (a: Torrent, b: Torrent) => {
                const result = first(a, b) || second?.(a, b);
                if (result || primary.attribute !== "percent") return result || 0;
                return Column.ALPHABETICAL(a.statusText?.(), b.statusText?.()) ||
                    Column.ALPHABETICAL(a.decodedName || a.name, b.decodedName || b.name);
            };
        }

        function statusFilter(torrent: any, status: string) {
            switch (status) {
                case "all": return true;
                case "active": return torrent.isStatusDownloading() || torrent.isStatusSeeding() || torrent.isStatusQueued();
                case "finished": return torrent.isStatusCompleted();
                case "downloading": return torrent.isStatusDownloading();
                case "paused": return torrent.isStatusPaused();
                case "queued": return torrent.isStatusQueued();
                case "seeding": return torrent.isStatusSeeding();
                case "error": return torrent.isStatusError();
                case "stopped": return torrent.isStatusStopped();
                default: return false;
            }
        }

        function trackerFilter(filterTracker: string) {
            return function filterTrackerFn(torrent: any) {
                return torrent.trackers && torrent.trackers.some((tracker: string) => {
                    return tracker && tracker.includes(filterTracker);
                });
            };
        }

        function torrentFilter(status?: string, label?: string, tracker?: string) {
            const filterStatus = status || $scope.filters.status;
            const filterLabel = label || $scope.filters.label;
            const filterTracker = tracker || $scope.filters.tracker;
            const filters: Array<(torrent: any) => boolean> = [];

            if (filterStatus) {
                filters.push((torrent) => statusFilter(torrent, filterStatus));
            }

            if (filterLabel) {
                filters.push((torrent) => matchesLabelFilter(torrent.label, filterLabel));
            }

            if (filterTracker) {
                filters.push(trackerFilter(filterTracker));
            }

            return function torrentFilterFn(torrent: any) {
                return filters.every((filter) => {
                    return filter(torrent);
                });
            };
        }

        function searchLibrary(query?: string) {
            if (!query?.trim()) return allTorrents;
            const predicate = compileLibraryQuery(query);
            if (predicate) return allTorrents.filter(predicate);

            if (!searchCache) {
                searchCache = { fields: new Map(allTorrents.map(t => [t.id, searchFields(t)])), ids: new Map() };
            }
            const cached = searchCache.ids.get(query);
            if (cached) return cached.map(id => $scope.torrents[id]);
            const terms = query.normalize("NFC").toLowerCase().trim().split(/\s+/);
            fuse.setCollection(allTorrents);
            const ids = new Set(fuse.search(query).map(torrent => torrent.id));
            for (const [id, values] of searchCache.fields) {
                if (ids.has(id)) continue;
                const text = values.join(" ").normalize("NFC").toLowerCase();
                if (terms.every(term => text.includes(term))) ids.add(id);
            }
            // Keep a small cache of recently used text searches and pin previews.
            if (searchCache.ids.size >= 16) searchCache.ids.delete(searchCache.ids.keys().next().value);
            searchCache.ids.set(query, [...ids]);
            return [...ids].map(id => $scope.torrents[id]);
        }

        function refreshForestFeature() {
            let latest: Torrent | undefined;
            let downloading: Torrent | undefined;
            for (const torrent of allTorrents) {
                if (!latest || (torrent.dateAdded || 0) > (latest.dateAdded || 0)) latest = torrent;
                if (torrent.isStatusDownloading() && (!downloading || (torrent.downloadSpeed || 0) > (downloading.downloadSpeed || 0))) {
                    downloading = torrent;
                }
            }
            $scope.forestFeatured = downloading || latest;
        }

        function countTorrentsByStatus(allTorrents: any[]) {
            const filterLabel = $scope.filters.label;
            const filterTracker = $scope.filters.tracker;
            const matchesTracker = filterTracker ? trackerFilter(filterTracker) : null;
            const counts: Record<string, number> = {};
            SIDEBAR_STATUSES.forEach((status) => {
                counts[status] = 0;
            });

            allTorrents.forEach((torrent) => {
                if (!matchesLabelFilter(torrent.label, filterLabel) || (matchesTracker && !matchesTracker(torrent))) {
                    return;
                }
                SIDEBAR_STATUSES.forEach((status) => {
                    if (statusFilter(torrent, status)) {
                        counts[status] += 1;
                    }
                });
            });

            return counts;
        }

        function refreshTorrents() {
            let torrents = searchLibrary($scope.filters.search).filter(torrentFilter());
            if ($scope.filters.sort === "decodedName" && !$scope.filters.secondary) {
                if (!nameOrder || nameOrder.descending !== $scope.filters.order) {
                    const sorted = [...allTorrents].sort(torrentSorter());
                    nameOrder = { descending: $scope.filters.order, ids: sorted.map(item => item.id),
                        names: new Map(sorted.map(item => [item.id, item.decodedName])) };
                }
                const visible = new Set(torrents.map(item => item.id));
                torrents = nameOrder.ids.filter(id => visible.has(id)).map(id => $scope.torrents[id]);
            } else {
                torrents.sort(torrentSorter());
            }
            if (contextIds.length) {
                const visible = new Set(torrents.map(item => item.id));
                if (contextIds.some(id => !visible.has(id))) {
                    $scope.contextMenu?.hide();
                    contextIds = [];
                }
            }
            const previous = $scope.arrayTorrents;
            if (torrents.length !== previous.length || torrents.some((item, index) => previous[index] !== item)) {
                $scope.arrayTorrents = torrents;
            }
            if (selected.length > 0) {
                const visibleIds = new Set(torrents.map(torrent => torrent.id));
                selected = selected.filter(torrent => {
                    if (visibleIds.has(torrent.id)) return true;
                    torrent.selected = false;
                    return false;
                });
            }
        }

        function refreshLibraryData() {
            allTorrents = Object.values($scope.torrents);
            $scope.librarySize = allTorrents.length;
            $scope.statusCounts = countTorrentsByStatus(allTorrents);
            let downloadSpeed = 0, uploadSpeed = 0, downloaded = 0, uploaded = 0, peers = 0;
            let downloading = 0, seeding = 0, active = 0;
            let searchChanged = searchCache?.fields.size !== allTorrents.length;
            if (nameOrder && nameOrder.ids.length !== allTorrents.length) nameOrder = undefined;
            for (const torrent of allTorrents) {
                if (searchCache && !searchChanged) {
                    const values = searchCache.fields.get(torrent.id);
                    searchChanged = !values || searchFields(torrent).some((value, index) => values[index] !== value);
                }
                if (nameOrder && (!nameOrder.names.has(torrent.id) || nameOrder.names.get(torrent.id) !== torrent.decodedName)) nameOrder = undefined;
                downloadSpeed += torrent.downloadSpeed || 0;
                uploadSpeed += torrent.uploadSpeed || 0;
                downloaded += torrent.downloaded || 0;
                uploaded += torrent.uploaded || 0;
                peers += torrent.peersConnected || 0;
                const isDownloading = torrent.isStatusDownloading();
                const isSeeding = torrent.isStatusSeeding();
                if (isDownloading) downloading++;
                if (isSeeding) seeding++;
                if (isDownloading || isSeeding) active++;
            }
            if (searchChanged) searchCache = undefined;
            Object.assign($scope, {
                totalDownloadSpeed: downloadSpeed, totalUploadSpeed: uploadSpeed,
                totalDownloaded: downloaded, totalUploaded: uploaded, connectedPeers: peers,
                downloadingTorrentCount: downloading, seedingTorrentCount: seeding, activeTorrentCount: active,
            });
            if ($rootScope.deckTheme === "ocean") $scope.oceanLibrary = summarizeOceanLibrary(allTorrents);
            if ($rootScope.deckTheme === "forest") refreshForestFeature();
            refreshTorrents();
            if ($scope.commandPaletteOpen) $scope.$emit("library:updated");
        }

        function sampleTelemetry() {
            const stats = $scope.sessionStats;
            const append = (history: number[], rate: unknown) => {
                if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0) return;
                history.push(rate);
                if (history.length > 14) history.shift();
            };
            append(downloadHistory, stats.download_rate ?? $scope.totalDownloadSpeed);
            append(uploadHistory, stats.upload_rate ?? $scope.totalUploadSpeed);
            $scope.downloadChart = chartPoints(downloadHistory);
            $scope.uploadChart = chartPoints(uploadHistory);
            $scope.oceanTrace = getOceanTrace(downloadHistory, uploadHistory);
            const connections = stats.num_connections ?? $scope.connectedPeers;
            const maximum = stats.max_num_connections;
            $scope.oceanConnectionFill = Number.isFinite(maximum) && maximum > 0
                ? Math.max(0, Math.min(100, connections / maximum * 100)) : null;
        }

        function reassignSelected() {
            const newSelected: any[] = [];
            selected.forEach((torrent) => {
                const delegate = $scope.torrents[torrent.id];
                if (delegate) {
                    delegate.selected = true;
                    newSelected.push(delegate);
                }
            });
            selected = newSelected;
            if (detailsTorrent) {
                detailsTorrent = $scope.torrents[detailsTorrent.id] || null;
            }
        }

        function clearDeletedSelections(deletedIds: string[]) {
            const deletedIdSet = new Set(deletedIds);

            selected = selected.filter((torrent) => {
                if (deletedIdSet.has(torrent.id)) {
                    torrent.selected = false;
                    return false;
                }

                return true;
            });

            if (detailsTorrent && deletedIdSet.has(detailsTorrent.id)) {
                detailsTorrent = null;
            }
        }

        $scope.update = (fullupdate?: boolean) => {
            if (activeRefresh) {
                if (!fullupdate) return queuedFullRefresh || activeRefresh;
                if (!queuedFullRefresh) {
                    const generation = pollingGeneration;
                    const serverId = $rootScope.$server?.id;
                    const refreshAfterPending = () => {
                        if (generation !== pollingGeneration || serverId !== $rootScope.$server?.id) return;
                        queuedFullRefresh = undefined;
                        return $scope.update(true);
                    };
                    queuedFullRefresh = activeRefresh.then(refreshAfterPending, refreshAfterPending);
                }
                return queuedFullRefresh;
            }
            const refresh = fetchSnapshot(!!fullupdate).finally(() => {
                if (activeRefresh === refresh) activeRefresh = undefined;
            });
            activeRefresh = refresh;
            return refresh;
        };

        function fetchSnapshot(fullupdate: boolean): angular.IPromise<void> {
            const generation = pollingGeneration;
            const serverId = $rootScope.$server?.id;
            const request = $rootScope.$btclient?.torrents(!!fullupdate);
            if (!request) return $q.resolve();
            const identity = connectionIdentity($rootScope.$server);
            if (identity !== endpoint) {
                endpoint = identity;
                pendingHistoryKey = historyStorageKey(serverId || "default", identity, localStorage);
            }
            const isCurrent = () => generation === pollingGeneration && serverId === $rootScope.$server?.id;
            const startedAt = window.performance.now();
            const slowThreshold = getSlowSyncThreshold();
            cancelSlowSyncRequestTimer();
            slowSyncTimer = $timeout(() => {
                if (!$scope.connectionLost && isCurrent()) {
                    setSyncConnectionState("slow", undefined, slowThreshold);
                }
            }, slowThreshold);

            // IPC returns native promises. Bring snapshot processing into Angular's
            // digest so new rows render without a click, timer, or window reload.
            return $q((resolve, reject) => {
                Promise.all([request, pendingHistoryKey]).then(resolve, reject);
            }).then(([torrents, key]: [any, string]) => {
                if (!isCurrent()) return;
                cancelSlowSyncRequestTimer();
                trackSyncRequestLatency(startedAt, serverId);
                $scope.sessionStats = torrents.sessionStats || {};
                if (torrents.dirty || torrents.all?.length || torrents.deleted?.length || torrents.changed?.length) {
                    const currentIndex = detailsTorrent ? $scope.arrayTorrents.indexOf(detailsTorrent) : -1;
                    newTorrents(torrents);
                    deleteTorrents(torrents);
                    changeTorrents(torrents);
                    refreshLibraryData();
                    if (currentIndex >= 0 && !$scope.arrayTorrents.includes(detailsTorrent)) {
                        selectionRange = undefined;
                        const nextIndex = Math.min(currentIndex, $scope.arrayTorrents.length - 1);
                        detailsTorrent = $scope.arrayTorrents[nextIndex] || null;
                        if (detailsTorrent && document.activeElement?.id === "torrentTable") $scope.$broadcast("library:reveal", nextIndex);
                    }
                }
                recordDeckHistory(key);
                sampleTelemetry();
                updateLabels(torrents);
                updateTrackers(torrents);
                if ($rootScope.$btclient?.features?.freeDiskSpace && Object.prototype.hasOwnProperty.call(torrents, "freeDiskSpace")) {
                    $scope.freeDiskSpace = torrents.freeDiskSpace ?? null;
                }
                if (Object.prototype.hasOwnProperty.call(torrents, "alternativeSpeedLimitsEnabled")) {
                    $scope.alternativeSpeedLimitsEnabled = torrents.alternativeSpeedLimitsEnabled === true;
                }
            }).then(() => {
                if (!isCurrent()) return;
                syncDetailsPanel();
                // Release the loading overlay even when the library is empty.
                if (!$scope.libraryReady) {
                    $scope.libraryReady = true;
                    $scope.renderDone();
                }
            }).catch((err: unknown) => {
                if (!isCurrent()) return;
                cancelSlowSyncTimer();
                interrupted = true;
                setSyncConnectionState("broken");
                $scope.renderDone();
                return $q.reject(err);
            });
        }

        function checkNotification(oldTorrent: any, updatedTorrent: any) {
            if (!oldTorrent || !updatedTorrent) {
                return;
            }
            if (updatedTorrent.percent === 1000 && oldTorrent.percent < 1000) {
                if (settings.ui.notifications === true) {
                    $notify.torrentComplete(oldTorrent);
                }
            }
        }

        function newTorrents(torrents: any) {
            if ((torrents.all && torrents.all.length > 0) || torrents.dirty === true) {
                const torrentMap: Record<string, any> = {};
                for (let index = 0; index < torrents.all.length; index += 1) {
                    const torrent = torrents.all[index];
                    torrentMap[torrent.id] = torrent;
                    const oldTorrent = $scope.torrents[torrent.id];
                    checkNotification(oldTorrent, torrent);
                }
                $scope.torrents = torrentMap;
                reassignSelected();
            }
        }

        function deleteTorrents(torrents: any) {
            if (torrents.deleted && torrents.deleted.length > 0) {
                clearDeletedSelections(torrents.deleted);
                for (let index = 0; index < torrents.deleted.length; index += 1) {
                    delete $scope.torrents[torrents.deleted[index]];
                }
            }
        }

        function changeTorrents(torrents: any) {
            if (torrents.changed && torrents.changed.length > 0) {
                for (let index = 0; index < torrents.changed.length; index += 1) {
                    const torrent = torrents.changed[index];
                    const existing = $scope.torrents[torrent.id];
                    checkNotification(existing, torrent);

                    if (existing) {
                        existing.update(torrent);
                    } else {
                        $scope.torrents[torrent.id] = torrent;
                    }
                }
            }
        }

        function updateLabels(torrents: any) {
            if (torrents.labels && torrents.labels.length > 0) {
                torrents.labels.forEach((label: string) => {
                    if (!$scope.labels.includes(label)) {
                        $scope.labels.push(label);
                    }
                });
            }

            if ($rootScope.$server?.id) {
                $rootScope.currentLabelsByServer = $rootScope.currentLabelsByServer || {};
                $rootScope.currentLabelsByServer[$rootScope.$server.id] = $scope.labels;
            }
        }

        function updateTrackers(torrents: any) {
            if (Array.isArray(torrents.trackers)) {
                $scope.trackers = torrents.trackers;
            }
        }
    }
}
