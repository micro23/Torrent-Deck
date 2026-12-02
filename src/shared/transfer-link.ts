export interface TransferLink {
    kind: "magnet" | "url"
    uri: string
    hash?: string
    name?: string
    v2Only?: boolean
    problem?: string
}

function hexInfoHash(hash: string) {
    if (hash.length === 40) return hash.toLowerCase()
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
    let bits = 0
    let count = 0
    let hex = ""
    for (const letter of hash.toUpperCase()) {
        bits = (bits << 5) | alphabet.indexOf(letter)
        count += 5
        if (count >= 8) {
            count -= 8
            hex += ((bits >> count) & 255).toString(16).padStart(2, "0")
        }
    }
    return hex
}

export function readTransferLink(text: string): TransferLink | null {
    const uri = text.trim()
    if (!uri || /\s/.test(uri)) return null
    let link: URL
    try { link = new URL(uri) } catch { return null }
    if (/^https?:\/\//i.test(uri) && link.hostname) return { kind: "url", uri }
    if (!/^magnet:\?/i.test(uri)) return null

    const v1 = new Set<string>()
    const v2 = new Set<string>()
    const extra = new URLSearchParams()
    link.searchParams.forEach((value, key) => {
        if (key.toLowerCase() === "xt") {
            const btih = /^urn:btih:([0-9a-f]{40}|[a-z2-7]{32})$/i.exec(value)
            const btmh = /^urn:btmh:(1220[0-9a-f]{64})$/i.exec(value)
            if (btih) { v1.add(hexInfoHash(btih[1])); return }
            if (btmh) { v2.add(btmh[1].toLowerCase()); return }
        }
        extra.append(/^(dn|tr)$/i.test(key) ? key.toLowerCase() : key, value)
    })
    if (!v1.size && !v2.size) return null
    if (v1.size > 1 || v2.size > 1) return { kind: "magnet", uri, problem: "This link identifies multiple torrents. Choose a magnet link for one torrent." }
    // Deluge checks for literal lowercase xt=urn:btih: before decoding the link.
    const topics = [...Array.from(v1, hash => "xt=urn:btih:" + hash), ...Array.from(v2, hash => "xt=urn:btmh:" + hash)]
    if (extra.toString()) topics.push(extra.toString())
    return {
        kind: "magnet", uri: "magnet:?" + topics.join("&"),
        name: extra.get("dn") || undefined, hash: [...v1][0] || [...v2][0].slice(4), v2Only: !v1.size,
    }
}

export function readDroppedTransferLink(data: Pick<DataTransfer, "getData">) {
    const text = data.getData("text/uri-list") || data.getData("text/plain")
    const links = text.split(/[\r\n]+/).map(line => line.trim()).filter(line => line && !line.startsWith("#"))
    return links.length === 1 ? readTransferLink(links[0]) : null
}
