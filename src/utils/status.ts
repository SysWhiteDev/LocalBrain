import si from 'systeminformation';
import { ollama } from './ollama';
import db from './db';

export type CurrentJob = 'chat' | 'transcription' | null;

export interface StatusContext {
  workerStartedAt: Date;
  activeChatCompletions: number;
  totalChatRequests: number;
  activeTranscriptions: number;
  totalTranscriptionRequests: number;
  lastChatRequestAt: Date | null;
  lastTranscriptionRequestAt: Date | null;
  busy: boolean;
  currentJob: CurrentJob;
  wsEndpoints: string[];
  connectedServers: number;
}

export async function buildWorkerStatus(ctx: StatusContext) {
  const [osInfo, systemInfo, cpu, mem, load, disks, time, graphics] = await Promise.all([
    si.osInfo().catch(() => null),
    si.system().catch(() => null),
    si.cpu().catch(() => null),
    si.mem().catch(() => null),
    si.currentLoad().catch(() => null),
    si.fsSize().catch(() => []),
    Promise.resolve().then(() => si.time()).catch(() => null),
    si.graphics().catch(() => null),
  ]);

  const diskTotal = (disks || []).reduce((acc: number, d: any) => acc + (d.size || 0), 0);
  const diskUsed = (disks || []).reduce((acc: number, d: any) => acc + (d.used || 0), 0);

  let ollamaConnected = false;
  let ollamaModels: any[] = [];
  let ollamaRunning: any[] = [];
  let ollamaError: string | null = null;
  try {
    const list = await ollama.list();
    ollamaConnected = true;
    ollamaModels = (list.models || []).map((m: any) => ({ name: m.name, size: m.size, modified_at: m.modified_at }));
    if ((ollama as any).ps) {
      const ps = await (ollama as any).ps();
      ollamaRunning = (ps?.models || []).map((m: any) => ({ name: m.name, size: m.size }));
    }
  } catch (e: any) {
    ollamaError = e?.message || String(e);
  }

  const whisperModel = process.env.WHISPER_MODEL || 'large-v3-turbo';

  const hardware = {
    hostname: (osInfo as any)?.hostname,
    platform: (osInfo as any)?.platform,
    distro: (osInfo as any)?.distro,
    release: (osInfo as any)?.release,
    arch: (osInfo as any)?.arch,
    serial: (systemInfo as any)?.serial,
    manufacturer: (systemInfo as any)?.manufacturer,
    model: (systemInfo as any)?.model,
    cpu: cpu ? {
      manufacturer: (cpu as any).manufacturer,
      brand: (cpu as any).brand,
      speed: (cpu as any).speed,
      cores: (cpu as any).cores,
      physicalCores: (cpu as any).physicalCores,
    } : null,
    load: load ? {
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
      utilization: (mem as any)?.total ? Number((((mem as any).active || 0) / (mem as any).total * 100).toFixed(2)) : null,
    } : null,
    disk: {
      total: diskTotal,
      used: diskUsed,
      utilization: diskTotal ? Number(((diskUsed / diskTotal) * 100).toFixed(2)) : null,
      volumes: (disks || []).map((d: any) => ({ fs: d.fs, type: d.type, size: d.size, used: d.used, mount: d.mount }))
    },
    gpu: graphics ? (graphics as any).controllers?.map((g: any) => ({ vendor: g.vendor, model: g.model, vram: g.vram, bus: g.bus })) : [],
    time: {
      current: new Date().toISOString(),
      uptimeSec: Math.floor(process.uptime()),
      systemUptimeSec: (time as any)?.uptime || null,
      startedAt: ctx.workerStartedAt.toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    runtime: {
      pid: process.pid,
      versions: process.versions,
      bun: (process as any).versions?.bun,
      node: process.versions?.node,
    },
  };

  return {
    hardware,
    ollama: {
      connected: ollamaConnected,
      host: (ollama as any)?.config?.host || process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
      error: ollamaError,
      modelsCount: ollamaModels.length,
      models: ollamaModels,
      running: ollamaRunning,
      activeCompletions: ctx.activeChatCompletions,
      totalCompletions: ctx.totalChatRequests,
      lastRequestAt: ctx.lastChatRequestAt?.toISOString() || null,
    },
    whisper: {
      configuredModel: whisperModel,
      activeTranscriptions: ctx.activeTranscriptions,
      totalTranscriptions: ctx.totalTranscriptionRequests,
      lastRequestAt: ctx.lastTranscriptionRequestAt?.toISOString() || null,
      acceleration: process.platform === 'darwin' ? 'metal' : 'auto',
    },
    worker: {
      name: await db.config.findFirst().then(c => c?.workerName || 'Unnamed Worker'),
      id: await db.config.findFirst().then(c => c?.workerId || null),
      wsEndpoints: ctx.wsEndpoints.map(u => u.trim()),
      connectedServers: ctx.connectedServers,
      busy: ctx.busy,
      currentJob: ctx.currentJob,
      env: {
        OLLAMA_BASE_URL: process.env.OLLAMA_BASE_URL,
        WHISPER_MODEL: process.env.WHISPER_MODEL,
      }
    }
  };
}
