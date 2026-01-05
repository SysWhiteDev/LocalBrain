import { Router } from "express";
import connectToServers from "../utils/server";
const path = require("path");
const fs = require("fs").promises;
import os from "os";
import { promisify } from "util";
import { exec } from "child_process";
import db from "../utils/db";

const webAdminRouter = Router();

webAdminRouter.get("/public/:path", async (req, res) => {
    const publicDir = path.join(__dirname, ".", "public", req.params.path);
    try {
        const file = await fs.readFile(publicDir);
        res.send(file);
    } catch (err) {
        res.status(500).json({ error: "Unable to read public directory" });
    }
});


webAdminRouter.get("/", async (req, res) => {
    const execAsync = promisify(exec);

    const cpus = os.cpus();

    const cpuCount = cpus.length;
    const cpuModel = cpus[0]?.model;
    const cpuSpeed = cpus[0]?.speed;

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;

    let storage = {};
    try {
        const { stdout } = await execAsync("df -k /");
        const lines = stdout.trim().split("\n");
        const parts = lines[1]?.split(/\s+/);
        storage = {
            total: parts && parts[1] !== undefined ? parseInt(parts[1], 10) * 1024 : 0,
            used: parts && parts[2] !== undefined ? parseInt(parts[2], 10) * 1024 : 0,
            available: parts && parts[3] !== undefined ? parseInt(parts[3], 10) * 1024 : 0,
        };
    } catch (e) {
        storage = { error: "Unable to determine storage" };
    }

    type CpuTimes = {
        user: number;
        nice: number;
        sys: number;
        idle: number;
        irq: number;
        [key: string]: number;
    };

    function getCpuUsageSample(): CpuTimes[] {
        return os.cpus().map(cpu => ({ ...cpu.times }));
    }

    function calculateCpuUsage(start: CpuTimes[], end: CpuTimes[]): number[] {
        return start.map((startTimes, idx) => {
            const endTimes = end[idx];
            if (!endTimes) return 0;
            const idle = endTimes.idle - startTimes.idle;
            const total = Object.keys(endTimes).reduce((acc, key) => acc + ((endTimes[key] ?? 0) - (startTimes[key] ?? 0)), 0);
            const usage = total === 0 ? 0 : (1 - idle / total) * 100;
            return Number(usage.toFixed(2));
        });
    }

    const cpuUsage = await (async () => {
        const startSample = getCpuUsageSample();
        await new Promise(r => setTimeout(r, 100));
        const endSample = getCpuUsageSample();
        const usages = calculateCpuUsage(startSample, endSample);
        return os.cpus().map((cpu, idx) => ({
            core: idx,
            model: cpu.model,
            speed: cpu.speed,
            usage: usages[idx],
        }));
    })();

    const workerConfig = await db.config.findFirst();
    const info = {
        workerName: workerConfig?.workerName || "Unnamed Worker",
        workerId: workerConfig?.workerId || "N/A",
    }

    const status = {
        info,
        cpu: { count: cpuCount, model: cpuModel, speed: cpuSpeed, cores: cpuUsage },
        ram: { total: totalMem, used: usedMem, free: freeMem },
        storage,
    };

    res.render("index.j2", { status });
});

webAdminRouter.get("/secretary-services", async (req, res) => {
    const servers = await db.server.findMany({
        where: {
            name: { not: null },
            token: { not: null },
        }
    });
    const pendingServers = await db.server.findMany({
        where: {
            name: null,
            token: null,
        }
    })
    res.render("secretaryServices.j2", { servers: servers.length > 0 ? servers : null, pendingServers: pendingServers.length > 0 ? pendingServers : null });
})

webAdminRouter.post("/secretary-services", async (req, res) => {
    const { action } = req.body;
    if (action === "add-server") {
        const { ["target-server-url"]: targetServerUrl } = req.body;
        const existingServer = await db.server.findFirst({
            where: { endpoint: targetServerUrl.trim() }
        });
        if (existingServer) {
            res.status(400).send(`
            <p>Server exists already</p>
            <button onclick="window.history.back()">Go Back</button>
        `);
            return;
        }
        await db.server.create({
            data: {
                endpoint: targetServerUrl.trim()
            }
        });
        await connectToServers();
        res.redirect("/secretary-services");
        return;
    }
    else if (action === "toggle-server") {
        const { ["server-id"]: serverId } = req.body;
        const server = await db.server.findUnique({
            where: { id: parseInt(serverId, 10) }
        });
        if (!server) {
            res.status(400).send(`
            <p>Server not found</p>
            <button onclick="window.history.back()">Go Back</button>
        `);
            return;
        }
        await db.server.update({
            where: { id: parseInt(serverId, 10) },
            data: { enabled: !server.enabled }
        });
        await connectToServers();
        res.redirect("/secretary-services");
        return;
    }
    else if (action === "delete-server") {
        const { ["server-id"]: serverId } = req.body;
        const server = await db.server.findUnique({
            where: { id: parseInt(serverId, 10) }
        });
        if (!server) {
            res.status(400).send(`
            <p>Server not found</p>
            <button onclick="window.history.back()">Go Back</button>
        `);
            return;
        }
        await db.server.delete({
            where: { id: parseInt(serverId, 10) }
        });
        await connectToServers();
        res.redirect("/secretary-services");
        return;
    }
    else if (action === "cancel-server") {
        const { ["server-id"]: serverId } = req.body;
        const server = await db.server.findUnique({
            where: { id: parseInt(serverId, 10) }
        });
        if (!server) {
            res.status(400).send(`
            <p>Server not found</p>
            <button onclick="window.history.back()">Go Back</button>
        `);
            return;
        }
        const isServerPending = await db.server.findFirst({
            where: {
                name: null,
                token: null,
                id: parseInt(serverId, 10)
            }
        })
        if (!isServerPending) {
            res.status(400).send(`
            <p>The server has already accepted the connection.</p>
            <button onclick="window.history.back()">Go Back</button>
        `);
            return;
        }
        await db.server.delete({
            where: { id: parseInt(serverId, 10) }
        });
        await connectToServers();
        res.redirect("/secretary-services");
        return;
    }
    else {
        res.status(400).send("Invalid action, please double check your request and try again.");
    }
})


export default webAdminRouter;