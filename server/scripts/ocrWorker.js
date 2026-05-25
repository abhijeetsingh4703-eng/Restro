/**
 * OCR Worker — run by menuAnalyzerController via child_process.fork()
 * Receives imageData via IPC message, sends back extracted items.
 * Isolated so Tesseract crashes don't kill the main server.
 */
const menuAnalyzer = require('../utils/menuAnalyzer');

process.on('message', async ({ imageData }) => {
  try {
    const result = await menuAnalyzer.analyzeMenuImage(imageData);
    process.send({ success: true, items: result.items, rawText: result.rawText });
  } catch (err) {
    process.send({ success: false, error: err.message });
  } finally {
    process.exit(0);
  }
});
