import { type ColumnSize, fitColumnTracks, libraryColumnTracks, resizeFittedColumn } from '@renderer/app/lib/fit-column-widths'
import type { IAugmentedJQuery, IDirective, IDirectiveFactory, IScope } from 'angular'

interface ResizeController {
    profile?: string
    resizer?: object
}

interface ColumnLayout {
    positions: number[]
    widths: number[]
    floors: number[]
    fixed: boolean[]
}

const detailSizes: Record<string, ColumnSize> = {
    name: [270, 90], path: [250, 90], url: [300, 110], message: [140, 60],
    ip: [158, 80], client: [140, 65], torrentDetailsTrackersActions: [105, 54],
}

function tableScale(table: HTMLTableElement) {
    return table.getBoundingClientRect().width / table.offsetWidth || 1
}

function contentWidth(table: HTMLTableElement, column: HTMLTableCellElement) {
    const probe = table.cloneNode(false) as HTMLTableElement
    probe.removeAttribute('id')
    probe.classList.remove('fit-columns', 'banded-columns', 'compact-name')
    probe.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;width:max-content;min-width:0;max-width:none;table-layout:auto;pointer-events:none'
    probe.style.setProperty('width', 'max-content', 'important')
    probe.style.setProperty('min-width', '0', 'important')
    probe.setAttribute('aria-hidden', 'true')
    const body = probe.createTBody()
    const cells = Array.from(table.rows).map(row => row.cells[column.cellIndex]).filter(cell => cell && cell.colSpan === 1)
    for (const cell of cells) {
        const clone = cell.cloneNode(true) as HTMLTableCellElement
        clone.style.width = 'auto'
        clone.style.minWidth = '0'
        clone.style.maxWidth = 'none'
        clone.style.whiteSpace = 'nowrap'
        clone.style.font = getComputedStyle(cell).font
        clone.querySelectorAll('.rz-handle').forEach(handle => handle.remove())
        // Remove truncation constraints while preserving icons and controls.
        clone.querySelectorAll<HTMLElement>('.torrent-name-content, .torrent-details-file-name, [class*="name-text"]').forEach(name => {
            name.style.setProperty('max-width', 'none', 'important')
            name.style.setProperty('width', 'max-content', 'important')
        })
        body.insertRow().appendChild(clone)
    }
    table.parentElement!.appendChild(probe)
    try {
        return Math.ceil(probe.getBoundingClientRect().width / tableScale(table)) + 8
    } finally {
        probe.remove()
    }
}

// A companion to rzTable applies the same behavior to the torrent and detail tables.
export class TableAutoFitDirective implements IDirective {
    restrict = 'A'
    require = 'rzTable'

    static getInstance(): IDirectiveFactory {
        return () => new TableAutoFitDirective()
    }

