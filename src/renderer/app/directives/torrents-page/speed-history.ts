// Desktop samples store time, download, upload and optionally an outage marker
// and the number of raw observations represented by a historical average.
const DAY = 86400000;

export function validSpeedSample(row: unknown): row is number[] {
    return Array.isArray(row) && row.length >= 3 && row.length <= 5 &&
        row.slice(0, 3).every(value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER) &&
        (row.length < 4 || row[3] === 0 || row[3] === 1) &&
        (row.length < 5 || Number.isSafeInteger(row[4]) && row[4] > 0);
}

// Earlier versions used the profile ID alone. Bind that key to its original
// connection before the first edit so switching back also restores its chart.
export async function historyStorageKey(profileId: string, identity: string, storage: Pick<Storage, "getItem" | "setItem">) {
    const base = "electorrent-deck-history:" + profileId;
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
    const digest = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
    try {
        if (storage.getItem(base) != null) {
            const owner = base + ":owner";
            if (!storage.getItem(owner)) storage.setItem(owner, digest);
            if (storage.getItem(owner) === digest) return base;
        }
    } catch { /* Keep the current chart available in memory when storage is unavailable. */ }
    return base + ":" + digest;
}

function localInterval(time: number, now: number) {
    if (time >= now - 3600000) return 15000;
    return time >= now - DAY ? 60000 : 900000;
}

function addSample(bucket: number[], row: number[]) {
    const total = (bucket[4] || 1) + (row[4] || 1);
    const weight = (row[4] || 1) / total;
    for (let i = 0; i < 3; i++) bucket[i] += (row[i] - bucket[i]) * weight;
    bucket[4] = total;
}

export function compactSpeedHistory(samples: number[][], now: number) {
    const compact: number[][] = [];
    for (const row of samples) {
        if (row[0] < now - 90 * DAY || row[0] > now) continue;
        const interval = localInterval(row[0], now);
        const last = compact[compact.length - 1];
        if (last && interval > 15000 && !row[3] && Math.floor(last[0] / interval) === Math.floor(row[0] / interval)) {
            addSample(last, row);
        } else {
            compact.push([row[0], row[1], row[2], row[3] || 0, row[4] || 1]);
        }
    }
    return compact;
}

export function speedPlot(samples: number[][], now: number, minutes: number, daemonInterval?: number) {
    const span = minutes * 60000;
    const start = now - span;
    const step = span / 600;
    let previous = 0;
    let bucket: number[] | undefined;
    const points: number[][] = [];
    for (const row of samples) {
        if (row[0] < start || row[0] > now) continue;
        const gap = !bucket || row[3] === 1 || row[0] - previous > 2.5 * (daemonInterval || localInterval(previous, now));
        previous = row[0];
        if (gap || !bucket || Math.floor((row[0] - start) / step) !== Math.floor((bucket[0] - start) / step)) {
            bucket = [row[0], row[1], row[2], gap ? 1 : 0, row[4] || 1];
            points.push(bucket);
        } else {
            addSample(bucket, row);
        }
    }
    const max = points.reduce((peak, row) => Math.max(peak, row[1], row[2]), 1) * 1.2;
    const paths = [1, 2].map(index => points.map((row, i) => {
        const x = ((row[0] - start) / span * 700).toFixed(2);
        const y = (110 - row[index] / max * 100).toFixed(2);
        const isolated = row[3] && (i === points.length - 1 || points[i + 1][3]);
        return (row[3] ? 'M' : 'L') + x + ',' + y + (isolated ? 'h0.01' : '');
    }).join(' '));
    const options: Intl.DateTimeFormatOptions = minutes > 2880 ? { month: 'short', day: 'numeric' }
        : { hour: '2-digit', minute: '2-digit', ...(minutes === 1 ? { second: '2-digit' as const } : {}),
            ...(minutes >= 1440 ? { month: 'short' as const, day: 'numeric' as const } : {}) };
    const format = new Intl.DateTimeFormat(undefined, options);
    const labels = [start, start + span / 2, now].map(time => format.format(time));
    return { max, paths, labels, points, start, span };
}

// Inspection follows the same time-bucket averages as the rendered lines.
// Snap to a real observation on either side of a gap, never interpolate an outage.
export function nearestSpeedPoint(points: number[][], time: number) {
    let left = 0, right = points.length;
    while (left < right) {
        const middle = Math.floor((left + right) / 2);
        if (points[middle][0] < time) left = middle + 1;
        else right = middle;
    }
    if (left === 0) return points.length ? 0 : -1;
    if (left === points.length || time - points[left - 1][0] <= points[left][0] - time) return left - 1;
    return left;
}
