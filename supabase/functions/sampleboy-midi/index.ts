/* sampleboy-midi — turns a text/voice prompt into MIDI notes for a Sample Boy region.
   Lives in the "Run The Numbers" project because the OPENAI_API_KEY secret is there; the key never
   reaches the browser. Callers must be signed in to the SAMPLE BOY Supabase project (token checked
   against its /auth/v1/user), so verify_jwt is off. Returns {title, notes:[{s,l,n,v}]}
   with s/l in 16th-note steps inside the region.
   mode "notes" (default): n is a MIDI note number.
   mode "drums": n is a pad index (0-15) from the given pad list — used to write or remix beats.
   mode "taste": researches a song (web search) and returns its key, BPM and chord progression for each section. */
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

const DRUM_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "core", "variations"],
  properties: {
    title: { type: "string", description: "2-5 word name for this groove" },
    core: {
      type: "array",
      description: "The ONE-BAR groove that repeats every bar. One entry per pad that plays.",
      items: {
        type: "object", additionalProperties: false, required: ["pad", "grid"],
        properties: {
          pad: { type: "integer", description: "pad index from the pad list" },
          grid: { type: "string", description: "exactly cells_per_bar characters: x = accent, o = normal hit, g = ghost (soft), . = rest" },
        },
      },
    },
    variations: {
      type: "array",
      description: "Small per-bar tweaks that keep the loop alive. Each one changes only a few cells of that pad versus the core.",
      items: {
        type: "object", additionalProperties: false, required: ["bar", "pad", "grid"],
        properties: {
          bar: { type: "integer", description: "1-based bar number" },
          pad: { type: "integer" },
          grid: { type: "string", description: "same format as core; replaces this pad's pattern in that bar only" },
        },
      },
    },
  },
};

const CHORD_ITEM = {
  type: "object", additionalProperties: false, required: ["chord", "roman", "beats"],
  properties: {
    chord: { type: "string", description: "chord symbol at SOUNDING (concert) pitch, e.g. Am, Fmaj7, G/B, Csus2" },
    roman: { type: "string", description: "roman numeral relative to the key, e.g. i, bVI, III, V7, IV/vi" },
    beats: { type: "number", description: "how long it lasts in beats (4 = one 4/4 bar, 2 = half a bar)" },
  },
};
const TASTE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "artist", "key", "tonic_pc", "mode", "bpm", "sections", "main_section", "notes", "tags", "confidence", "sources"],
  properties: {
    title: { type: "string" },
    artist: { type: "string" },
    key: { type: "string", description: "sounding key of the recording, e.g. A minor, Eb major" },
    tonic_pc: { type: "integer", description: "tonic pitch class 0-11 (C=0)" },
    mode: { type: "string", enum: ["maj", "min"] },
    bpm: { type: "number" },
    sections: {
      type: "array",
      description: "each DISTINCT section in song order (Intro, Verse, Pre-Chorus, Chorus, Bridge, Outro...). Skip exact repeats.",
      items: {
        type: "object", additionalProperties: false, required: ["name", "progression"],
        properties: {
          name: { type: "string" },
          progression: { type: "array", description: "one pass of the section's repeating chord loop, in order", items: CHORD_ITEM },
        },
      },
    },
    main_section: { type: "integer", description: "0-based index into sections of the most recognisable part (usually the chorus)" },
    notes: { type: "string", description: "one short line of practical info, e.g. 'Guitar tabs use capo 2 with G shapes — chords here are concert pitch.' Empty if nothing notable." },
    tags: { type: "array", items: { type: "string" }, description: "3-5 short style tags" },
    confidence: { type: "string", enum: ["high", "medium", "low"] },
    sources: { type: "array", items: { type: "string" }, description: "URLs actually used" },
  },
};

function systemTaste() {
  return [
    "You are a meticulous chord transcription researcher. A producer wants the ACCURATE chord progression of a recorded song, section by section, so they can play it.",
    "Research process (use web search, several queries):",
    "1. Search '<song> <artist> chords', '<song> hooktheory', '<song> ultimate guitar chords', '<song> key bpm'. Open the best results.",
    "2. Prefer: Hooktheory (verified analysis, roman numerals), highly-rated Ultimate Guitar / Chordify / e-chords transcriptions, official sheet music listings (Musicnotes lists the original key), key/BPM sites (Tunebat, SongBPM, GetSongKey).",
    "3. Cross-check at least three sources. Where tabs use a capo, TRANSPOSE the shapes to concert pitch so chords match the recording. Make sure the key agrees with the chords.",
    "4. Keep chord colour the sources agree on (7ths, sus, add9, slash bass notes). Don't simplify away real colours; don't invent extensions.",
    "5. Give durations in beats as heard (many pop loops are one chord per bar = 4 beats; some change every 2 beats).",
    "Output rules:",
    "- List each distinct section in song order with one pass of its repeating loop. If two sections share the exact same loop, still list both but keep them identical.",
    "- Roman numerals relative to the key (use b/# prefixes for borrowed chords, e.g. bVII, bVI).",
    "- Never output melody notes, tabs or lyrics. Chords only.",
    "- confidence: high only when 3+ sources agree on key and chords; medium if they mostly agree; low if thin or conflicting (say what's uncertain in notes).",
  ].join("\n");
}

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
    "- If taste_references are given, they are the user's favourite hooks, analysed. Borrow their BEHAVIOURS (rhythm feel, which chord tones are targeted, repetition and call-and-response, contour) to write something ORIGINAL in this key. Never recreate those songs' melodies.",
  ].join("\n");
}

