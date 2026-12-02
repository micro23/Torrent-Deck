import type { IScope } from "angular";

export class LabelsMenuController {
    static $inject = ["$scope"];
    enabled?: boolean;
    labels: string[];
    action: (label: string, create?: boolean) => void;
    labelSearch = "";
    form = { label: "" };

    constructor(scope: IScope) {
        scope.$on("wipe:torrents", () => {
            this.form.label = "";
            this.labelSearch = "";
            const modal: any = $("#newLabelModal.active");
            if (modal.length) modal.modal("hide");
        });
    }

    openNewLabelModal() {
        const modal: any = $("#newLabelModal");
        modal.modal("show");
    }
}
