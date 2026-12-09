// Uses Groq (free, very fast). Your key stays secret on the server.
export const config = { maxDuration: 60 };

const MODELS = [
  process.env.GROQ_MODEL || "openai/gpt-oss-20b",
  "openai/gpt-oss-120b",
];

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { destination, days, budget, vibe } = req.body || {};
  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(500).json({ error: "GROQ_API_KEY is missing in Vercel settings" });

  const n = Math.max(1, Math.min(7, parseInt(days) || 3));

  const prompt = `Plan a ${n}-day trip to ${destination}. Budget ${budget} INR. Style: ${vibe}. All costs in INR.
Return ONLY a JSON object: {"summary":"max 25 words","estimatedCost":number,"bestTime":"best months","budgetBreakdown":{"stay":number,"food":number,"transport":number,"activities":number},"days":[{"day":1,"title":"short theme","stops":[{"time":"9:00 AM","name":"real place","type":"sight|food|activity","note":"max 10 words","cost":number}]}],"tips":["3 tips under 10 words"]}
Exactly 4 stops per day, one real local restaurant per day, different places every day, total near budget.`;

  let lastErr = "";
  for (const model of MODELS) {
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" },
          temperature: 0.7,
          reasoning_effort: "low",
          max_completion_tokens: 6000,
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) {
        lastErr = `${model}: ${r.status} ${(await r.text()).replace(/\s+/g, " ").slice(0, 160)}`;
        console.log("GROQ FAIL", lastErr);
        continue;
      }
      const data = await r.json();
      const text = data.choices?.[0]?.message?.content;
      if (!text) { lastErr = `${model}: empty answer`; continue; }
      return res.status(200).json(JSON.parse(text));
    } catch (e) {
      lastErr = `${model}: ${e.name === "TimeoutError" ? "too slow" : e.message}`;
      console.log("GROQ ERROR", lastErr);
    }
  }
  return res.status(503).json({ error: "AI error. Details: " + lastErr });
}
