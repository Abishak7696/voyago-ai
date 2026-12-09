// Fast version: every day is generated IN PARALLEL, so total time = one small request.
export const config = { maxDuration: 60 };

const MODELS = [
  { name: "gemini-2.5-flash-lite", thinking: false },
  { name: "gemini-2.5-flash", thinking: true },
  { name: "gemini-flash-latest", thinking: false },
];
const THEMES = [
  "famous landmarks and top sights",
  "local culture, markets and street food",
  "hidden gems and nature",
  "nightlife, music and evening spots",
  "relaxing places, beaches or parks",
  "history, museums and architecture",
  "day trip to a nearby attraction",
];

// Asks Gemini, tries the next model if one is busy or slow (9s limit each).
async function ask(prompt, key) {
  for (let pass = 0; pass < 2; pass++) {
    for (const m of MODELS) {
      try {
        const generationConfig = { responseMimeType: "application/json", temperature: 0.7, maxOutputTokens: 900 };
        if (m.thinking) generationConfig.thinkingConfig = { thinkingBudget: 0 };
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${m.name}:generateContent?key=${key}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
            signal: AbortSignal.timeout(9000),
          }
        );
        if (!r.ok) continue;
        const data = await r.json();
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return JSON.parse(text.replace(/```json|```/g, "").trim());
      } catch {
        /* try next model */
      }
    }
  }
  throw new Error("busy");
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { destination, days, budget, vibe } = req.body || {};
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "GEMINI_API_KEY is missing in Vercel settings" });

  const n = Math.max(1, Math.min(7, parseInt(days) || 3));
  const perDay = Math.round((Number(budget) || 30000) / n);

  const metaPrompt = `Trip to ${destination}, ${n} days, total budget ${budget} INR, style ${vibe}.
Return ONLY JSON: {"summary":"max 25 words","estimatedCost":number,"bestTime":"best months","budgetBreakdown":{"stay":number,"food":number,"transport":number,"activities":number},"tips":["3 tips, each under 10 words"]}
The four breakdown numbers must add up to estimatedCost, which should be near the budget. All in INR.`;

  const dayPrompt = (i) => `Trip to ${destination}, style ${vibe}. Plan ONLY day ${i + 1} of ${n}. Theme: ${THEMES[i % THEMES.length]}. About ${perDay} INR per day.
Return ONLY JSON: {"title":"short theme","stops":[{"time":"9:00 AM","name":"real place name in ${destination}","type":"sight|food|activity","note":"max 10 words","cost":number}]}
Exactly 4 stops in time order, one must be a real local restaurant. Costs in INR.`;

  try {
    const [meta, ...dayResults] = await Promise.all([
      ask(metaPrompt, key),
      ...Array.from({ length: n }, (_, i) => ask(dayPrompt(i), key)),
    ]);
    const daysOut = dayResults.map((d, i) => ({ day: i + 1, title: d.title, stops: d.stops }));
    return res.status(200).json({ ...meta, days: daysOut });
  } catch {
    return res.status(503).json({ error: "The AI is busy right now. Please try again in a minute." });
  }
}