function systemDrums() {
  return [
    "You are a hit-making producer programming drums on a 16-pad beat machine in a phone app.",
    "You write the groove as ONE BAR of text grids, one grid per pad. The app repeats that bar for the whole loop.",
    "Grid format: exactly `cells_per_bar` characters. Each character is one grid cell (a 16th note when cells_per_bar is 16, an 8th when it is 8).",
    "  x = accented hit, o = normal hit, g = ghost (soft) hit, . = rest.",
    "  Example 16-cell bar, boom bap: kick `x......o..x.....` snare `....x.......x...` hat `o.o.o.o.o.o.o.o.`",
    "Rules:",
    "- Only use pads listed in `pads` (and only `allowed_pads` when given). Infer each pad's role from its name (kick, snare, clap, hat, perc, 808...).",
    "- Keep a solid backbone: kick and snare/clap patterns should be clear and genre-idiomatic; hats carry the subdivision.",
    "- Stay on the grid. Count characters carefully: every grid must be exactly cells_per_bar long.",
    "- If `existing` grids are given this is a REMIX: keep the recognizable core of that groove (especially kick and snare placement) and change it the way the prompt asks.",
    "- Use `variations` to make the bars feel alive, like a real producer would: an extra kick or ghost note in bar 2, a hat skip in bar 3, and a SHORT turnaround in the LAST beat of the final bar (a couple of extra hats, a ghost snare, an open hat).",
    "- Variations must be subtle: each variation changes only 1-3 cells of that pad compared with the core. Never rewrite a whole bar, never move the main kick/snare backbone, never change the feel. The final bar must still clearly be the same groove.",
    "- Only go bigger (a real fill, drop or break) when the prompt explicitly asks for one, and keep it to the last beat or two of the bar.",
    "- When a pad you are not allowed to touch is in `existing`, leave it out of `core`.",
    "- If taste_references are given, let their tags and feel (e.g. bouncy, dark, half-time) inform the groove's feel.",
  ].join("\n");
}

const GRID_V: Record<string, number> = { x: 1, o: 0.82, g: 0.42 };
function gridsToNotes(rows: any[], cells: number, stepPerCell: number, barSteps: number, bars: number, allowed: Set<number>, onlyBar?: number) {
  const out: any[] = [];
  for (const r of rows || []) {
    const pad = Math.round(Number(r.pad)); if (!allowed.has(pad)) continue;
    const g = String(r.grid || "").replace(/\s/g, "").slice(0, cells).padEnd(cells, ".");
    for (let b = 0; b < bars; b++) {
      if (onlyBar != null && b !== onlyBar) continue;
      for (let i = 0; i < cells; i++) { const v = GRID_V[g[i]?.toLowerCase()]; if (v) out.push({ s: b * barSteps + i * stepPerCell, l: 1, n: pad, v }); }
    }
  }
  return out;
}
function notesToGrids(hits: any[], cells: number, stepPerCell: number, barSteps: number, bars: number) {
  const by = new Map<number, string[][]>();
  for (const h of hits || []) {
    const pad = Math.round(Number(h.n)), s = Math.round(Number(h.s)); if (!(pad >= 0 && pad < 16) || s < 0) continue;
    const bar = Math.floor(s / barSteps), cell = Math.round((s % barSteps) / stepPerCell); if (bar >= bars || cell >= cells) continue;
    if (!by.has(pad)) by.set(pad, Array.from({ length: bars }, () => Array(cells).fill(".")));
    const v = Number(h.v) || 0.9; by.get(pad)![bar][cell] = v >= 0.95 ? "x" : v < 0.55 ? "g" : "o";
  }
  return [...by.entries()].map(([pad, rows]) => ({ pad, bars: rows.map((r) => r.join("")) }));
}

