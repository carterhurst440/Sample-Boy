# Sample Boy

A sample-based music sketchpad that runs in the browser, on desktop and on a phone.

- Multitrack timeline with a tempo, bar grid and a draggable loop bar
- **Audio tracks**: drop a sample on the grid, then draw a volume line on each clip
- **Keys tracks**: play a sample across pitch from MIDI sections in a piano roll, with a MIDI keyboard or the computer keys
- **Vocal tracks**: record over the loop again and again, and each pass becomes a take you can switch between
- Per-track effects (filter, drive, delay, reverb, compressor), EQ, volume and pan
- Sound generation with the ElevenLabs sound-effects API
- Sounds, takes and projects sync through Supabase (project: Sample Boy)
- Export the song as a WAV file

It's a single file, `index.html`: vanilla JS with no build step. Hosted on GitHub Pages.

## Projects

Projects autosave to the cloud about 1.5 seconds after each change. The pill in the top bar shows whether the project is saved. **Projects** lists every project, and from there you can open, rename, copy or delete one, or start a new one. The app reopens your last project on any device.

## Database

The schema is in `supabase/migrations/`. The anon key in `index.html` is public by design. The current policies let anyone holding it read and write, so add authentication before sharing the app.
