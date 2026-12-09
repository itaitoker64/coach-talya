// Vercel serverless function: forwards a Gemini generateContent request using the key
// stored on the deployment. The browser calls /api/ai and never sees the key.
//
// Environment variables (Vercel → Project → Settings → Environment Variables):
//   GEMINI_API_KEY  required
//   APP_PASSCODE    optional; when set, requests must send it in the x-app-passcode header,
//                   so a stranger who finds the URL cannot spend the key
//   GEMINI_MODEL    optional; defaults to gemini-2.5-flash

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Use POST' });
    return;
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    res.status(500).json({ error: 'GEMINI_API_KEY is not set on the deployment' });
    return;
  }
  const passcode = process.env.APP_PASSCODE;
  if (passcode && req.headers['x-app-passcode'] !== passcode) {
    res.status(401).json({ error: 'passcode' });
    return;
  }

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  let last = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const upstream = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body,
      });
      const text = await upstream.text();
      // Overloaded or a transient server error: wait and try again.
      if ((upstream.status === 500 || upstream.status === 503) && attempt < 2) {
        last = { status: upstream.status, text };
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      res.status(upstream.status).setHeader('Content-Type', 'application/json').send(text);
      return;
    } catch (e) {
      last = { status: 502, text: JSON.stringify({ error: 'Upstream error: ' + String((e && e.message) || e) }) };
      await sleep(1000 * 2 ** attempt);
    }
  }
  res.status(last.status).setHeader('Content-Type', 'application/json').send(last.text);
}
