import { IFilterService, IScope } from "angular";
import { TorrentDetailsInfoField, TorrentDetailsInfoSection } from "@renderer/app/bittorrent/torrentclient";
import type { ElectorrentRootScope } from "@renderer/app/types/root-scope";

export interface TorrentDetailsInfoTabScope extends IScope {
  torrent: any;
  refresh: number;
  sections: TorrentDetailsInfoSection[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
}

export class TorrentDetailsInfoTabController {
  static $inject = ["$scope", "$rootScope", "$filter"];

  private requestId = 0;
  private torrentId?: string;
  private serverId?: string;
  saving = false;
  optionError = "";

  constructor(
    public scope: TorrentDetailsInfoTabScope,
    private rootScope: ElectorrentRootScope,
    private $filter: IFilterService,
  ) {
    this.scope.sections = [];
    this.scope.loading = false;
    this.scope.loaded = false;
    this.scope.error = null;
    this.scope.$watchGroup(
      [() => this.scope.torrent, () => this.scope.refresh],
      () => {
        if (this.torrentId !== this.scope.torrent?.id || !this.scope.loading && !this.saving) void this.load();
      },
    );
    this.scope.$on("$destroy", () => { this.requestId += 1; });
  }

  editable(field: TorrentDetailsInfoField) {
    return this.rootScope.$btclient?.setTransferOption && typeof field.value === "boolean" &&
      ["auto-managed", "sequential", "first-last-priority"].includes(field.id);
  }

  async changeOption(field: TorrentDetailsInfoField) {
    const client = this.rootScope.$btclient;
    const torrent = this.scope.torrent;
    if (!this.editable(field) || this.saving || torrent?.id !== this.torrentId || this.serverId !== this.rootScope.$server?.id) return;
    const request = ++this.requestId;
    this.saving = true;
    this.scope.loading = false;
    this.optionError = "";
    try {
      await client.setTransferOption(torrent, field.id, !field.value);
    } catch (err) {
      if (request === this.requestId) this.optionError = err?.message || "Could not save this transfer option.";
    } finally {
      this.saving = false;
      if (request === this.requestId) await this.load();
    }
  }

  formatFieldValue(field: TorrentDetailsInfoField) {
    switch (field.format) {
      case "bytes":
        return this.applyFilter("bytes", field.value);
      case "speed":
        return this.applyFilter("speed", field.value);
      case "speedLimit":
        return this.applyFilter("speedLimit", field.value);
      case "ratio": {
        if (field.value === Infinity) return "∞";
        const value = Number(field.value);
        return Number.isFinite(value) ? value.toFixed(2) : "";
      }
      case "eta":
        return this.applyFilter("eta", field.value, this.scope.torrent?.reportsLongEta);
      case "epoch":
        return this.applyFilter("epoch", field.value);
      case "boolean":
        return field.value ? "Yes" : "No";
      case "number":
        return String(field.value);
      case "percent":
        return this.formatPercent(field.value);
      case "path":
      case "text":
      default:
        return field.value == null ? "" : String(field.value);
    }
  }

  fieldTitle(field: TorrentDetailsInfoField) {
    return field.multiline || field.format === "path" ? this.formatFieldValue(field) : "";
  }

  copyFieldValue(field: TorrentDetailsInfoField) {
    return window.electorrent.clipboard.writeText(this.formatFieldValue(field));
  }

  sectionIcon(sectionId: string) {
    const icons: Record<string, string> = {
      overview: "info circle",
      transfer: "exchange",
      swarm: "users",
      content: "file alternate outline",
      dates: "calendar alternate outline",
    };

    return icons[sectionId] || "list alternate outline";
  }

  private async load() {
    const torrent = this.scope.torrent;
    if (!torrent) {
      return;
    }

    if (this.torrentId !== torrent.id || this.serverId !== this.rootScope.$server?.id) {
      this.optionError = "";
      this.serverId = this.rootScope.$server?.id;
      this.torrentId = torrent.id;
      this.scope.sections = [];
      this.scope.loaded = false;
    }

    const requestId = ++this.requestId;
    this.scope.loading = true;
    this.scope.error = null;

    try {
      const client = this.rootScope.$btclient;
      if (!client) {
        throw new Error("No torrent client is connected");
      }
      const data = await client.getTorrentDetails(torrent);
      if (requestId !== this.requestId || this.scope.torrent?.id !== torrent.id) {
        return;
      }
      this.scope.sections = data?.sections || [];
      this.scope.loaded = true;
    } catch (err) {
      if (requestId === this.requestId && this.scope.torrent?.id === torrent.id && !this.scope.loaded) {
        this.scope.error = err && err.message ? err.message : "Failed to load torrent info";
      }
    } finally {
      if (requestId === this.requestId && this.scope.torrent?.id === torrent.id) {
        this.scope.loading = false;
        this.scope.$evalAsync();
      }
    }
  }

  private formatPercent(value: unknown) {
    const numeric = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) {
      return "";
    }

    return `${(numeric * 100).toFixed(1)}%`;
  }

  private applyFilter(name: string, ...args: any[]) {
    const filter = this.$filter(name) as (...filterArgs: any[]) => string;
    return typeof filter === "function" ? filter(...args) : "";
  }
}
