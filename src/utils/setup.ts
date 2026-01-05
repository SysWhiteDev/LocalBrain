import { generateUsername } from "unique-username-generator";
import db from "./db";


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
    resolve();
  });
}