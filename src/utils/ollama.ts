import { Ollama } from 'ollama';

const ollama = new Ollama({
    host: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
});

function checkOllamaConnection(): Promise<void> {
    return ollama.list().then((content) => {
        const models = content.models;
        console.log(`🤖 Downloaded models (${models.length}):`);
        models.forEach((model, i) => {
            console.log(`${i + 1}. ${model.name} [${model.digest}]`);
        });
        console.log("\n");
    }).catch((error: Error) => {
        console.error("Couldn't connect to Ollama:", error.message);
        process.exit(1);
    });
}

export { ollama, checkOllamaConnection };