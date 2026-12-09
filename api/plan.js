// One compact request per trip (stays inside Google's free per-minute limit).
export const config = { maxDuration: 60 };

const MODELS = [
  { name: "gemini-2.5-flash-lite", thinking: false },
  { name: "gemini-2.5-flash", thinking: true },
  { name: "gemini-flash-latest", thinking: false },
];

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { destination, days, budget, vibe } = req.body || {};
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "GEMINI_API_KEY is missing in Vercel settings" });

  const n = Math.max(1, Math.min(7, parseInt(days) || 3));

  const prompt = `Plan a ${n}-day trip to ${destination}. Budget ${budget} INR. Style: ${vibe}. All costs in INR.
Return ONLY JSON: {"summary":"max 25 words","estimatedCost":number,"bestTime":"best months","budgetBreakdown":{"stay":number,"food":number,"transport":number,"activities":number},"days":[{"day":1,"title":"short theme","stops":[{"time":"9:00 AM","name":"real place","type":"sight|food|activity","note":"max 10 words","cost":number}]}],"tips":["3 tips under 10 words"]}
Exactly 4 stops per day, one real local restaurant per day, different places every day, total near budget.`;

  let lastErr = "";
  for (const m of MODELS) {
    try {
      const generationConfig = { responseMimeType: "application/json", temperature: 0.7, maxOutputTokens: 4000 };
      if (m.thinking) generationConfig.thinkingConfig = { thinkingBudget: 0 };
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${m.name}:generateContent?key=${key}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
          signal: AbortSignal.timeout(18000),
        }
      );
      if (!r.ok) {
        lastErr = `${m.name}: ${r.status} ${(await r.text()).replace(/\s+/g, " ").slice(0, 140)}`;
        console.log("GEMINI FAIL", lastErr);
        continue;
      }
      const data = await r.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) { lastErr = `${m.name}: empty answer`; continue; }
      return res.status(200).json(JSON.parse(text.replace(/```json|```/g, "").trim()));
    } catch (e) {
      lastErr = `${m.name}: ${e.name === "TimeoutError" ? "too slow" : e.message}`;
      console.log("GEMINI ERROR", lastErr);
    }
  }
  return res.status(503).json({ error: "AI is busy. Details: " + lastErr });
}
