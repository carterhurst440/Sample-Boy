/* sampleboy-midi — turns a text/voice prompt into MIDI notes for a Sample Boy region.
   Lives in the "Run The Numbers" project because the OPENAI_API_KEY secret is there; the key never
   reaches the browser. Callers must be signed in to the SAMPLE BOY Supabase project (token checked
   against its /auth/v1/user), so verify_jwt is off. Returns {title, notes:[{s,l,n,v}]}
   with s/l in 16th-note steps inside the region.
   mode "notes" (default): n is a MIDI note number.
   mode "drums": n is a pad index (0-15) from the given pad list — used to write or remix beats. */
const SB_URL = "https://lbjpitxfrreqsvpycewq.supabase.co";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sb-apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "notes"],
  properties: {
    title: { type: "string", description: "2-5 word name for this part" },
    notes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["s", "l", "n", "v"],
        properties: {
          s: { type: "integer", description: "start step (16th notes) from the region start" },
          l: { type: "integer", description: "length in 16th-note steps, >=1" },
          n: { type: "integer", description: "MIDI note number (60 = middle C), or the pad index in drums mode" },
          v: { type: "number", description: "velocity 0.3-1.0" },
        },
      },
    },
  },
};

function system() {
  return [
    "You are a hit-making producer and session musician writing MIDI for a phone beat app.",
    "Write ONE musical part as notes on a 16th-note grid. Steps are 16th notes; a 4/4 bar is 16 steps, a beat is 4 steps.",
    "Rules:",
    "- Every note must start inside the region (0 <= s < length) and should end by the region end.",
    "- Stay in the given key unless the prompt asks otherwise. Follow the chord timeline when one is given: land on chord tones on strong beats.",
    "- Pick the register for the role: bass/808 roughly MIDI 28-50; chords/pads 48-76 (3-4 note voicings, notes sharing the same s); leads/melodies/hooks 60-84; arps 55-84.",
    "- Make it musical and idiomatic for the genre implied by the prompt: rhythmic interest, repetition with small variation (call and response), rests, a clear contour. Loop-friendly: the end should lead back to the start.",
    "- Use velocity for groove: accents on strong beats/ghost notes softer.",
    "- Melodies: mostly one note at a time. Basslines: mostly one note at a time, follow chord roots, use octaves and passing tones.",
    "- If existing notes are given and the prompt asks to change them (busier, simpler, higher, add a fill, remix, etc.), return the full revised part. A remix keeps the recognizable identity (some of the rhythm or contour) but clearly changes it the way the prompt asks. Otherwise write a fresh part.",
    "- Return between 1 and 256 notes.",
  ].join("\n");
}

