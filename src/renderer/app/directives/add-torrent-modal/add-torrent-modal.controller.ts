import { TorrentUploadOptions } from "@renderer/app/bittorrent/torrentclient";
import { ModalController } from "@renderer/app/directives/modal/modal.controller";
import { SavedLocationModalController } from "@renderer/app/directives/saved-location-modal/saved-location-modal.controller";
import type { ElectorrentRootScope } from "@renderer/app/types/root-scope";
import type { AddTorrentModalScope, PendingTorrentUploadItem } from "./add-torrent-modal.directive";
import type { BittorrentFileSelection } from "@shared/ipc-contract";

export class AddTorrentModalController {

    static $inject = ["$scope", "$rootScope"]

    static defaultTorrentUploadOptions: TorrentUploadOptions = {
        startTorrent: true,
    }

    scope: AddTorrentModalScope
    rootScope: ElectorrentRootScope
    modalref: ModalController
    savedLocationModalRef: SavedLocationModalController
    uploadOptions: TorrentUploadOptions
    isLoading: boolean
    activeTab: "general" | "files" = "general"
    uploadError = ""
    reviewItem?: PendingTorrentUploadItem
    retryApproved = false
    private readonly drafts = new WeakMap<PendingTorrentUploadItem, { options: TorrentUploadOptions; error: string }>()
    noFilesSelected = false
    private preserveUploadsOnHide: boolean
    private restoreUploadOptionsOnShow: boolean

    constructor(scope: AddTorrentModalScope, rootScope: ElectorrentRootScope) {
        this.scope = scope
        this.rootScope = rootScope
        this.isLoading = false
        this.preserveUploadsOnHide = false
        this.restoreUploadOptionsOnShow = false
        this.uploadOptions = {}
        this.scope.$watch(() => {
            return this.scope.torrents && this.scope.torrents.length
        }, (newVal, oldVal) => {
            if (newVal > 0 && !oldVal) {
                this.modalref.showModal()
            } else if (oldVal > 0 && newVal === 0) {
                this.modalref.hideModal()
            }
        })
    }

    onShow() {
        if (this.restoreUploadOptionsOnShow) {
            this.restoreUploadOptionsOnShow = false
            return
        }

        this.reviewItem = this.getCurrentTorrentUpload()
        this.retryApproved = false
        const draft = this.reviewItem && this.drafts.get(this.reviewItem)
        this.uploadError = draft?.error || ""
        const server = this.rootScope.$server
        const configuredOptions = server?.defaultUploadOptionsEnabled
            ? server.defaultUploadOptions
            : undefined

        this.uploadOptions = draft?.options ?? Object.assign(
            {},
            AddTorrentModalController.defaultTorrentUploadOptions,
            this.rootScope.$btclient?.features.uploadDefaults,
            configuredOptions || {},
        )
        this.activeTab = "general"
        this.noFilesSelected = !!this.uploadOptions.fileSelection?.length && !this.uploadOptions.fileSelection.some(file => file.wanted)
    }

    onHidden() {
        if (this.preserveUploadsOnHide) {
            return
        }
        this.scope.torrents = []
    }

    supportsSavedLocations() {
        return !!this.rootScope.$btclient?.features.uploadOptions.saveLocation
    }

    getCurrentTorrentUpload() {
        return this.scope.torrents?.[0]
    }

    reviewSelected() {
        const current = this.getCurrentTorrentUpload()
        const next = this.reviewItem
        const index = next ? this.scope.torrents.indexOf(next) : -1
        if (!current || !next || this.isLoading || index <= 0) return
        this.drafts.set(current, { options: this.uploadOptions, error: this.uploadError })
        this.scope.torrents.splice(index, 1)
        this.scope.torrents.unshift(next)
        this.onShow()
    }

    retryAlreadyAdded() {
        const torrent = this.getCurrentTorrentUpload()
        const hash = torrent?.unconfirmed && torrent.metadata?.infoHash
        return !!hash && Object.values(this.scope.library || {}).some(row => row.hash?.toLowerCase() === hash.toLowerCase())
    }

    canSubmit() {
        const torrent = this.getCurrentTorrentUpload()
        return !!torrent && !this.isLoading && !this.noFilesSelected && !torrent.metadata?.problem &&
            (!torrent.unconfirmed || (this.retryApproved && !this.retryAlreadyAdded()))
    }

    reviewLabel(item: PendingTorrentUploadItem) {
        const status = item.metadata?.problem ? "Blocked" : item.unconfirmed ? "Unconfirmed" : ""
        return (status ? status + " · " : "") + this.getCurrentTorrentUploadLabel(item)
    }

