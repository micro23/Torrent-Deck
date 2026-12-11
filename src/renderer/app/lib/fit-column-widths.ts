export type ColumnSize = [preferred: number, minimum: number]

// Keep the existing desktop resize limits. The last value is the space a
// field needs to be comfortable before we move metrics to a second line.
const librarySizes: Record<string, [preferred: number, minimum: number, readable: number]> = {
    decodedName: [300, 110, 214],
    statusMessage: [108, 108, 108],
    size: [78, 58, 70],
    percent: [110, 68, 84],
    downloadSpeed: [108, 78, 82],
    uploadSpeed: [96, 70, 82],
    downloadLimit: [108, 78, 82],
    uploadLimit: [96, 70, 82],
    uploaded: [92, 65, 74],
    eta: [72, 51, 56],
    ratio: [63, 46, 46],
    peersConnected: [72, 52, 56],
    seedsConnected: [72, 52, 56],
    seedingTime: [87, 64, 68],
    dateAdded: [120, 78, 86],
    dateCompleted: [136, 86, 86],
    torrentQueueOrder: [60, 42, 48],
    trackerHost: [130, 80, 110],
}

// The CSS grid places the optional name on the left, then fills each band
// in DOM order. Map each heading to its physical divider, including when a
// user has moved Name or disabled it entirely.
export function libraryColumnTracks(keys: string[], available: number) {
    const sizes = keys.map(key => librarySizes[key] || [88, 56, 74])
    const name = keys.indexOf('decodedName')
    const nameTracks = name >= 0 ? 1 : 0
    const metrics = keys.length - nameTracks
    const single = sizes.reduce((sum, size) => sum + size[2], 0)
    if (metrics < 2 || available >= single) {
        const hints: ColumnSize[] = sizes.map(([weight, minimum], index) =>
            [weight, index === name && available < 640 ? 170 : minimum])
        return { bands: 1, positions: keys.map((_, i) => i), hints }
    }

    // Balance the bands so an odd number of metrics does not leave a lone
    // field on the final line. Recalculate from the pane, not window size.
    const capacity = Math.max(1, Math.floor((available - nameTracks * 120) / 68))
    const bands = Math.max(2, Math.ceil(metrics / capacity))
    const across = Math.ceil(metrics / bands)
    const hints: ColumnSize[] = name >= 0 ? [[340, 128]] : []
    let metric = 0
    const positions = sizes.map(([weight, , readable], index) => {
        if (index === name) return 0
        const track = nameTracks + metric++ % across
        const minimum = keys[index] === 'statusMessage' ? (available < 500 ? 116 : 108) : Math.min(86, readable)
        const [previousWeight, previousMinimum] = hints[track] || [0, 0]
        hints[track] = [Math.max(previousWeight, weight), Math.max(previousMinimum, minimum)]
        return track
    })
    return { bands, positions, hints }
}

export function fitColumnTracks(hints: ColumnSize[], fixed: boolean[], available: number, preferred?: number[], bands = 1) {
    const fixedWidth = Math.min(30, available / hints.length)
    const budget = available - fixed.filter(Boolean).length * fixedWidth
    const minimum = hints.flatMap(([_width, floor], index) => fixed[index] ? [] : [floor])
    const minimumTotal = minimum.reduce((sum, width) => sum + width, 0)
    // Reserve some width to resize even in a tightly fitted pane.
    const resizeRoom = bands > 1 ? budget * .08 : Math.min(32, budget * .08)
    const floorScale = Math.min(1, (budget - resizeRoom) / (minimumTotal || 1))
    // Initially divide some of the available room between the metrics so
    // the heavier Name field cannot consume every other divider's slack.
    const allowance = !preferred && minimum.length && (floorScale < 1 || bands > 1) ? resizeRoom / (2 * minimum.length) : 0
    const allocationMinimum = minimum.map(floor => floor * floorScale + allowance)
    const weights = preferred ?? hints.map(([width]) => width)
    const flexible = fitColumnWidths(weights.filter((_width, index) => !fixed[index]), budget, allocationMinimum)
    let flexibleIndex = 0
    const widths = hints.map((_hint, index) => fixed[index] ? fixedWidth : flexible[flexibleIndex++])
    const floors = hints.map(([_width, floor], index) => fixed[index] ? fixedWidth : floor * floorScale)
    return { widths, floors, tight: floorScale < .8 }
}

// Width preferences are weights. Readability floors are funded first so a
// stale or deliberately tiny preference cannot collapse a categorical column.
export function fitColumnWidths(preferred: number[], available: number, minimum: number[] = []): number[] {
    const weights = preferred.map(width => Number.isFinite(width) && width > 0 ? width : 80)
    const floors = weights.map((_width, index) => Math.max(0, minimum[index] || 0))
    const budget = Math.max(0, available)
    const floorTotal = floors.reduce((sum, width) => sum + width, 0)
    if (floorTotal > budget) return floors.map(width => budget * width / floorTotal)
    const result = weights.map(() => 0)
    const pending = new Set(weights.map((_width, index) => index))
    let remaining = budget
    while (pending.size) {
        const total = [...pending].reduce((sum, index) => sum + weights[index], 0)
        const constrained = [...pending].filter(index => remaining * weights[index] / total < floors[index])
        if (!constrained.length) {
            pending.forEach(index => { result[index] = remaining * weights[index] / total })
            break
        }
        constrained.forEach(index => { result[index] = floors[index]; remaining -= floors[index]; pending.delete(index) })
    }
    return result
}

// Keep the divider tied to its column while respecting the actual fitted minimums.
// When the adjacent column runs out of space, borrow from the rest of that side.
export function resizeFittedColumn(widths: number[], minimum: number[], fixed: boolean[], index: number, delta: number): number[] {
    const result = widths.slice()
    if (index < 0 || index >= widths.length || fixed[index] || !Number.isFinite(delta) || delta === 0) return result

    const first = index === widths.length - 1 ? index - 1 : index + 1
    const step = first < index ? -1 : 1
    const neighbors: number[] = []
    for (let i = first; i >= 0 && i < widths.length; i += step) {
        if (!fixed[i]) neighbors.push(i)
    }
    if (neighbors.length === 0) return result

    if (delta < 0) {
        const released = Math.min(-delta, Math.max(0, widths[index] - minimum[index]))
        const sideWidth = neighbors.reduce((sum, i) => sum + widths[i], 0)
        result[index] -= released
        for (const i of neighbors) result[i] += sideWidth > 0 ? released * widths[i] / sideWidth : released / neighbors.length
    } else {
        let remaining = delta
        for (const i of neighbors) {
            const borrowed = Math.min(remaining, Math.max(0, widths[i] - minimum[i]))
            result[i] -= borrowed
            result[index] += borrowed
            remaining -= borrowed
            if (remaining <= 0) break
        }
    }
    return result
}