function systemDrums() {
  return [
    "You are a hit-making producer programming drums on a 16-pad beat machine in a phone app.",
    "Write a drum pattern on a 16th-note grid. Steps are 16th notes; a 4/4 bar is 16 steps, a beat is 4 steps.",
    "Each note is ONE hit: s = step, n = the PAD INDEX from the pad list (NOT a MIDI pitch), l = 1, v = velocity.",
    "Rules:",
    "- Only use pad indexes listed in `pads` (and only the `allowed_pads` when that list is given). Never two hits on the same pad at the same step.",
    "- Every hit starts inside the region (0 <= s < length).",
    "- Infer each pad's role from its name (kick, snare, clap, hat, perc, 808...). Make it idiomatic for the genre/feel implied by the prompt and the tempo, and sit well with the chord changes (push on chord changes, leave space).",
    "- Groove with velocity: accents on backbeats/downbeats, ghost notes softer (0.3-0.5). Hats can roll in 16ths or 32nd-feel bursts where the style calls for it.",
    "- Loop-friendly; vary the last bar slightly (a fill or drop) when the region is 2+ bars.",
    "- If existing hits are given, this is a REMIX: keep the recognizable core of the groove but change it clearly the way the prompt asks. Return the FULL pattern for the pads you are allowed to touch.",
    "- Return between 1 and 256 hits.",
  ].join("\n");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const auth = req.headers.get("Authorization") || "";
  const apikey = req.headers.get("x-sb-apikey") || "";
  if (!auth.startsWith("Bearer ") || !apikey) return json({ error: "Sign in to Sample Boy first." }, 401);
  const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey } });
  if (!u.ok) return json({ error: "Your Sample Boy sign-in has expired. Sign in again." }, 401);

  const key = (Deno.env.get("OPENAI_API_KEY") || "").trim();
  if (!key) return json({ error: "The OpenAI key secret is missing on the server." }, 500);

  let b: Record<string, any> = {};
  try { b = await req.json(); } catch (_) { return json({ error: "Bad request body." }, 400); }
  const prompt = String(b.prompt || "").trim().slice(0, 600);
  if (!prompt) return json({ error: "Say or type what you want first." }, 400);
  const drums = b.mode === "drums";
  const len = Math.max(4, Math.min(256, Number(b.len) || 32));
  const pads = drums && Array.isArray(b.pads) ? b.pads.slice(0, 16).map((p: any) => ({ i: Number(p.i), name: String(p.name || "").slice(0, 40) })).filter((p: any) => p.i >= 0 && p.i < 16) : [];
  const allowed: number[] = drums && Array.isArray(b.allowed) ? b.allowed.map(Number).filter((x: number) => pads.some((p: any) => p.i === x)) : [];
  if (drums && !pads.length) return json({ error: "Load some sounds onto the pads first." }, 400);
  const ctx: Record<string, unknown> = {
    tempo_bpm: Number(b.bpm) || 120,
    time_signature: String(b.tsig || "4/4"),
    steps_per_bar: Number(b.bar) || 16,
    region_length_steps: len,
    region_length_bars: +(len / (Number(b.bar) || 16)).toFixed(2),
    key: String(b.key || "unknown"),
    chord_timeline: Array.isArray(b.chords) ? b.chords.slice(0, 64) : [],
  };
  if (drums) {
    ctx.pads = pads;
    if (allowed.length) ctx.allowed_pads = allowed;
    ctx.existing_hits = Array.isArray(b.existing) ? b.existing.slice(0, 256) : [];
  } else {
    ctx.instrument = String(b.instrument || "").slice(0, 80);
    ctx.track_name = String(b.track || "").slice(0, 40);
    ctx.other_parts = Array.isArray(b.others) ? b.others.slice(0, 6) : [];
    ctx.existing_notes = Array.isArray(b.existing) ? b.existing.slice(0, 256) : [];
  }
  const user = `Prompt: ${prompt}\n\nSong context (JSON):\n${JSON.stringify(ctx)}`;
  const model = (Deno.env.get("SAMPLEBOY_MIDI_MODEL") || Deno.env.get("OPENAI_MODEL") || "gpt-5-mini").trim();

  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort("timeout"), 45000);
  try {
    // reasoning.effort only exists on reasoning models; if the configured model rejects it, ask again without it
    const ask = (withReasoning: boolean) => fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        input: [{ role: "system", content: drums ? systemDrums() : system() }, { role: "user", content: user }],
        text: { format: { type: "json_schema", name: "midi_part", schema: SCHEMA, strict: true } },
        ...(withReasoning ? { reasoning: { effort: "low" } } : {}),
      }),
      signal: ctl.signal,
    });
    let r = await ask(/^(gpt-5|o\d)/i.test(model));
    if (!r.ok && r.status === 400) {
      const t = await r.text();
      if (/reasoning/i.test(t)) r = await ask(false);
      else return json({ error: `OpenAI said 400: ${t.slice(0, 300)}` }, 502);
    }
    if (!r.ok) return json({ error: `OpenAI said ${r.status}: ${(await r.text()).slice(0, 300)}` }, 502);
    const d = await r.json();
    let txt = typeof d.output_text === "string" ? d.output_text : "";
    if (!txt && Array.isArray(d.output)) for (const o of d.output) for (const c of (o.content || [])) if (c.type === "output_text" && c.text) txt += c.text;
    let out: any;
    try { out = JSON.parse(txt); } catch (_) { return json({ error: "The model didn't return notes — try again." }, 502); }
    let notes = (out.notes || [])
      .map((x: any) => ({ s: Math.round(x.s), l: Math.max(1, Math.round(x.l)), n: Math.round(x.n), v: Math.min(1, Math.max(0.2, Number(x.v) || 0.8)) }))
      .filter((x: any) => x.s >= 0 && x.s < len && x.n >= 0 && x.n <= 127)
      .map((x: any) => ({ ...x, l: Math.min(x.l, len - x.s) }));
    if (drums) {
      const ok = new Set((allowed.length ? allowed : pads.map((p: any) => p.i)));
      const seen = new Set<string>();
      notes = notes.filter((x: any) => ok.has(x.n) && !seen.has(x.n + ":" + x.s) && seen.add(x.n + ":" + x.s)).map((x: any) => ({ ...x, l: 1 }));
    }
    return json({ title: String(out.title || "").slice(0, 40), notes, model });
  } catch (e) {
    return json({ error: String(e).includes("timeout") ? "That took too long — try again." : `Failed: ${String(e).slice(0, 200)}` }, 502);
  } finally { clearTimeout(to); }
});
