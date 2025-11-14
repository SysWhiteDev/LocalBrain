## Localbrain Worker

Run a Localbrain Worker that connects to your Localbrain server (dashboard/API), serves chat completions via Ollama, and transcribes audio with Whisper.

## Index

- [Requirements](#requirements)
- [Configure](#configure)
- [Start the Worker](#start-the-worker)
- [First-time pairing with the server](#first-time-pairing-with-the-server)

## Requirements

- Linux with bash/zsh
- [Bun](https://bun.sh) 1.2+ installed
- [Ollama](https://ollama.com/) running locally or reachable over the network
- Reccomended: NVIDIA GPU and CUDA for hardware accelerated performance

## Configure

1) Copy and edit `.env` in this folder.

Key settings (sensible defaults are already present):

- `WS_SERVER_URL` — Comma‑separated URLs of your Localbrain server(s). Example:  
	`WS_SERVER_URL="http://127.0.0.1:5000,http://127.0.0.2:5000"`
- `OLLAMA_BASE_URL` — Base URL for your Ollama instance. Example:  
	`OLLAMA_BASE_URL="http://localhost:11434"`
- `WHISPER_MODEL` — Whisper model to use (downloads automatically on first run). Options:  
	`large-v3-turbo` (default), `tiny`, `base`, `small`, `medium`, `large`
- `DATABASE_URL` — SQLite database file path for Prisma. Example:  
	`DATABASE_URL="file:./database.db"`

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

You should see logs like “Starting LocalBrain Worker…” and model or system info. If Ollama isn’t reachable, the worker will exit with an error.

## First-time pairing with the server

1) Start the worker with the server endpoints configured. It will appear in the server’s Connections page as a pending request.

3) Click Accept in the server UI. The worker will receive a token automatically and become available for Chat and Whisper.
