import { checkOllamaConnection } from './src/utils/ollama';
import { checkWhisperConnection } from './src/utils/whisper';
import connectToServers from './src/utils/server';
import { setup } from './src/utils/setup';
import webAdminRouter from "./src/webadmin";
import authRouter, { authMiddleware } from './src/webadmin/auth';
import cookieParser from 'cookie-parser';

console.log("   __                 _____           _    \r\n  / /  ___  _______ _/ / _ )_______ _(_)__ \r\n / /__/ _ \\/ __/ _ `/ / _  / __/ _ `/ / _ \\\r\n/____/\\___/\\__/\\_,_/_/____/_/  \\_,_/_/_//_/\r\n                                           ");
await setup();

console.log(`\nStarting LocalBrain Worker...\n`);


const express = require('express');
const app = express();
const PORT = process.env.WEBADMIN_PORT || 4000;

app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(authMiddleware);

app.use("/", webAdminRouter);
app.use("/auth", authRouter);

const nunjucks = require('nunjucks');
nunjucks.configure(`${process.cwd()}/src/webadmin/views`, {
  autoescape: true,
  express: app
});

app.listen(PORT, () => {
  console.log(`[INFO] Administration dashboard is running at http://127.0.0.1:${PORT}`);
  (async () => {
    await checkOllamaConnection();
    await checkWhisperConnection();
  })();
  connectToServers();
});

