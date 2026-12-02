import { ModalController } from "@renderer/app/directives/modal/modal.controller";
import type { SettingsService } from "@renderer/app/services/settings";
import type { ElectorrentRootScope } from "@renderer/app/types/root-scope";
import type { SavedLocationConfig } from "@shared/ipc-contract";
import type { SetLocationModalScope as SetLocationModalDirectiveScope } from "./set-location-modal.directive";

export interface SetLocationModalScope extends SetLocationModalDirectiveScope {
  torrents: any[];
  location: string;
  loading: boolean;
  error: string | null;
}

export class SetLocationModalController {
  static $inject = ["$scope", "$rootScope", "settingsService"];

  scope: SetLocationModalScope;
  rootScope: ElectorrentRootScope;
  modalref: ModalController;
  checkedDestination?: string;
  private generation = 0;
  private serverId?: string;
  savedLocations: SavedLocationConfig[] = [];

  constructor(
    scope: SetLocationModalScope,
    rootScope: ElectorrentRootScope,
    private readonly settingsService: SettingsService,
  ) {
    this.scope = scope;
    this.rootScope = rootScope;
    this.scope.torrents = [];
    this.scope.location = "";
    this.scope.loading = false;
    this.scope.error = null;
    this.scope.modalRef = this;
    this.scope.$on("wipe:torrents", () => {
      if (!this.scope.torrents.length) return;
      this.onHidden();
      this.modalref?.hideModal();
    });
  }

  private getSharedLocation(torrents: any[]) {
    if (!torrents.length) {
      return "";
    }

    const firstLocation = torrents[0]?.savePath || "";
    if (!firstLocation) {
      return "";
    }

    return torrents.every((torrent) => torrent?.savePath === firstLocation) ? firstLocation : "";
  }

  open(torrents: any[]) {
    this.generation++;
    this.checkedDestination = undefined;
    const serverId = this.rootScope.$server?.id;
    this.serverId = serverId;
    const server = serverId ? this.settingsService.getServer(serverId) : undefined;
    this.savedLocations = Array.isArray(server?.savedLocations) ? server.savedLocations : [];
    this.scope.torrents = torrents.slice();
    const sharedLocation = this.getSharedLocation(torrents);
    this.scope.location = this.rootScope.$btclient?.checkLocation || this.savedLocations.some(({ path }) => path === sharedLocation) ? sharedLocation : "";
    this.scope.error = null;
    this.scope.loading = false;

    if (this.modalref) {
      this.modalref.showModal();
    }
  }

  onHidden() {
    this.generation++;
    this.checkedDestination = undefined;
    this.scope.torrents = [];
    this.scope.location = "";
    this.scope.loading = false;
    this.scope.error = null;
  }

  close() {
    if (this.modalref) {
      this.modalref.hideModal();
    }
  }

  getTargetLabel() {
    if (this.scope.torrents.length === 1) {
      const torrent = this.scope.torrents[0];
      return torrent?.decodedName || torrent?.name || "this torrent";
    }

    return `${this.scope.torrents.length} selected torrents`;
  }

  async apply() {
    const destination = this.scope.location?.trim();
    const generation = this.generation;
    if (this.scope.loading || !destination || !this.scope.torrents.length) {
      return;
    }

    try {
      this.scope.loading = true;
      this.scope.error = null;
      const client = this.rootScope.$btclient;
      if (!client || typeof client.setLocation !== "function") {
        throw new Error("Set location is not available for the current client");
      }
      if (this.serverId !== this.rootScope.$server?.id) throw new Error("The active server changed. Reopen Set Location on the current server.");
      if (this.checkedDestination !== destination) {
        await client.setLocation(this.scope.torrents, destination);
        if (generation !== this.generation || this.serverId !== this.rootScope.$server?.id) return;
        if (client.checkLocation) this.checkedDestination = destination;
      }
      await client.checkLocation?.(this.scope.torrents, destination);
      if (generation !== this.generation || this.serverId !== this.rootScope.$server?.id) return;
      await this.scope.onSaved?.();
      if (generation === this.generation) this.close();
    } catch (err: any) {
      if (generation === this.generation) this.scope.error = err?.message || "Failed to set location";
    } finally {
      if (generation === this.generation) {
        this.scope.loading = false;
        this.scope.$evalAsync();
      }
    }
  }
}
