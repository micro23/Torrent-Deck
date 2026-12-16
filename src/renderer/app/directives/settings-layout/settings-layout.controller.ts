import type { ColumnProps } from "@renderer/app/services/column";
import type { Server } from "@renderer/app/services/server";

interface ColumnPreset {
    label: string;
    fields?: string[];
}

export const columnPresets: ColumnPreset[] = [
    { label: "Essentials", fields: ["statusMessage", "percent", "downloadSpeed", "uploadSpeed", "eta"] },
    { label: "Downloading", fields: ["statusMessage", "size", "percent", "downloadSpeed", "eta", "seedsConnected", "peersConnected", "torrentQueueOrder"] },
    { label: "Seeding", fields: ["statusMessage", "size", "uploadSpeed", "uploaded", "ratio", "peersConnected", "seedingTime"] },
    { label: "All columns" },
];

export class SettingsLayoutController {
    server: Server;
    sortOptions: any;

    draft: { previousColumns?: ColumnProps[]; resetWidths?: boolean; fetchTrackerIcons: boolean };
    readonly presets = columnPresets;

    private includes(preset: ColumnPreset, column: ColumnProps) {
        return !preset.fields || column.attribute === "decodedName" || preset.fields.includes(column.attribute);
    }

    isPreset(preset: ColumnPreset) {
        return this.server.columns.every(col => !!col.enabled === this.includes(preset, col));
    }

    applyPreset(preset: ColumnPreset) {
        if (this.isPreset(preset)) return;
        // Repeated previews share the original undo point. Keep column order
        // and the saved widths unless Reset columns was explicitly requested.
        this.draft.previousColumns ??= angular.copy(this.server.columns);
        this.server.columns.forEach(col => { col.enabled = this.includes(preset, col); });
    }

    resetColumns() {
        if (!this.server?.defaultColumns) return;
        this.draft.previousColumns ??= angular.copy(this.server.columns);
        this.draft.resetWidths = true;
        this.server.columns = this.server.defaultColumns();
    }

    canUndo() {
        return !!this.draft?.previousColumns;
    }

    undoReset() {
        if (!this.canUndo()) return;
        this.server.columns = this.draft.previousColumns;
        delete this.draft.previousColumns;
        delete this.draft.resetWidths;
    }

    moveColumn(event: KeyboardEvent, index: number) {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const columns = this.server.columns;
        const target = index + (event.key === "ArrowUp" ? -1 : 1);
        if (target < 0 || target >= columns.length) return;
        const [column] = columns.splice(index, 1);
        columns.splice(target, 0, column);
        const handle = event.currentTarget as HTMLElement;
        requestAnimationFrame(() => handle.focus());
    }
}
