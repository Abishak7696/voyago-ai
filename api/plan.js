// Vercel serverless function: keeps your Gemini API key secret on the server.
export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { destination, days, budget, vibe } = req.body || {};
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "GEMINI_API_KEY is missing in Vercel settings" });

  const prompt = `You are an expert travel planner. Plan a ${days}-day trip to ${destination}. Total budget: ${budget} INR. Travel style: ${vibe}. All costs in INR.
Return ONLY valid JSON in exactly this shape:
{"summary":"2 sentence overview","estimatedCost":number,"bestTime":"best months to visit","budgetBreakdown":{"stay":number,"food":number,"transport":number,"activities":number},"days":[{"day":1,"title":"short theme","stops":[{"time":"9:00 AM","name":"real place name","type":"sight|food|activity","note":"one useful tip","cost":number}]}],"tips":["4 short practical tips"]}
Rules: 4 stops per day, at least one real local restaurant per day, real famous places, total near the budget. Keep every note under 12 words and the summary under 30 words.`;

  // Fastest model first (thinking OFF), then fall back if Google says "busy"
  const models = [
    { name: "gemini-2.5-flash-lite", thinking: false },
    { name: "gemini-2.5-flash", thinking: true },
    { name: process.env.GEMINI_MODEL || "gemini-flash-latest", thinking: false },
  ];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    for (let pass = 0; pass < 2; pass++) {
      for (const m of models) {
        const generationConfig = { responseMimeType: "application/json", temperature: 0.8 };
        if (m.thinking) generationConfig.thinkingConfig = { thinkingBudget: 0 };
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${m.name}:generateContent?key=${key}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
          }
        );
        if (r.ok) {
          const data = await r.json();
          const text = data.candidates[0].content.parts[0].text.replace(/```json|```/g, "").trim();
          return res.status(200).json(JSON.parse(text));
        }
        console.log("GEMINI", m.name, r.status);
      }
      await sleep(1500);
    }
    return res.status(503).json({ error: "The AI is very busy right now. Please try again in a minute." });
  } catch (e) {
    return res.status(500).json({ error: "Could not build the plan. Try again." });
  }
}
