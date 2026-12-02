export class SettingsServersController {
    settings: any;
    renameData: any;
    renameModalRef?: any;
    onToggleDefaultServer: (locals: { server: any }) => void;
    onMoveServerUp: (locals: { server: any }) => void;
    onDisableInsecureTls: (locals: { server: any }) => void;
    onRemoveServer: (locals: { server: any }) => void;
    onRenameServer: () => boolean;

    renameServer() {
        return this.onRenameServer();
    }

    removeServer(event: MouseEvent, server: any) {
        const row = (event.currentTarget as HTMLButtonElement).closest("tr");
        const next = row?.nextElementSibling || row?.previousElementSibling;
        this.onRemoveServer({ server });
        if (this.settings.servers.includes(server)) return;
        const focusTarget = next?.querySelector<HTMLButtonElement>("button[data-role='remove-server']")
            || document.querySelector<HTMLButtonElement>('[data-role="settings-tab-servers"]');
        requestAnimationFrame(() => focusTarget?.focus());
    }
}
