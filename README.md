# LocalBrain Worker

## Purpose

This project exists so you can treat **local large language models**—running on your own Linux machines—as **one coordinated fleet** instead of a bag of unrelated endpoints.

**LocalBrain Worker was developed specifically for [NVIDIA Jetson](https://developer.nvidia.com/embedded-computing) devices**—embedded Linux modules and developer kits with an integrated NVIDIA GPU, well suited to running **Ollama** and **Whisper** at the edge without sending data to a third-party cloud. The same design also works on **other self-hosted Linux machines** you control, for example conventional workstations or compact PCs (including **Kimi-class** setups).

On each host, the worker registers with a **LocalBrain server** (dashboard/API). **External clients** then talk to that server, which can **route work** to whichever workers have paired and are online.

The idea is a **homemade LLM cluster**: several private LLM nodes, **no dependency on a third-party inference cloud** for routing, with a single place to accept jobs and pool capacity—while each worker still runs models and speech workloads **on local hardware** you operate.

## Technical overview

- **Role:** A long-running **worker** connects to configured LocalBrain server URLs over **WebSockets** (`socket.io-client`), completes pairing, then handles events such as **chat completions** (delegated to **Ollama** via `OLLAMA_BASE_URL`) and **audio transcription** (**Whisper** through `nodejs-whisper`, with GPU-oriented options on Linux—for example **CUDA** on x86 desktops or the Jetson stack on **NVIDIA Jetson**).
- **Local persistence:** **SQLite** via **Prisma** stores worker name/identity, enabled server endpoints, pairing **tokens**, and admin credentials. There is no separate distributed datastore in this component.
- **Operator UI:** A lightweight **Express** app (default **`WEBADMIN_PORT`**, often `4000`) with **Nunjucks** templates provides local administration—for example adding server endpoints before pairing.
- **Runtime:** **Bun** 1.2+; the documentation and tooling assume **Linux** with a normal shell (including **64-bit ARM** on Jetson where Bun and dependencies are supported). **Ollama** must be reachable from the worker; **GPU acceleration** is recommended for Whisper and larger models.

The sections below are the practical steps to configure, run, and pair the worker.

## Index

- [Purpose](#purpose)
- [Technical overview](#technical-overview)
- [Requirements](#requirements)
- [Configure](#configure)
- [Start the Worker](#start-the-worker)
- [First-time pairing with the server](#first-time-pairing-with-the-server)
- [License](#license)

## Requirements

- Linux with bash/zsh
- [Bun](https://bun.sh) 1.2+ installed
- [Ollama](https://ollama.com/) running locally or reachable over the network
- Recommended: NVIDIA GPU and CUDA for hardware accelerated performance

## Configure

1) Copy and edit `.env` in this folder.

Key settings (sensible defaults are already present):

- `OLLAMA_BASE_URL` — Base URL for your Ollama instance. Example:  
	`OLLAMA_BASE_URL="http://localhost:11434"`
- `WHISPER_MODEL` — Whisper model to use (downloads automatically on first run). Options:  
	`large-v3-turbo` (default), `tiny`, `base`, `small`, `medium`, `large`
- `DATABASE_URL` — SQLite database file path for Prisma. Example:  
	`DATABASE_URL="file:./database.db"`

NOTE: You can connect to a Localbrain server in the administration dashboard once the worker is running.

## Start the Worker

```bash
# Install dependencies and download Whisper model
# NOTE: You could be prompted to choose which model to download, make sure to download the same one as configured in the WHISPER_MODEL env variable
bun install

# Initialize the local SQLite database (creates tables)
bun run db

# Run the worker (foreground)
bun run start

# Or run in watch mode during development
bun run dev
```

## First-time pairing with the server

1) Start the worker

2) Add the server in the "SecretaryServices" tab

3) Click Accept on the server dashboard. The worker will receive a token automatically and become available for Chat and Whisper.

## License

This program is **free software** licensed under the **GNU Affero General Public License v3.0** (**AGPL-3.0**). The complete license text is in the [`LICENSE`](LICENSE) file in this repository.

AGPL-3.0 is a **strong copyleft** license: among other conditions, if you run a **modified** version as a **network service**, users interacting with it must be able to receive the corresponding **source code** under the same license. That aligns with keeping improvements to “server-side” LLM routing and worker logic available to the community.

**Non-commercial emphasis:** The authors **primarily intend** this project for **non-commercial**, **self-hosted**, and **educational** use—personal labs, research, and hobby **LLM clusters** on hardware you own. Please read [`LICENSE`](LICENSE) carefully before use or redistribution.

**Legal notice (not legal advice):** AGPL-3.0 **does not, by itself, forbid** all commercial activity: some commercial uses are **permitted** if **all** AGPL obligations are met. A **“non-commercial only”** rule is **not** the same as “AGPL-3.0 alone.” If you need **strict** commercial prohibition or a **proprietary** license exception, you must arrange that **separately** (e.g. additional terms from the copyright holders or another license grant).
