import { ModalController } from "@renderer/app/directives/modal/modal.controller";
import type { ElectorrentRootScope } from "@renderer/app/types/root-scope";
import type { SetLabelModalScope as SetLabelModalDirectiveScope } from "./set-label-modal.directive";

export interface SetLabelModalScope extends SetLabelModalDirectiveScope {
  label: string;
  torrents: any[];
}

export class SetLabelModalController {
  static $inject = ["$scope", "$rootScope", "notificationService"];

  modalref: ModalController;
  private generation = 0;

  constructor(
    public readonly scope: SetLabelModalScope,
    private readonly rootScope: ElectorrentRootScope,
    private readonly notify: any,
  ) {
    this.reset();
    this.scope.modalRef = this;
    this.scope.$on("wipe:torrents", () => {
      if (!this.scope.torrents.length) return;
      this.onHidden();
      this.modalref?.hideModal();
    });
  }

  private reset() {
    this.scope.label = "";
    this.scope.torrents = [];
  }

  open(torrents: any[]) {
    this.generation++;
    this.scope.label = this.scope.labels[0] || "";
    this.scope.torrents = torrents.slice();
    this.modalref?.showModal();
  }

  onHidden() {
    this.generation++;
    this.reset();
  }

  submitOnEnter(event: KeyboardEvent) {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    void this.apply();
  }

  async apply() {
    if (!this.scope.label || !this.scope.torrents.length) {
      return;
    }

    const generation = this.generation;
    const labelAction: any = this.rootScope.$btclient?.actionHeader.find((item: any) => item.type === "labels");
    if (!labelAction) {
      return;
    }

    try {
      await labelAction.click.call(this.rootScope.$btclient, this.scope.torrents, this.scope.label);
      if (generation !== this.generation) return;
      await this.scope.onSaved?.();
      if (generation === this.generation) this.modalref.hideModal();
    } catch (err) {
      if (generation !== this.generation) return;
      console.error("Set label error", err);
      this.notify.alert("Invalid action", "The label could not be assigned because the server responded with a faulty reply");
    }
  }
}
