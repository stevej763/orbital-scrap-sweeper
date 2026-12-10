# Soundtrack

Drop `.mp3` files in this folder and rebuild (or just save while `npm run dev` runs).
The game shuffles them and loops forever, crossfading between songs.

The song title shown in game comes from the filename: the extension and a leading
track number (`01 `, `02-`) are removed and `_` becomes a space. So `03-Drifting_Home.mp3`
shows as "Drifting Home" and `12-Baton - Gleam.mp3` as "Baton - Gleam".
