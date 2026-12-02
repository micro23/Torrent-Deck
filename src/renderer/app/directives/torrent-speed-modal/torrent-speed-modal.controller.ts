import { IScope } from "angular";
import { ModalController } from "@renderer/app/directives/modal/modal.controller";
import type { ElectorrentRootScope } from "@renderer/app/types/root-scope";

export interface TorrentSpeedModalScope extends IScope {
  torrents: any[];
  downloadSpeedLimit?: number | null;
  uploadSpeedLimit?: number | null;
  loading: boolean;
  error: string | null;
  modalRef?: TorrentSpeedModalController;
  onSaved?: () => Promise<void> | void;
}

export class TorrentSpeedModalController {
  static $inject = ["$scope", "$rootScope"];

  scope: TorrentSpeedModalScope;
  rootScope: ElectorrentRootScope;
  modalref: ModalController;
  private baseline: Record<string, number | null> = {};
  private serverId?: string;
  private generation = 0;
  private pending = new Map<string, { value: number; ids: Set<string> }>();

  constructor(
    scope: TorrentSpeedModalScope,
    rootScope: ElectorrentRootScope,
  ) {
    this.scope = scope;
    this.rootScope = rootScope;
    this.reset();
    this.scope.modalRef = this;
    this.scope.$on("wipe:torrents", () => {
      if (!this.scope.torrents.length) return;
      this.onHidden();
      this.modalref?.hideModal();
    });
  }

  private reset() {
    this.scope.torrents = [];
    this.scope.downloadSpeedLimit = null;
    this.scope.uploadSpeedLimit = null;
    this.scope.loading = false;
    this.scope.error = null;
  }

  private getSharedSpeedLimit(torrents: any[], attribute: "downloadLimit" | "uploadLimit") {
    const limits = torrents
      .map((torrent) => torrent?.[attribute])
      .filter((value) => value !== null && value !== undefined);

    if (limits.length !== torrents.length || limits.length === 0) {
      return null;
    }

    const [firstLimit] = limits;
    if (!limits.every((limit) => limit === firstLimit)) {
      return null;
    }

    const numericLimit = Number(firstLimit);
    return Number.isFinite(numericLimit) && numericLimit > 0 ? Math.floor(numericLimit / 1024) : null;
  }

  open(torrents: any[]) {
    this.generation++;
    this.serverId = this.rootScope.$server?.id;
    this.pending.clear();
    this.scope.torrents = torrents.slice();
    this.scope.downloadSpeedLimit = this.getSharedSpeedLimit(torrents, "downloadLimit");
    this.scope.uploadSpeedLimit = this.getSharedSpeedLimit(torrents, "uploadLimit");
    this.baseline = { downloadSpeedLimit: this.scope.downloadSpeedLimit, uploadSpeedLimit: this.scope.uploadSpeedLimit };
    this.scope.error = null;
    this.scope.loading = false;

    if (this.modalref) {
      this.modalref.showModal();
    }
  }

  onHidden() {
    this.generation++;
    this.pending.clear();
    this.reset();
  }

  close() {
    if (this.modalref) {
      this.modalref.hideModal();
    }
  }

  async apply() {
    if (this.scope.loading || !this.scope.torrents.length) return;
    const generation = this.generation;
    const client = this.rootScope.$btclient;
    try {
      this.scope.loading = true;
      this.scope.error = null;
      if (this.serverId !== this.rootScope.$server?.id) throw new Error("The active server changed. Reopen the limits for this server.");
      if (!client?.features.speedLimits) throw new Error("Speed limits are not available for the current client");
      for (const field of ["downloadSpeedLimit", "uploadSpeedLimit"] as const) {
        const value = this.scope[field];
        if (value == null || this.baseline[field] === value && !this.pending.has(field)) continue;
        let pending = this.pending.get(field);
        if (!pending || pending.value !== value) {
          pending = { value, ids: new Set(this.scope.torrents.map(torrent => torrent.id)) };
          this.pending.set(field, pending);
        }
        const remaining = this.scope.torrents.filter(torrent => pending.ids.has(torrent.id));
        // A confirmed field or transfer is never replayed when a later write fails.
        for (const torrent of remaining) {
          if (generation !== this.generation || this.serverId !== this.rootScope.$server?.id) return;
          await client.setSpeedLimits([torrent], { [field]: value });
          if (generation !== this.generation) return;
          pending.ids.delete(torrent.id);
        }
        this.baseline[field] = value;
        this.pending.delete(field);
      }
      if (generation !== this.generation) return;
      await this.scope.onSaved?.();
      if (generation === this.generation) this.close();
    } catch (err: any) {
      if (generation === this.generation) this.scope.error = err?.message || "Failed to set speed limits";
    } finally {
      if (generation === this.generation) {
        this.scope.loading = false;
        this.scope.$evalAsync();
      }
    }
  }
}
