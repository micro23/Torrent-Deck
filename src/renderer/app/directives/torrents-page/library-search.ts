import type { Torrent } from "@renderer/app/bittorrent/abstracttorrent";

type Transfer = Torrent & { trackerHost?: string; tracker?: string; seedingTime?: number; reportsLongEta?: boolean };
type Match = (torrent: Transfer) => boolean;

const normalize = (value?: string) => String(value ?? "").normalize("NFC").toLowerCase();
const state = (t: Transfer) => t.manualStatusText?.() || t.statusText?.() || t.statusMessage;
const tracker = (t: Transfer) => t.trackerHost || t.tracker || "";

export function searchFields(t: Transfer) {
    return [t.name, t.decodedName, t.hash, tracker(t), t.savePath, t.statusText?.(), state(t), t.label];
}

const textFields: Record<string, (t: Transfer) => string> = {
    name: t => [t.name, t.decodedName].join("\n"),
    hash: t => t.hash,
    tracker,
    state,
    path: t => t.savePath,
    label: t => t.label,
};

const bytes: Record<string, number> = { b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3, tb: 1024 ** 4 };
const seconds: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
const numericFields: Record<string, keyof Transfer> = {
    size: "size", uploaded: "uploaded", down: "downloadSpeed", up: "uploadSpeed",
    eta: "eta", seeded: "seedingTime", ratio: "ratio", progress: "percent", queue: "torrentQueueOrder",
    seeds: "seedsInSwarm", peers: "peersInSwarm", "connected-seeds": "seedsConnected", "connected-peers": "peersConnected",
};
const comparisons: Record<string, (a: number, b: number) => boolean> = {
    "=": (a, b) => a === b,
    ">": (a, b) => a > b,
    ">=": (a, b) => a >= b,
    "<": (a, b) => a < b,
    "<=": (a, b) => a <= b,
};

function numericMatch(token: string): Match | undefined {
    const parsed = /^([a-z-]+):(>=?|<=?|=)?(\d+(?:\.\d+)?|\.\d+)(%|[smhd]|(?:[kmgt]i?)?b(?:\/s)?)?$/.exec(token);
    if (!parsed || !Object.prototype.hasOwnProperty.call(numericFields, parsed[1])) return;
    const [, field, operator = "=", amount, suffix = ""] = parsed;
    const speed = field === "down" || field === "up";
    const isBytes = speed || field === "size" || field === "uploaded";
    const isDuration = field === "eta" || field === "seeded";
    if (suffix.endsWith("/s") && !speed) return;
    const unit = suffix.replace("ib", "b").replace("/s", "");
    if (suffix && !(isDuration && seconds[unit]) && !(isBytes && bytes[unit]) && !(field === "progress" && unit === "%")) return;

    // Torrent uses per-mille progress and one-based queue positions across clients.
    const threshold = Number(amount) * (field === "progress" ? 10 : bytes[unit] || seconds[unit] || 1);
    if (!Number.isFinite(threshold)) return;
    const key = numericFields[field];
    const compare = comparisons[operator];
    return torrent => {
        const value = torrent[key];
        if (typeof value !== "number" || value < 0 || !(Number.isFinite(value) || (field === "ratio" && value === Infinity))) return false;
        if (field === "queue" && (!Number.isSafeInteger(value) || value === 0)) return false;
        if (field === "eta" && (!Number.isInteger(value) || value === 0 || value >= (torrent.reportsLongEta ? 31557600 : 2592001))) return false;
        if (field === "progress" && value > 1000) return false;
        if ((field.endsWith("peers") || field.endsWith("seeds")) && !Number.isInteger(value)) return false;
        return compare(value, threshold);
    };
}

// Only structured queries bypass the cached fuzzy search. Re-evaluate metrics
// against each snapshot even when no names or labels have changed.
export function compileLibraryQuery(query: string): Match | undefined {
    const tokens = normalize(query).match(/-?(?:(?:name|tracker|hash|state|path|label):)?"[^"]*"?|\S+/gu) || [];
    if (!tokens.some(token => /^(-.|"|(?:name|tracker|hash|state|path|label):.|is:transferring$)/.test(token) || numericMatch(token))) return;
    const terms = tokens.map(raw => {
        const exclude = raw.startsWith("-") && raw.length > 1;
        const token = exclude ? raw.slice(1) : raw;
        let test: Match | undefined = numericMatch(token);
        if (token === "is:transferring") {
            test = t => [t.downloadSpeed, t.uploadSpeed].some(rate => Number.isFinite(rate) && rate > 0);
        }
        if (!test) {
            const field = /^(name|tracker|hash|state|path|label):(.+)$/.exec(token);
            const value = (field ? field[2] : token).replace(/^"|"$/g, "");
            if (!field) test = t => normalize(searchFields(t).join(" ")).includes(value);
            else if (field[1] === "state" && /^".+"$/.test(field[2])) test = t => normalize(state(t)) === value;
            else test = t => normalize(textFields[field[1]](t)).includes(value);
        }
        return (t: Transfer) => test(t) !== exclude;
    });
    return t => terms.every(match => match(t));
}

export function selectionTotals(rows: readonly Transfer[]) {
    const sum = (total: number | null, value: number) =>
        total === null || !Number.isFinite(value) || value < 0 ? null : total + value;
    let size: number | null = 0, down: number | null = 0, up: number | null = 0;
    for (const row of rows) {
        size = sum(size, row.size);
        down = sum(down, row.downloadSpeed);
        up = sum(up, row.uploadSpeed);
    }
    return { size, down, up };
}
