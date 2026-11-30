import type { BittorrentFileSelection, TorrentMetadataFile } from "@shared/ipc-contract";
import type { TorrentUploadFileSelectionScope } from "./torrent-upload-file-selection.directive";

interface UploadFileTreeNode {
    id: string
    name: string
    path: string
    size: number
    level: number
    fileIndex?: number
    children: UploadFileTreeNode[]
    selected: boolean
    partial: boolean
    collapsed?: boolean
}

export class TorrentUploadFileSelectionController {
    static $inject = ["$scope"]

    visibleFileTree: UploadFileTreeNode[] = []
    totalFiles = 0
    selectedFiles = 0
    selectedBytes = 0
    private fileTree: UploadFileTreeNode[] = []
    private fileNodes: UploadFileTreeNode[] = []

    constructor(private readonly scope: TorrentUploadFileSelectionScope) {
        scope.$watch(() => scope.files, () => this.refreshFiles())
    }

    toggleFileNode(node: UploadFileTreeNode) {
        this.setNodeSelection(node, node.partial ? true : !node.selected)
        this.emitSelection()
    }

    selectAll(selected: boolean) {
        this.fileTree.forEach(node => this.setNodeSelection(node, selected))
        this.emitSelection()
    }

    toggleFolder(node: UploadFileTreeNode) {
        node.collapsed = !node.collapsed
        this.visibleFileTree = this.flattenFileTree(this.fileTree)
    }

    private refreshFiles() {
        this.fileTree = this.buildFileTree(this.scope.files || [])
        this.visibleFileTree = this.flattenFileTree(this.fileTree)
        this.fileNodes = this.visibleFileTree.filter(node => node.fileIndex !== undefined)
        this.totalFiles = this.fileNodes.length
        this.emitSelection()
    }

    private buildFileTree(files: TorrentMetadataFile[]) {
        const roots: UploadFileTreeNode[] = []
        const folders = new Map<string, UploadFileTreeNode>()

        files.forEach((file, index) => {
            if (file.padding) return
            const normalizedPath = file.path || file.name || `file-${index + 1}`
            const parts = normalizedPath.split(/[\\/]+/).filter(Boolean)
            let siblings = roots
            let folderPath = ""

            parts.forEach((part, partIndex) => {
                const isFile = partIndex === parts.length - 1
                folderPath = folderPath ? `${folderPath}/${part}` : part
                if (isFile) {
                    siblings.push({
                        id: `file-${index}`,
                        name: part,
                        path: normalizedPath,
                        size: file.length || 0,
                        level: partIndex,
                        fileIndex: index,
                        children: [],
                        selected: true,
                        partial: false,
                    })
                    return
                }

                let folder = folders.get(folderPath)
                if (!folder) {
                    folder = {
                        id: `folder-${encodeURIComponent(folderPath)}`,
                        name: part,
                        path: folderPath,
                        size: 0,
                        level: partIndex,
                        children: [],
                        selected: true,
                        partial: false,
                    }
                    folders.set(folderPath, folder)
                    siblings.push(folder)
                }
                siblings = folder.children
            })
        })

        return roots
    }

    private flattenFileTree(nodes: UploadFileTreeNode[]): UploadFileTreeNode[] {
        return nodes.flatMap(node => node.collapsed ? [node] : [node, ...this.flattenFileTree(node.children)])
    }

    private setNodeSelection(node: UploadFileTreeNode, selected: boolean) {
        node.selected = selected
        node.partial = false
        node.children.forEach((child) => this.setNodeSelection(child, selected))
    }

    private refreshFolderState(nodes: UploadFileTreeNode[]) {
        nodes.forEach((node) => {
            if (node.children.length === 0) {
                return
            }

            this.refreshFolderState(node.children)
            node.size = node.children.reduce((size, child) => size + child.size, 0)
            const selectedCount = node.children.filter((child) => child.selected && !child.partial).length
            const partialCount = node.children.filter((child) => child.partial).length
            node.selected = selectedCount === node.children.length && partialCount === 0
            node.partial = (selectedCount > 0 || partialCount > 0) && !node.selected
        })
    }

    private emitSelection() {
        this.refreshFolderState(this.fileTree)
        this.selectedFiles = 0
        this.selectedBytes = 0
        for (const file of this.fileNodes) {
            if (file.selected) {
                this.selectedFiles++
                this.selectedBytes += file.size
            }
        }
        if (this.selectedFiles === this.totalFiles) {
            this.scope.onSelectionChange({ selection: undefined })
            return
        }
        const selection = this.fileNodes.map((node): BittorrentFileSelection => ({
            index: node.fileIndex!,
            path: node.path,
            name: node.name,
            size: node.size,
            wanted: node.selected,
        }))
        for (const [index, file] of (this.scope.files || []).entries()) {
            if (file.padding) selection.push({ index, path: file.path, name: file.name, size: 0, wanted: false })
        }
        this.scope.onSelectionChange({ selection })
    }
}