async function taste(song: string, key: string) {
  const models = [...new Set([Deno.env.get("SAMPLEBOY_MIDI_MODEL"), "gpt-6.2-astra", "gpt-6-astra", "gpt-5.6-sol", Deno.env.get("OPENAI_MODEL"), "gpt-5-mini"].map((m) => (m || "").trim()).filter(Boolean))];
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort("timeout"), 140000);
  try {
    let lastErr = "";
    for (const model of models) {
      for (const tools of [[{ type: "web_search" }], []]) {
        for (const withReasoning of [/^(gpt-[5-9]|o\d)/i.test(model), false]) {
          const r = await fetch("https://api.openai.com/v1/responses", {
            method: "POST",
            headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              model, tools,
              input: [{ role: "system", content: systemTaste() }, { role: "user", content: `Song: ${song}` }],
              text: { format: { type: "json_schema", name: "taste_card", schema: TASTE_SCHEMA, strict: true } },
              ...(withReasoning ? { reasoning: { effort: "medium" } } : {}),
            }),
            signal: ctl.signal,
          });
          if (r.ok) {
            const d = await r.json();
            let txt = typeof d.output_text === "string" ? d.output_text : "";
            if (!txt && Array.isArray(d.output)) for (const o of d.output) for (const c of (o.content || [])) if (c.type === "output_text" && c.text) txt += c.text;
            try {
              const card = JSON.parse(txt);
              const secs = (card.sections || []).filter((x: any) => Array.isArray(x.progression) && x.progression.length);
              const mi = Math.max(0, Math.min(secs.length - 1, Number(card.main_section) || 0));
              card.sections = secs; card.main_section = mi;
              card.section = secs[mi]?.name || ""; card.progression = secs[mi]?.progression || []; // older clients read these
              return json({ card, model, searched: tools.length > 0 });
            } catch (_) { return json({ error: "Couldn't read the research result — try again." }, 502); }
          }
          lastErr = await r.text();
          if (r.status === 400 && /reasoning/i.test(lastErr) && withReasoning) continue; // retry without reasoning
          break; // other errors: try without tools / next model
        }
        if (!/tool|web_search/i.test(lastErr)) break; // only drop tools when tools were the problem
      }
      if (!/model|not found|does not exist|access/i.test(lastErr)) break;
    }
    return json({ error: `Research failed: ${lastErr.slice(0, 240)}` }, 502);
  } catch (e) {
    return json({ error: String(e).includes("timeout") ? "Research took too long — try again." : `Failed: ${String(e).slice(0, 200)}` }, 502);
  } finally { clearTimeout(to); }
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
  if (b.mode === "taste") return await taste(prompt, key);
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
  if (Array.isArray(b.taste) && b.taste.length) ctx.taste_references = b.taste.slice(0, 4);
  const barSteps = Number(b.bar) || 16, stepPerCell = Math.max(1, Math.min(4, Number(b.res) || 1)), cells = Math.max(2, Math.round(barSteps / stepPerCell)), bars = Math.max(1, Math.round(len / barSteps));
  if (drums) {
    ctx.pads = pads;
    if (allowed.length) ctx.allowed_pads = allowed;
    ctx.cells_per_bar = cells;
    ctx.grid_unit = stepPerCell === 1 ? "16th notes" : stepPerCell === 2 ? "8th notes" : "quarter notes";
    ctx.loop_bars = bars;
    ctx.existing = notesToGrids(Array.isArray(b.existing) ? b.existing : [], cells, stepPerCell, barSteps, bars);
  } else {
    ctx.instrument = String(b.instrument || "").slice(0, 80);
    ctx.track_name = String(b.track || "").slice(0, 40);
    ctx.other_parts = Array.isArray(b.others) ? b.others.slice(0, 6) : [];
    ctx.existing_notes = Array.isArray(b.existing) ? b.existing.slice(0, 256) : [];
  }
  const user = `Prompt: ${prompt}\n\nSong context (JSON):\n${JSON.stringify(ctx)}`;
  // strongest first; fall back if this key can't use a model. SAMPLEBOY_MIDI_MODEL overrides everything.
  const models = [...new Set([Deno.env.get("SAMPLEBOY_MIDI_MODEL"), "gpt-6.2-astra", "gpt-6-astra", "gpt-5.6-sol", Deno.env.get("OPENAI_MODEL"), "gpt-5-mini"].map((m) => (m || "").trim()).filter(Boolean))];
  let model = models[0];

  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort("timeout"), 80000);
  try {
    // reasoning.effort only exists on reasoning models; if the configured model rejects it, ask again without it
    const ask = (withReasoning: boolean) => fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        input: [{ role: "system", content: drums ? systemDrums() : system() }, { role: "user", content: user }],
        text: { format: { type: "json_schema", name: drums ? "drum_grid" : "midi_part", schema: drums ? DRUM_SCHEMA : SCHEMA, strict: true } },
        ...(withReasoning ? { reasoning: { effort: "low" } } : {}),
      }),
      signal: ctl.signal,
    });
    let r: Response | null = null, lastErr = "";
    for (const m of models) {
      model = m;
      r = await ask(/^(gpt-[5-9]|o\d)/i.test(model));
      if (!r.ok && r.status === 400) {
        const t = await r.text();
        if (/reasoning/i.test(t)) r = await ask(false);
        else if (/model/i.test(t)) { lastErr = t; continue; }
        else return json({ error: `OpenAI said 400: ${t.slice(0, 300)}` }, 502);
      }
      if (r.status === 404 || r.status === 403) { lastErr = await r.text(); continue; }
      break;
    }
    if (!r) return json({ error: `No usable OpenAI model: ${lastErr.slice(0, 200)}` }, 502);
    if (!r.ok) return json({ error: `OpenAI said ${r.status}: ${(r.bodyUsed ? lastErr : await r.text()).slice(0, 300)}` }, 502);
    const d = await r.json();
    let txt = typeof d.output_text === "string" ? d.output_text : "";
    if (!txt && Array.isArray(d.output)) for (const o of d.output) for (const c of (o.content || [])) if (c.type === "output_text" && c.text) txt += c.text;
    let out: any;
    try { out = JSON.parse(txt); } catch (_) { return json({ error: "The model didn't return notes — try again." }, 502); }
    if (drums) {
      const ok = new Set<number>(allowed.length ? allowed : pads.map((p: any) => p.i));
      let notes = gridsToNotes(out.core, cells, stepPerCell, barSteps, bars, ok);
      // guard: a variation may only nudge a few cells; big rewrites are trimmed to the last beat of the bar
      const askedBig = /\b(fill|drop|break|build|roll|switch ?up|turnaround)\b/i.test(prompt);
      const coreOf = (pad: number) => String((out.core || []).find((c: any) => Math.round(Number(c.pad)) === pad)?.grid || "").replace(/\s/g, "").slice(0, cells).padEnd(cells, ".");
      const padName = (pad: number) => (pads.find((p: any) => p.i === pad)?.name || "").toLowerCase();
      const beatCells = Math.max(1, Math.round(cells / 4));
      for (const v of (out.variations || [])) {
        const bar = Math.round(Number(v.bar)) - 1, pad = Math.round(Number(v.pad)); if (bar < 0 || bar >= bars || !ok.has(pad)) continue;
        const base = coreOf(pad), want = String(v.grid || "").replace(/\s/g, "").slice(0, cells).padEnd(cells, "."), backbone = /kick|808|bd|snare|clap/.test(padName(pad));
        const maxDiff = backbone ? (askedBig ? 3 : 1) : (askedBig ? 6 : 3), tailStart = cells - (askedBig ? beatCells * 2 : beatCells);
        const g = base.split(""); let used = 0;
        // changes in the final beat(s) first, then anywhere, until the budget runs out
        const order = [...Array(cells).keys()].sort((a, c) => (c >= tailStart ? 1 : 0) - (a >= tailStart ? 1 : 0) || c - a);
        for (const i of order) { if (used >= maxDiff) break; if (want[i] !== base[i]) { if (backbone && i < tailStart && want[i] === "." ) continue; g[i] = want[i]; used++; } }
        notes = notes.filter((x) => !(x.n === pad && x.s >= bar * barSteps && x.s < (bar + 1) * barSteps));
        notes.push(...gridsToNotes([{ pad, grid: g.join("") }], cells, stepPerCell, barSteps, bars, ok, bar));
      }
      notes = notes.filter((x) => x.s < len).sort((a, c) => a.s - c.s || a.n - c.n);
      if (!notes.length) return json({ error: "The groove came back empty — try again." }, 502);
      return json({ title: String(out.title || "").slice(0, 40), notes, core: out.core, variations: out.variations, model });
    }
    let notes = (out.notes || [])
      .map((x: any) => ({ s: Math.round(x.s), l: Math.max(1, Math.round(x.l)), n: Math.round(x.n), v: Math.min(1, Math.max(0.2, Number(x.v) || 0.8)) }))
      .filter((x: any) => x.s >= 0 && x.s < len && x.n >= 0 && x.n <= 127)
      .map((x: any) => ({ ...x, l: Math.min(x.l, len - x.s) }));
    return json({ title: String(out.title || "").slice(0, 40), notes, model });
  } catch (e) {
    return json({ error: String(e).includes("timeout") ? "That took too long — try again." : `Failed: ${String(e).slice(0, 200)}` }, 502);
  } finally { clearTimeout(to); }
});
