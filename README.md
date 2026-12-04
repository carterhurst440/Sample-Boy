# Sample Boy

A sample-based music sketchpad that runs in the browser, on desktop and on a phone.

- Multitrack timeline with a tempo, bar grid and a draggable loop bar
- **Audio tracks**: drop a sample on the grid, then draw a volume line on each clip
- **Keys tracks**: play a sample across pitch from MIDI sections in a piano roll, with a MIDI keyboard or the computer keys
- **Chords**: type a progression (`Am F C G`, `| C G | Am |`, `Dm7 G7 Cmaj7`) and it writes the voiced chords in a rhythm you pick, with an optional 808 bassline on another track
- **Hum a melody**: hum or whistle over the loop and it writes the notes (pitch detection, snapped to the grid and optionally to a key)
- **Vocal tracks**: record over the loop again and again, and each pass becomes a take you can switch between
- Per-track effects (filter, drive, delay, reverb, compressor), EQ, volume and pan
- Sound generation with the ElevenLabs sound-effects API
- Sounds, takes and projects sync through Supabase (project: Sample Boy)
- Remix a section: a new variation that keeps the key and the chords
- Audio clip tools: trim, split, fade, pitch, reverse and a volume line; keys tracks are a sample instrument with start/end points, attack, release, pitch and gate
- Long-press any clip, section, note or track name for duplicate, split, delete and more; undo and redo
- Export the song as a WAV file

It's a single file, `index.html`: vanilla JS with no build step. Live at https://sampleboy.vercel.app (Vercel, deploys from `main`).

## Projects

Projects autosave to the cloud about 1.5 seconds after each change. The pill in the top bar shows whether the project is saved. **Projects** lists every project, and from there you can open, rename, copy or delete one, or start a new one. The app reopens your last project on any device.

## Accounts

Sign-in uses an email link (or a 6-digit code) through Supabase Auth, with no passwords. Projects, sounds and vocal takes belong to the signed-in user, and row-level security makes sure each user sees only their own. Audio files are kept in a private storage bucket, under a folder named after each user's id. When you're signed out, the app still works, but only on that device.

**Supabase Auth settings** (Authentication, then URL Configuration):
- Site URL: `https://sampleboy.vercel.app/`
- Redirect URLs: `https://sampleboy.vercel.app/**`

## Database

The schema is in `supabase/migrations/`.
