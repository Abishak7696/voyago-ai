// Vercel serverless function: keeps your Gemini API key secret on the server.
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { destination, days, budget, vibe } = req.body || {};
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "GEMINI_API_KEY is missing in Vercel settings" });

  const prompt = `You are an expert travel planner. Plan a ${days}-day trip to ${destination}. Total budget: ${budget} INR. Travel style: ${vibe}. All costs in INR.
Return ONLY valid JSON in exactly this shape:
{"summary":"2 sentence overview","estimatedCost":number,"bestTime":"best months to visit","budgetBreakdown":{"stay":number,"food":number,"transport":number,"activities":number},"days":[{"day":1,"title":"short theme","stops":[{"time":"9:00 AM","name":"real place name","type":"sight|food|activity","note":"one useful tip","cost":number}]}],"tips":["4 short practical tips"]}
Rules: 4 stops per day, at least one real local restaurant per day, real famous places, total near the budget.`;

  // Try several models; retry when Google says "busy" (503) or "rate limit" (429)
  const models = [process.env.GEMINI_MODEL || "gemini-flash-latest", "gemini-2.5-flash", "gemini-2.5-flash-lite"];
  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0.8 },
  });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    let lastErr = "";
    for (const model of models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
          { method: "POST", headers: { "Content-Type": "application/json" }, body }
        );
        if (r.ok) {
          const data = await r.json();
          const text = data.candidates[0].content.parts[0].text.replace(/```json|```/g, "").trim();
          return res.status(200).json(JSON.parse(text));
        }
        lastErr = (await r.text()).slice(0, 200);
        if (r.status !== 503 && r.status !== 429) break; // other errors: try next model
        await sleep(1200);
      }
    }
    return res.status(503).json({ error: "The AI is very busy right now. Please try again in a minute." });
  } catch (e) {
    return res.status(500).json({ error: "Could not build the plan. Try again." });
  }
}
