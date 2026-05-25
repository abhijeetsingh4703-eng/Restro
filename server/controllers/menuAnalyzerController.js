const { fork } = require('child_process');
const https = require('https');
const path = require('path');
const menuAnalyzer = require('../utils/menuAnalyzer');

function normalizeCategory(raw) {
  const c = String(raw || '').toLowerCase().trim();
  if (c.includes('starter') || c.includes('appetizer') || c.includes('snack')) return 'starters';
  if (c.includes('biryani') || c.includes('rice') || c.includes('pulao')) return 'rice-biryani';
  if (c.includes('main') || c.includes('curry') || c.includes('gravy')) return 'main-course';
  if (c.includes('bread') || c.includes('roti') || c.includes('naan') || c.includes('paratha')) return 'breads';
  if (c.includes('soup')) return 'soups';
  if (c.includes('salad') || c.includes('raita')) return 'salads';
  if (c.includes('dessert') || c.includes('sweet')) return 'desserts';
  if (c.includes('drink') || c.includes('beverage') || c.includes('juice') ||
      c.includes('coffee') || c.includes('tea') || c.includes('lassi') || c.includes('shake')) return 'drinks';
  if (c.includes('special') || c.includes('chef')) return 'specials';
  if (c.includes('side')) return 'sides';
  if (c && !c.includes(' ') && c.length < 30) return c;
  return 'main-course';
}

/**
 * Run the original multi-pass Tesseract OCR in an isolated child process.
 * If the worker crashes, the main server survives.
 * Timeout: 90 seconds.
 */
function runOCRInWorker(imageData) {
  return new Promise((resolve, reject) => {
    const workerPath = path.join(__dirname, '../scripts/ocrWorker.js');
    const child = fork(workerPath, [], { silent: true });

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('OCR timed out after 90s'));
    }, 90000);

    child.on('message', (msg) => {
      clearTimeout(timer);
      if (msg.success) resolve({ items: msg.items || [], rawText: msg.rawText || '' });
      else reject(new Error(msg.error || 'OCR worker failed'));
    });

    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('exit', (code) => {
      if (code !== 0) { clearTimeout(timer); reject(new Error(`OCR worker exited with code ${code}`)); }
    });

    child.send({ imageData });
  });
}

/**
 * Use Pollinations.ai text API to refine raw OCR text into structured menu items.
 * This is used POST-OCR to improve parsing, NOT as an image-to-text step.
 */
function refineWithAI(rawText) {
  return new Promise((resolve, reject) => {
    const prompt = `You are a data-entry expert strictly extracting menu items from messy OCR text.
Your task is to find EVERY SINGLE DISH listed in the text and format it into a JSON array.

CRITICAL INSTRUCTIONS:
1. Extract ALL dishes visible in the text. There are likely 20+ dishes. DO NOT SKIP ANY.
2. If a dish doesn't have a price, set price to 0.
3. Correct spelling mistakes (e.g. "Chiken" -> "Chicken", "Pulav" -> "Pulao").
4. Output NOTHING but the raw JSON array.

Example Output Format:
[{"name":"Chicken 65","price":200,"category":"starters","description":"","isVeg":false,"prepTime":15}]

OCR TEXT TO PROCESS:
${rawText.substring(0, 5000)}`;

    const body = JSON.stringify({
      model: 'openai',
      messages: [{ role: 'system', content: prompt }],
      seed: 42,
      jsonMode: true
    });

    const req = https.request({
      hostname: 'text.pollinations.ai',
      path: '/',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const match = data.match(/\[[\s\S]*\]/);
          if (!match) return reject(new Error('No JSON in AI response'));
          const items = JSON.parse(match[0]);
          if (!Array.isArray(items) || items.length === 0) return reject(new Error('Empty AI response'));
          resolve(items);
        } catch (e) { reject(e); }
      });
    });
    req.setTimeout(45000, () => { req.destroy(); reject(new Error('AI refinement timed out')); });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function validateItems(items) {
  return items
    .filter(i => i.name && String(i.name).trim().length >= 2)
    .map(i => ({
      name: String(i.name).trim(),
      price: Math.round(parseFloat(i.price || 0) * 100) / 100,
      category: normalizeCategory(i.category),
      description: String(i.description || '').trim(),
      isVeg: Boolean(i.isVeg),
      prepTime: Math.max(5, Math.min(45, parseInt(i.prepTime) || 15)),
    }));
}