    link(scope: IScope, element: IAugmentedJQuery, _attrs: unknown, controller: ResizeController) {
        const table = element[0] as HTMLTableElement
        table.classList.add('fit-columns')
        const isLibrary = table.id === 'torrentTable'
        let frame = 0
        let layout: ColumnLayout | undefined
        let dragging: { handle: HTMLElement, index: number, start: number, scale: number, layout: ColumnLayout } | undefined
        let preferred: number[] | undefined
        let signature = ''
        const storageKey = () => `torrent-deck.fit-columns.${table.id}.${controller.profile || 'default'}`
        const headers = () => Array.from(table.tHead?.rows[0]?.cells || [])
        const getColumnKey = (column: HTMLTableCellElement) => column.dataset.col || column.id || column.textContent?.trim() || ''
        const labelDetailRows = (columns: HTMLTableCellElement[]) => {
            const labels = columns.map(column => column.textContent?.trim() || '')
            for (const row of Array.from(table.tBodies[0]?.rows || [])) {
                Array.from(row.cells).forEach((cell, index) => {
                    if (cell.colSpan !== 1) return
                    if (cell.dataset.label !== labels[index]) cell.dataset.label = labels[index] || ''
                })
            }
        }
        const fit = () => {
            if (frame) cancelAnimationFrame(frame)
            frame = 0
            const columns = headers()
            const available = table.parentElement?.clientWidth || 0
            if (!columns.length || !available) {
                layout = undefined
                return
            }
            const keys = columns.map(getColumnKey)
            const { bands, positions, hints } = isLibrary ? libraryColumnTracks(keys, available) : {
                bands: 1,
                positions: keys.map((_, index) => index),
                hints: keys.map((key): ColumnSize => detailSizes[key] || [80, 48]),
            }
            // A shared divider has a different meaning from either individual
            // field. Keep its preferences separate from the original wide view.
            const nextSignature = storageKey() + keys.join('|') + (bands > 1 ? `/tracks:${hints.length}` : '')
            if (signature !== nextSignature) {
                dragging?.handle.classList.remove('rz-handle-active')
                dragging = undefined
                signature = nextSignature
                try { preferred = JSON.parse(localStorage.getItem(signature) || '[]') } catch { preferred = undefined }
                if (!Array.isArray(preferred) || preferred.length !== hints.length ||
                    preferred.some(width => typeof width !== 'number' || width <= 0 || !Number.isSafeInteger(Math.round(width)))) {
                    preferred = undefined
                }
            }
            table.style.setProperty('width', '100%', 'important')
            table.style.setProperty('min-width', '0', 'important')
            // Detail tables use a dedicated checkbox column. The library
            // embeds its select-all control in the resizable name column.
            const fixed = hints.map((_size, index) => !isLibrary && !!columns[index].querySelector('input[type="checkbox"]'))
            const { widths, floors, tight } = fitColumnTracks(hints, fixed, available, preferred, bands)
            layout = { positions, widths, floors, fixed }
            table.classList.toggle('fit-columns-tight', tight)
            if (isLibrary) {
                const name = keys.indexOf('decodedName')
                table.classList.toggle('compact-name', name >= 0 && widths[positions[name]] < 180)
                table.classList.toggle('banded-columns', bands > 1)
                table.style.setProperty('--table-bands', String(bands))
                table.style.setProperty('--table-tracks', widths.map(width => `${width / available * 100}%`).join(' '))
                let left = 0
                const lines = widths.slice(0, -1).map((width, index) => {
                    left += width
                    const edge = (left / available * 100).toFixed(4) + '%'
                    const ink = index === 0 ? 'var(--book-margin)' : 'var(--book-rule)'
                    return `transparent calc(${edge} - 1px), ${ink} calc(${edge} - 1px) ${edge}, transparent ${edge}`
                })
                table.closest<HTMLElement>('.main-content')?.style.setProperty('--paper-column-lines',
                    lines.length ? `linear-gradient(90deg, ${lines.join(', ')})` : 'none')
            }
            columns.forEach((column, cell) => {
                const index = positions[cell]
                column.style.setProperty('width', bands > 1 ? 'auto' : `${widths[index] / available * 100}%`, 'important')
                const handle = column.querySelector<HTMLElement>('.rz-handle')
                if (!handle || fixed[index]) return
                handle.tabIndex = 0
                handle.setAttribute('role', 'separator')
                handle.setAttribute('aria-orientation', 'vertical')
                handle.setAttribute('aria-label', `Resize ${column.getAttribute('aria-label') || column.textContent?.trim() || keys[cell]} column`)
                handle.setAttribute('aria-valuenow', String(Math.round(widths[index])))
                handle.setAttribute('aria-valuemin', String(Math.round(floors[index])))
                handle.setAttribute('aria-valuemax', String(Math.round(available)))
            })
        }
        const schedule = () => { if (!frame) frame = requestAnimationFrame(fit) }
        const save = () => {
            if (!preferred) return
            try { localStorage.setItem(signature, JSON.stringify(preferred)) } catch { /* Fit still works without storage. */ }
        }
        const handleFrom = (event: Event) => event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.rz-handle') : null
        const resize = (start: ColumnLayout, index: number, delta: number) => {
            preferred = resizeFittedColumn(start.widths, start.floors, start.fixed, index, delta)
            schedule()
        }
        const onMouseDown = (event: MouseEvent) => {
            const handle = handleFrom(event)
            if (!handle || event.button !== 0) return
            fit()
            const header = handle.closest('th')
            const index = header ? layout?.positions[header.cellIndex] ?? -1 : -1
            if (!layout || index < 0) return
            event.preventDefault()
            event.stopImmediatePropagation()
            if (layout.fixed[index]) return
            handle.classList.add('rz-handle-active')
            dragging = { handle, index, start: event.clientX, scale: tableScale(table), layout }
        }
        const onMove = (event: MouseEvent) => {
            if (!dragging || !table.contains(dragging.handle)) return
            resize(dragging.layout, dragging.index, (event.clientX - dragging.start) / dragging.scale)
        }
        const onUp = () => {
            if (!dragging) return
            dragging.handle.classList.remove('rz-handle-active')
            dragging = undefined
            if (frame) fit()
            save()
        }
        const onAdjust = (event: MouseEvent | KeyboardEvent) => {
            const header = handleFrom(event)?.closest('th')
            if (!header) return
            const key = event instanceof KeyboardEvent ? event.key : 'Enter'
            if (!['Enter', 'ArrowLeft', 'ArrowRight'].includes(key)) return
            fit()
            const index = layout?.positions[header.cellIndex] ?? -1
            if (!layout || index < 0 || layout.fixed[index]) return
            event.preventDefault()
            event.stopImmediatePropagation()
            const delta = key === 'Enter' ? contentWidth(table, header) - layout.widths[index] : key === 'ArrowLeft' ? -12 : 12
            resize(layout, index, delta)
            fit()
            save()
        }
        scope.$on('library:reset-widths', (_event, serverId: string) => {
            if (!isLibrary || controller.profile !== serverId) return
            try {
                for (const key of Object.keys(localStorage)) {
                    if (key.startsWith(storageKey())) localStorage.removeItem(key)
                }
            } catch { /* Widths can still be reset in memory. */ }
            preferred = undefined
            schedule()
        })
        const onStorage = (event: StorageEvent) => {
            if (event.storageArea !== localStorage || (event.key !== null && event.key !== signature)) return
            // A resize in progress belongs to the pointer until it is released.
            if (dragging) return
            signature = ''
            schedule()
        }
        const onClick = (event: MouseEvent) => {
            if (event.target instanceof Element && event.target.closest('.rz-handle')) event.stopPropagation()
        }
        let observedWidth = 0
        const observer = new ResizeObserver(([entry]) => {
            const width = entry.contentRect.width
            if (width === observedWidth) return
            observedWidth = width
            schedule()
        })
        if (table.parentElement) observer.observe(table.parentElement)
        const mutations = new MutationObserver(() => {
            schedule()
            if (!isLibrary) labelDetailRows(headers())
        })
        mutations.observe(table, { childList: true })
        if (table.tHead) mutations.observe(table.tHead, { childList: true, subtree: true, characterData: true })
        if (!isLibrary && table.tBodies[0]) {
            labelDetailRows(headers())
            mutations.observe(table.tBodies[0], { childList: true, subtree: true })
        }
        const unwatch = scope.$watch(() => controller.resizer, schedule)
        window.addEventListener('storage', onStorage)
        document.addEventListener('mousemove', onMove)
        document.addEventListener('mouseup', onUp)
        schedule()
        table.addEventListener('dblclick', onAdjust)
        table.addEventListener('keydown', onAdjust, true)
        table.addEventListener('mousedown', onMouseDown, true)
        table.addEventListener('click', onClick, true)
        scope.$on('$destroy', () => {
            observer.disconnect()
            mutations.disconnect()
            unwatch()
            cancelAnimationFrame(frame)
            window.removeEventListener('storage', onStorage)
            document.removeEventListener('mousemove', onMove)
            document.removeEventListener('mouseup', onUp)
            table.removeEventListener('dblclick', onAdjust)
            table.removeEventListener('keydown', onAdjust, true)
            table.removeEventListener('mousedown', onMouseDown, true)
            table.removeEventListener('click', onClick, true)
        })
    }
}
