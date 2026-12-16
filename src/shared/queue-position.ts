import type { TorrentActionItem } from "./torrent-actions"

type QueueEntry = { id: string; torrentQueueOrder?: number }
type QueueDirection = NonNullable<TorrentActionItem["queueDirection"]>
export type QueueSelection = number | "outside" | "top" | "multiple"

function rank(entry?: QueueEntry) {
    const position = entry?.torrentQueueOrder
    return typeof position === "number" && Number.isSafeInteger(position) && position > 0 ? position : undefined
}

/** Deluge's desktop model exposes one-based positions. A group already
 * occupying the first n slots can't move up as a block. */
export function queueSelection(entries: QueueEntry[]): QueueSelection | undefined {
    if (!entries.length) return
    if (entries.length === 1) return rank(entries[0]) ?? "outside"
    let atTop = true
    for (const entry of entries) {
        const position = rank(entry)
        if (!position) return "outside"
        if (position > entries.length) atTop = false
    }
    return atTop ? "top" : "multiple"
}

export function queueDisabledReason(direction: QueueDirection, selection?: QueueSelection) {
    if (!selection || selection === "outside") return "Select only transfers in the queue."
    if ((direction === "top" || direction === "up") && (selection === 1 || selection === "top")) {
        return "Already at the top of the queue."
    }
}

export function queueLabel(label: string, direction?: QueueDirection, selection?: QueueSelection) {
    if (direction !== "up" || !selection) return label
    if (selection === "outside") return label + " (unavailable)"
    return typeof selection === "number" ? label + " (#" + selection + ")" : label
}

// Capture primitive values before a refresh mutates or replaces the models.
export function prepareQueueMove(direction: QueueDirection, entries: QueueEntry[]) {
    const before = entries.map(entry => ({ id: entry.id, position: rank(entry) }))
    return {
        disabledReason: queueDisabledReason(direction, queueSelection(entries)),
        describeResult(current: Record<string, QueueEntry>) {
            if (before.length === 1) {
                const position = rank(current[before[0].id])
                if (!position) return "Queue position unavailable."
                return before[0].position === position ? `Still at position ${position}.` : `Current queue position is ${position}.`
            }
            let changed = 0, unavailable = 0
            for (const entry of before) {
                const position = rank(current[entry.id])
                if (!position) unavailable++
                else if (position !== entry.position) changed++
            }
            return `${changed} changed, ${before.length - changed - unavailable} unchanged, ${unavailable} unavailable.`
        },
    }
}