// ── POST /api/menu/analyze ────────────────────────────────────────────────────
exports.analyzeMenuImage = async (req, res) => {
  // Prevent socket timeout for long OCR operations
  req.socket.setKeepAlive(true);
  req.socket.setTimeout(0);

  try {
    const { imageData } = req.body;
    if (!imageData) return res.status(400).json({ message: 'Image data is required' });

    console.log('[MenuAnalyzer] Image received, size:', Math.round(imageData.length * 0.75 / 1024), 'KB');

    let extractedItems = [];
    let rawOCRText = '';
    let method = 'unknown';

    // ── Step 1: Python API (if running) ──────────────────────────────────
    try {
      const http = require('http');
      const pyResult = await new Promise((resolve, reject) => {
        const payload = JSON.stringify({ imageData });
        const r = http.request({
          hostname: '127.0.0.1', port: 8765, path: '/analyze-image', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
        }, (res2) => {
          let d = ''; res2.on('data', c => d += c);
          res2.on('end', () => { try { resolve({ status: res2.statusCode, body: JSON.parse(d) }); } catch { reject(new Error('bad JSON')); } });
        });
        r.setTimeout(3000, () => { r.destroy(); reject(new Error('timeout')); });
        r.on('error', reject); r.write(payload); r.end();
      });
      if (pyResult.status === 200 && Array.isArray(pyResult.body.items) && pyResult.body.items.length > 0) {
        extractedItems = pyResult.body.items;
        method = 'python-api';
        console.log('[MenuAnalyzer] Python API:', extractedItems.length, 'items');
      }
    } catch { /* not running */ }

    // ── Step 2: Multi-pass Tesseract OCR (in isolated child process) ──────
    if (extractedItems.length === 0) {
      console.log('[MenuAnalyzer] Running Tesseract OCR in child process...');
      try {
        const ocrResult = await runOCRInWorker(imageData);
        if (ocrResult.items.length > 0 || ocrResult.rawText) {
          extractedItems = ocrResult.items;
          rawOCRText = ocrResult.rawText;
          method = 'tesseract';
          console.log('[MenuAnalyzer] Tesseract extracted:', extractedItems.length, 'items. Raw text length:', rawOCRText.length);
        } else {
          console.warn('[MenuAnalyzer] Tesseract found 0 items and no text');
        }
      } catch (err) {
        console.warn('[MenuAnalyzer] Tesseract worker failed:', err.message);
      }
    }

    // ── Step 3: AI Refinement (if OCR extracted text) ─────────────────────
    if (method === 'tesseract' && rawOCRText && rawOCRText.length > 50) {
      try {
        console.log('[MenuAnalyzer] Attempting AI refinement on OCR text...');
        const aiItems = await refineWithAI(rawOCRText);
        
        // Only use AI items if it extracted a reasonable amount compared to raw OCR
        if (aiItems.length >= Math.max(1, extractedItems.length * 0.7)) {
          extractedItems = aiItems;
          method = 'tesseract+ai';
          console.log('[MenuAnalyzer] AI refinement successful:', extractedItems.length, 'items');
        } else {
          console.log('[MenuAnalyzer] AI dropped too many items (', aiItems.length, 'vs', extractedItems.length, '), ignoring AI output.');
        }
      } catch (err) {
        console.warn('[MenuAnalyzer] AI refinement failed, using raw OCR items:', err.message);
      }
    }

    // ── Validation & Filtering ────────────────────────────────────────────
    const validated = validateItems(extractedItems);

    if (validated.length === 0) {
      return res.status(422).json({
        message: 'Could not extract menu items. Try a clearer, well-lit photo with readable text, or use the text import option.',
      });
    }

    const missing = validated.filter(i => i.price === 0).length;
    console.log('[MenuAnalyzer] Done via', method, '—', validated.length, 'items,', missing, 'need prices');

    return res.json({
      items: validated,
      count: validated.length,
      missingPrices: missing,
      method,
      message: missing > 0
        ? `Extracted ${validated.length} items — please fill in prices for ${missing} item(s)`
        : `Successfully extracted ${validated.length} menu items`,
    });

  } catch (error) {
    console.error('[MenuAnalyzer] Unexpected error:', error.message);
    return res.status(500).json({
      message: 'Failed to analyze menu image. Please try again or add items manually.',
      error: error.message,
    });
  }
};

// ── POST /api/menu/analyze-text ──────────────────────────────────────────────
exports.analyzeMenuText = async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || !text.trim()) return res.status(400).json({ message: 'Menu text is required' });

    console.log('[MenuAnalyzer] Text analysis, length:', text.length);

    let items = [];

    // Try AI refinement first for text (fast, no OCR needed)
    try {
      items = await refineWithAI(text);
      console.log('[MenuAnalyzer] AI text extraction:', items.length, 'items');
    } catch {
      // Fall back to regex parser
      items = menuAnalyzer.analyzeMenuText(text);
      console.log('[MenuAnalyzer] Regex text extraction:', items.length, 'items');
    }

    const validated = validateItems(items);
    if (validated.length === 0) {
      return res.status(400).json({ message: 'No menu items could be extracted. Check the format and try again.' });
    }

    return res.json({
      items: validated,
      count: validated.length,
      message: `Successfully extracted ${validated.length} menu items`,
    });
  } catch (error) {
    console.error('[MenuAnalyzer] analyzeMenuText error:', error.message);
    return res.status(500).json({ message: 'Failed to analyze menu text.', error: error.message });
  }
};
