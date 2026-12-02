import { parentPort, workerData } from "node:worker_threads"
import { inspectDelugeTorrent } from "./torrent-metadata"

// Only the main process has an authenticated daemon connection.
const getVersion = () => new Promise<string>((resolve, reject) => {
    parentPort.once("message", reply => reply.error ? reject(new Error(reply.error)) : resolve(reply.version))
    parentPort.postMessage({ needsVersion: true })
})

inspectDelugeTorrent(workerData, getVersion).then(
    metadata => parentPort.postMessage({ metadata }),
    error => parentPort.postMessage({ error: error instanceof Error ? error.message : String(error) }),
).finally(() => parentPort.close())
