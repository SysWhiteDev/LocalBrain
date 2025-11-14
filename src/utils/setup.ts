import { generateUsername } from "unique-username-generator";
import db from "./db";
import { nodewhisper } from 'nodejs-whisper';

export async function setup(): Promise<void> {
  return new Promise(async (resolve) => {
    if (await db.config.count() === 0) {
      console.log("Preparing your LocalBrain Worker for first use...");
      await db.config.create({
        data: {
          workerName: generateUsername(" ")
        },
      });
    }


    try {
      const checkMessage = (await nodewhisper(`${__dirname}/../../audios/transcription_test.mp3`, {
        modelName: process.env.WHISPER_MODEL || "large-v3-turbo",
        autoDownloadModelName: process.env.WHISPER_MODEL || "large-v3-turbo",
        removeWavFileAfterTranscription: true,
      })).replace(/\[.*?\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
      if (checkMessage.toLowerCase().includes("this is a test for whisper transcription")) {
        console.log("✅ Whisper model is set up correctly.");
        resolve();
      } else {
        throw new Error("Unexpected transcription result: " + checkMessage);
      }
    } catch (e) {
      throw new Error("Failed to initialize Whisper model. Please check your setup: " + e);
    }
  });
}