// The opt-in belongs to this installation. Never pass a tracker to an icon proxy.
const consentKey = "deck-fetch-tracker-icons"
let disabled = false

export function trackerIconsEnabled(): boolean {
    try {
        return !disabled && localStorage.getItem(consentKey) === "true"
    } catch {
        return false
    }
}

export function saveTrackerIcons(enabled: boolean): boolean {
    // Removing the key also works when storage is full. If storage itself is
    // unavailable, revocation still takes effect for the rest of this session.
    disabled = true
    try {
        if (enabled) localStorage.setItem(consentKey, "true")
        else localStorage.removeItem(consentKey)
        disabled = !enabled
        return true
    } catch {
        return false
    }
}

export function trackerBadge(value: string) {
    let host: string
    try {
        const address = value.trim().replace(/^(?:udp|https?):\/\//i, "")
        const authority = address.split(/[/?#]/, 1)[0]
        if (!authority || /[@\\%\s]/.test(authority)) return null
        host = new URL('https://' + authority).hostname.replace(/\.$/, "")
    } catch {
        return null
    }
    const name = host.replace(/^(?:(?:www|tracker\d*|announce|open|udp)\.)+/, "").split(".")[0]
    const letters = name.replace(/^xn--/, "").replace(/[^a-z0-9]/gi, "").slice(0, 2).toUpperCase() || "?"
    // Local names, service names and IP literals stay local even with consent.
    const publicHost = host.length <= 253 &&
        /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]+$/.test(host) &&
        !/\.(?:local|lan|home|localhost|internal|onion|i2p|arpa|invalid|test|example)$/.test(host)
    return { host, letters, url: publicHost ? `https://${host}/favicon.ico` : null }
}

async function fetchIcon(url: string, signal: AbortSignal) {
    const response = await fetch(url, {
        credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal,
    })
    const limit = 256 * 1024
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
    if (!response.ok || !response.body || !type?.startsWith("image/") || Number(response.headers.get("content-length")) > limit) {
        await response.body?.cancel()
        return null
    }
    const reader = response.body.getReader()
    const chunks: BlobPart[] = []
    let bytes = 0
    for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > limit) {
            await reader.cancel()
            return null
        }
        chunks.push(value)
    }
    return bytes && !signal.aborted ? URL.createObjectURL(new Blob(chunks, { type })) : null
}

// Virtual rows may share a tracker. Release the request and blob URL when
// the final row disappears or the user revokes access.
const icons = new Map<string, { controller: AbortController; users: number; result: Promise<string | null> }>()

export function subscribeTrackerIcon(url: string, show: (src: string) => void) {
    let entry = icons.get(url)
    if (!entry) {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), 8000)
        const result = fetchIcon(url, controller.signal).catch(() => null).finally(() => clearTimeout(timeout))
        entry = { controller, users: 0, result }
        icons.set(url, entry)
    }
    entry.users++
    let active = true
    entry.result.then(src => { if (active && src) show(src) })
    return () => {
        if (!active) return
        active = false
        if (--entry.users) return
        icons.delete(url)
        entry.controller.abort()
        entry.result.then(src => { if (src) URL.revokeObjectURL(src) })
    }
}