    getCurrentTorrentUploadLabel(torrent = this.getCurrentTorrentUpload()) {
        if (!torrent) {
            return ""
        }

        return torrent.metadata?.name || (torrent.type === "file" ? torrent.filename : torrent.uri)
    }

    getCurrentTorrentUploadSize() {
        return this.getCurrentTorrentUpload()?.metadata?.length
    }

    getCurrentTorrentUploadFiles() {
        return this.getCurrentTorrentUpload()?.metadata?.files
    }

    hasFilesTab() {
        return !!this.rootScope.$btclient?.features.uploadFileSelection
            && !!this.getCurrentTorrentUploadFiles()?.some(file => !file.padding)
    }

    switchTab(tab: "general" | "files") {
        if (tab === "files" && !this.hasFilesTab()) {
            return
        }
        this.activeTab = tab
    }

    updateFileSelection(selection?: BittorrentFileSelection[]) {
        this.noFilesSelected = !!selection?.length && !selection.some(file => file.wanted)
        if (selection) {
            this.uploadOptions.fileSelection = selection
        } else {
            delete this.uploadOptions.fileSelection
        }
    }

    getPendingUploadCountLabel() {
        const torrentCount = this.scope.torrents?.length || 0
        return `${torrentCount} ${torrentCount === 1 ? "torrent" : "torrents"} remaining`
    }

    discardCurrentTorrent() {
        if (this.isLoading) return
        this.scope.torrents.shift()
        if (this.scope.torrents.length === 0) {
            this.modalref.hideModal()
        } else {
            this.onShow()
        }
    }

    async uploadCurrentTorrent() {
        const torrent = this.getCurrentTorrentUpload()
        if (!this.canSubmit()) return
        try {
            this.isLoading = true
            this.uploadError = ""
            const options = { ...this.uploadOptions }
            const server = this.rootScope.$server
            const configured = server?.defaultUploadOptionsEnabled ? server.defaultUploadOptions : undefined
            const defaults = this.rootScope.$btclient?.features.uploadDefaults
            for (const key of ["startTorrent", "sequentialDownload"] as const) {
                if (defaults?.[key] !== undefined && configured?.[key] === undefined && options[key] === defaults[key]) delete options[key]
            }
            if (torrent.type === 'file') {
                await this.performTorrentUpload(torrent.data, torrent.filename, options, torrent.sourcePath)
            } else {
                await this.performTorrentURIUpload(torrent.uri, options)
            }
            if (this.getCurrentTorrentUpload() !== torrent) return
            this.scope.torrents.shift()
            if (this.scope.torrents.length === 0) {
                this.modalref.hideModal()
            } else {
                this.onShow()
            }
        } catch (error) {
            if (this.getCurrentTorrentUpload() === torrent) {
                // A lost reply may still have committed on the server. Require an
                // explicit retry and never submit a known library duplicate.
                torrent.unconfirmed = true
                this.retryApproved = false
                this.uploadError = error instanceof Error ? error.message : String(error)
            }
        } finally {
            this.isLoading = false
            this.scope.$applyAsync()
        }
    }

    openSavedLocationModal() {
        if (!this.rootScope.$server) {
            return
        }

        this.preserveUploadsOnHide = true
        this.savedLocationModalRef?.open({
            autoSave: true,
            onClose: () => {
                this.preserveUploadsOnHide = false
                this.restoreUploadOptionsOnShow = true
                this.modalref.showModal()
            },
            onSuccess: (savedLocation) => {
                this.uploadOptions.saveLocation = savedLocation.path
            },
            server: this.rootScope.$server,
            submitLabel: "Save location",
            title: "Add Saved Location",
        })
    }

    async performTorrentURIUpload(uri: string, options: TorrentUploadOptions) {
        if (this.scope.uploadTorrentUrlAction) {
            await this.scope.uploadTorrentUrlAction(uri, options)
        } else {
            await this.rootScope.$btclient.addTorrentUrl(uri, options)
        }
    }

    async performTorrentUpload(torrent: Uint8Array, filename: string, options: TorrentUploadOptions, sourcePath?: string) {
        if (this.scope.uploadTorrentAction) {
            await this.scope.uploadTorrentAction(torrent, filename, options, sourcePath)
        } else {
            await this.rootScope.$btclient.uploadTorrent(torrent, filename, options, sourcePath)
        }
    }

}
