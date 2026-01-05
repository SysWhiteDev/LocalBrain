import { writeFile, unlink } from "fs";
import db from './db';
import { io } from 'socket.io-client';
import { nodewhisper } from 'nodejs-whisper';
import si from 'systeminformation';
import { buildWorkerStatus } from './status';
import { ollama } from './ollama';
const workerStartedAt = new Date();
let activeChatCompletions = 0;
let totalChatRequests = 0;
let activeTranscriptions = 0;
let totalTranscriptionRequests = 0;
let lastChatRequestAt: Date | null = null;
let lastTranscriptionRequestAt: Date | null = null;

let busy = false;
let currentJob: 'chat' | 'transcription' | null = null;

let sockets: any[] = [];

const connectToServers = async () => {
    const SERVER_URLS = await db.server.findMany({
        where: { enabled: true }
    }).then(servers => servers.map(s => s.endpoint));

    if (sockets.length > 0) {
        for (const socket of sockets) {
            try {
                socket.disconnect();
            } catch (e) {
                console.warn('[WARN] Failed to disconnect socket:', e);
            }
        }
        sockets.length = 0;
    }

    sockets = await Promise.all(SERVER_URLS.map(async (url) => {
        let server = await db.server.findFirst({
            where: { endpoint: url.trim() }
        });

        const withAuth = <T extends Record<string, any>>(payload: T): T & { authorization: string | null } => ({
            ...payload,
            authorization: server?.token || null,
        });

        const socket = io(url.trim(), {
            autoConnect: true,
            reconnectionAttempts: Infinity,
            reconnectionDelay: 1000,
            transports: ['websocket'],
        });

        socket.on('connect', async () => {
            console.log(`[DEBUG] [✅] WebSocket client connected to ${url.trim()}:`, socket.id);
            socket.emit('connect-worker', withAuth({
                name: await db.config.findFirst().then(c => c?.workerName || 'Unnamed Worker'),
                socketId: socket.id,
                id: await db.config.findFirst().then(c => c?.workerId || null),
            }));
        });

        socket.on('disconnect', (reason: any) => {
            console.log(`[DEBUG] [❌] WebSocket client disconnected from ${url.trim()}:`, reason);
        });

        socket.on('connect_error', (err: any) => {
            console.error(`[DEBUG] [❌] WebSocket connect error to ${url.trim()}:`, err?.message || err);
        });

        socket.on('connection-accepted', async (data: any) => {
            try {
                server = await db.server.upsert({
                    where: { endpoint: url.trim() },
                    update: {
                        name: data.serverName,
                        token: data.token,
                    },
                    create: {
                        name: data.serverName,
                        token: data.token,
                        endpoint: url.trim(),
                        isOwner: await db.server.count() === 0,
                    }
                });
            } catch (e) {
                console.log(e);
                server = await db.server.findFirst({ where: { endpoint: url.trim() } });
            }
            console.log(`[✅] Server "${data.serverName}" registered successfully for ${url.trim()}.`);
        });

        socket.on('chat-completion-request', async (data: any) => {
            try {
                if (busy) {
                    const nowIso = new Date().toISOString();
                    socket.emit('chat-completion-response', withAuth({
                        requestId: data.requestId,
                        status: "busy",
                        response: "Worker is processing another job",
                        meta: {
                            timing: { startedAt: nowIso, completedAt: nowIso, durationMs: 0 },
                            model: { requested: data.model, used: null, responseModel: null },
                            worker: {
                                busy: true,
                                currentJob,
                                activeChatCompletions,
                                totalChatRequests,
                                lastRequestAt: lastChatRequestAt?.toISOString() || null,
                                messageLength: typeof data?.message === 'string' ? data.message.length : null,
                            }
                        },
                    }));
                    console.log(`[DEBUG] [🧠] Rejected chat completion (busy) from ${url.trim()}: ${data.requestId}`);
                    return;
                }

                console.log(`[DEBUG] [🧠] Received chat completion request from ${url.trim()}: ${data.requestId}`);
                busy = true;
                currentJob = 'chat';
                activeChatCompletions++;
                totalChatRequests++;
                lastChatRequestAt = new Date();
                const startedAt = Date.now();
                const startedAtIso = new Date(startedAt).toISOString();
                const chosenModel = data.model || "llama3.1:8b";

                await ollama.pull({ model: chosenModel });

                const response: any = await ollama.chat({
                    model: chosenModel,
                    messages: [{ role: 'user', content: data.message }],
                });

                const completedAt = Date.now();
                const durationMs = completedAt - startedAt;

                const [load, mem] = await Promise.all([
                    si.currentLoad().catch(() => null),
                    si.mem().catch(() => null),
                ]);
                const procMem = process.memoryUsage();

                const evalCount = response?.eval_count ?? null;
                const evalDurationNs = response?.eval_duration ?? null;
                const promptEvalCount = response?.prompt_eval_count ?? null;
                const promptEvalDurationNs = response?.prompt_eval_duration ?? null;
                const loadDurationNs = response?.load_duration ?? null;
                const totalDurationNs = response?.total_duration ?? null;
                const tokensPerSec = evalCount && evalDurationNs
                    ? Number((evalCount / (evalDurationNs / 1e9)).toFixed(2))
                    : null;

                const meta = {
                    timing: {
                        startedAt: startedAtIso,
                        completedAt: new Date(completedAt).toISOString(),
                        durationMs,
                    },
                    model: {
                        requested: data.model,
                        used: chosenModel,
                        responseModel: response?.model || null,
                    },
                    ollama: {
                        created_at: response?.created_at || null,
                        total_duration_ns: totalDurationNs,
                        load_duration_ns: loadDurationNs,
                        prompt_eval_count: promptEvalCount,
                        prompt_eval_duration_ns: promptEvalDurationNs,
                        eval_count: evalCount,
                        eval_duration_ns: evalDurationNs,
                        tokens_per_sec: tokensPerSec,
                    },
                    system: load ? {
                        currentLoad: (load as any).currentLoad,
                        avgLoad: (load as any).avgLoad,
                        cpus: (load as any).cpus?.map((c: any) => ({ load: c.load })) || [],
                    } : null,
                    memory: mem ? {
                        total: (mem as any).total,
                        active: (mem as any).active,
                        used: (mem as any).used,
                        free: (mem as any).free,
                        available: (mem as any).available,
                        utilization: mem?.total ? Number((((mem as any).active || 0) / (mem as any).total * 100).toFixed(2)) : null,
                        process: {
                            rss: procMem.rss,
                            heapUsed: procMem.heapUsed,
                            heapTotal: procMem.heapTotal,
                            external: (procMem as any).external,
                        }
                    } : {
                        process: {
                            rss: procMem.rss,
                            heapUsed: procMem.heapUsed,
                            heapTotal: procMem.heapTotal,
                            external: (procMem as any).external,
                        }
                    },
                    worker: {
                        activeChatCompletions,
                        totalChatRequests,
                        lastRequestAt: lastChatRequestAt?.toISOString() || null,
                        messageLength: typeof data?.message === 'string' ? data.message.length : null,
                    }
                };

                socket.emit('chat-completion-response', withAuth({
                    requestId: data.requestId,
                    status: "ok",
                    response: response?.message?.content,
                    meta,
                }));

                console.log(
                    `[DEBUG] [🧠] Completed chat completion from ${url.trim()}: ${data.requestId} ` +
                    `(duration=${durationMs}ms, model=${meta.model.responseModel || meta.model.used}, ` +
                    `eval_count=${evalCount ?? 'n/a'}, tokens_per_sec=${tokensPerSec ?? 'n/a'})`
                );
            } finally {
                activeChatCompletions = Math.max(0, activeChatCompletions - 1);
                busy = false;
                currentJob = null;
                return;
            }
        });

        socket.on('worker-status-request', async (data: any) => {
            try {
                console.log(`[DEBUG] [📊] Received worker status request from ${url.trim()}: ${data.requestId}`);
                const status = await buildWorkerStatus({
                    workerStartedAt,
                    activeChatCompletions,
                    totalChatRequests,
                    activeTranscriptions,
                    totalTranscriptionRequests,
                    lastChatRequestAt,
                    lastTranscriptionRequestAt,
                    busy,
                    currentJob,
                    wsEndpoints: SERVER_URLS.map(u => u.trim()),
                    connectedServers: sockets.length,
                });

                socket.emit('worker-status-response', withAuth({
                    requestId: data.requestId,
                    status: "ok",
                    response: status,
                }));

                console.log(`[DEBUG] [📊] Completed worker status request from ${url.trim()}: ${data.requestId}`);
            } catch (error) {
                console.error(`[DEBUG] [❌] Error handling worker status request from ${url.trim()}:`, error);
                socket.emit('error', withAuth({
                    requestId: data.requestId,
                    status: "error",
                    response: (error as any).message || 'Unknown error',
                }));
            }
        }
        )

        socket.on('ollama-list-request', async (data: any) => {
            try {
                console.log(`[DEBUG] [📜] Received Ollama list models request from ${url.trim()}: ${data.requestId}`);
                const models = (await ollama.list()).models;

                socket.emit('ollama-list-response', withAuth({
                    requestId: data.requestId,
                    status: "ok",
                    response: {
                        models: models,
                    }
                }));
                console.log(`[DEBUG] [📜] Completed Ollama list models request from ${url.trim()}: ${data.requestId}`);
            } catch (error) {
                console.error(`[DEBUG] [❌] Error handling Ollama list models request from ${url.trim()}:`, error);
                socket.emit('error', withAuth({
                    requestId: data.requestId,
                    status: "error",
                    response: (error as any).message || 'Unknown error',
                }));
            }
        });

        socket.on('ollama-pull-request', async (data: any) => {
            try {
                console.log(`[DEBUG] [📜] Received Ollama pull model request from ${url.trim()}: ${data.requestId}`);
                if (!data.modelTag) {
                    console.error(`[DEBUG] [❌] Missing model tag in Ollama pull model request from ${url.trim()}: ${data.requestId}`);
                    socket.emit('error', withAuth({
                        status: "error",
                        requestId: data.requestId,
                        error: 'Model tag is required',
                    }));
                    return;
                }
                const progressResponse = await ollama.pull({ model: data.modelTag });

                socket.emit('ollama-pull-response', withAuth({
                    requestId: data.requestId,
                    status: "ok",
                    response: progressResponse
                }));

                console.log(`[DEBUG] [📜] Completed Ollama pull model request from ${url.trim()}: ${data.requestId}`);
            } catch (error) {
                console.error(`[DEBUG] [❌] Error handling Ollama pull model request from ${url.trim()}:`, error);
                socket.emit('ollama-pull-response', withAuth({
                    requestId: data.requestId,
                    status: "error",
                    response: (error as any).message || 'Unknown error',
                }));
            }
        });

        socket.on('transcription-request', async (data: any) => {
            try {
                if (busy) {
                    const nowIso = new Date().toISOString();
                    socket.emit('transcription-response', withAuth({
                        requestId: data.requestId,
                        status: "busy",
                        response: 'Worker is processing another job',
                        meta: {
                            timing: { startedAt: nowIso, completedAt: nowIso, durationMs: 0 },
                            model: {
                                requested: process.env.WHISPER_MODEL || "large-v3-turbo",
                                used: null,
                                responseModel: null,
                            },
                            worker: {
                                busy: true,
                                currentJob,
                                activeTranscriptions,
                                totalTranscriptionRequests,
                                lastRequestAt: lastTranscriptionRequestAt?.toISOString() || null,
                            }
                        },
                    }));
                    console.log(`[DEBUG] [🎤] Rejected transcription (busy) from ${url.trim()}: ${data.requestId}`);
                    return;
                }

                console.log(`[DEBUG] [🎤] Received transcription request from ${url.trim()}: ${data.requestId}`);
                busy = true;
                currentJob = 'transcription';
                activeTranscriptions++;
                totalTranscriptionRequests++;
                lastTranscriptionRequestAt = new Date();
                const startedAt = Date.now();
                const startedAtIso = new Date(startedAt).toISOString();

                const audioBuffer = Buffer.from(data.audio, 'base64');
                const audioBytes = audioBuffer.length;
                const wavPath = `${__dirname}/../../audios/${data.requestId}.wav`;

                await new Promise<void>((resolve, reject) => {
                    writeFile(wavPath, audioBuffer, (err) => {
                        if (err) {
                            console.log("ERROR WHILE SAVING AUDIO:", err);
                            reject(err);
                        } else {
                            setTimeout(() => {
                                resolve();
                            }, 2000);
                        }
                    });
                });

                const response = (await nodewhisper(wavPath, {
                    modelName: process.env.WHISPER_MODEL || "large-v3-turbo",
                    autoDownloadModelName: process.env.WHISPER_MODEL || "large-v3-turbo",
                    removeWavFileAfterTranscription: true,
                    withCuda: true,
                    logger: { log: () => { }, error: () => { }, debug: () => { } },
                    whisperOptions: {
                        outputInCsv: false,
                        outputInJson: false,
                        outputInJsonFull: false,
                        outputInLrc: false,
                        outputInSrt: false,
                        outputInText: false,
                        outputInVtt: false,
                        outputInWords: false,
                        translateToEnglish: false,
                        wordTimestamps: false,
                        timestamps_length: 0,
                        splitOnWord: false,
                    },
                })).replace(/\[.*?\]/g, '')
                    .replace(/\s+/g, ' ')
                    .trim();

                const completedAt = Date.now();
                const durationMs = completedAt - startedAt;

                const [load, mem] = await Promise.all([
                    si.currentLoad().catch(() => null),
                    si.mem().catch(() => null),
                ]);
                const procMem = process.memoryUsage();

                const meta = {
                    timing: {
                        startedAt: startedAtIso,
                        completedAt: new Date(completedAt).toISOString(),
                        durationMs,
                    },
                    model: {
                        requested: process.env.WHISPER_MODEL || "large-v3-turbo",
                        used: process.env.WHISPER_MODEL || "large-v3-turbo",
                        responseModel: null,
                    },
                    whisper: {
                        acceleration: process.platform === 'darwin' ? 'metal' : 'auto',
                        withCuda: true,
                        audioBytes,
                        responseLength: typeof response === 'string' ? response.length : null,
                    },
                    system: load ? {
                        currentLoad: (load as any).currentLoad,
                        avgLoad: (load as any).avgLoad,
                        cpus: (load as any).cpus?.map((c: any) => ({ load: c.load })) || [],
                    } : null,
                    memory: mem ? {
                        total: (mem as any).total,
                        active: (mem as any).active,
                        used: (mem as any).used,
                        free: (mem as any).free,
                        available: (mem as any).available,
                        utilization: mem?.total ? Number((((mem as any).active || 0) / (mem as any).total * 100).toFixed(2)) : null,
                        process: {
                            rss: procMem.rss,
                            heapUsed: procMem.heapUsed,
                            heapTotal: procMem.heapTotal,
                            external: (procMem as any).external,
                        }
                    } : {
                        process: {
                            rss: procMem.rss,
                            heapUsed: procMem.heapUsed,
                            heapTotal: procMem.heapTotal,
                            external: (procMem as any).external,
                        }
                    },
                    worker: {
                        activeTranscriptions,
                        totalTranscriptionRequests,
                        lastRequestAt: lastTranscriptionRequestAt?.toISOString() || null,
                    }
                };

                socket.emit('transcription-response', withAuth({
                    requestId: data.requestId,
                    status: "ok",
                    response: response,
                    meta,
                }));
                unlink(`${__dirname}/audios/${data.requestId}.wav`, () => { });
                console.log(`[DEBUG] [🎤] Completed transcription request from ${url.trim()}: ${data.requestId}`);
            } finally {
                activeTranscriptions = Math.max(0, activeTranscriptions - 1);
                busy = false;
                currentJob = null;
                return;
            }
        });

        return socket;
    }));
}

export default connectToServers;
export { sockets };