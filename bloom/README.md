# 🌸 Bloom Music Player

Soft, minimal, cozy music player — with a persistent Node.js backend.

## ▶️ Run

**Windows:** Double-click `START.bat`

**Mac/Linux:**
```bash
chmod +x start.sh && ./start.sh
```

**Manual (any platform):**
```bash
node server.js
# open http://localhost:3000
```

> Requires **Node.js v16+** — free from [nodejs.org](https://nodejs.org)  
> No `npm install` needed — zero dependencies

---

## 📂 Project Structure

```
bloom/
├── server.js          ← Backend (pure Node.js, no npm)
├── package.json
├── START.bat          ← Windows launcher
├── start.sh           ← Mac/Linux launcher
├── public/
│   ├── index.html
│   ├── style.css
│   └── script.js
├── uploads/           ← Audio files stored here
└── data/
    └── library.json   ← Track metadata, playlists, settings
```

---

## 🎵 How to Add Music

1. Open the player at http://localhost:3000
2. Click **"Add songs"** or **drag & drop** audio files
3. Supported: **MP3, WAV, OGG, FLAC, M4A, AAC, OPUS**
4. Files are uploaded to `uploads/` and indexed in `data/library.json`
5. Your library persists across restarts

**Filename tip:** Name files as `Artist - Song Title.mp3` for automatic metadata parsing.

---

## ⌨️ Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Space` | Play / Pause |
| `Alt + →` | Next track |
| `Alt + ←` | Previous track |
| `↑ / ↓` | Volume up/down |
| `M` | Mute |
| `S` | Toggle shuffle |
| `R` | Cycle repeat (off → one → all) |
| `L` | Like / unlike current track |

---

## 🌐 API Reference

### Tracks
```
GET    /api/tracks                    List all tracks (supports ?q=search&sort=title&page=1)
POST   /api/tracks                    Upload audio files (multipart/form-data)
GET    /api/tracks/:id                Get single track
PATCH  /api/tracks/:id                Update metadata (title, artist, album, duration)
DELETE /api/tracks/:id                Delete track + file
GET    /api/stream/:id                Stream audio (supports Range for seeking)
POST   /api/tracks/:id/like           Toggle like (syncs with Favorites playlist)
```

### Playlists
```
GET    /api/playlists                 List all playlists
POST   /api/playlists                 Create playlist { name, description }
GET    /api/playlists/:id             Get playlist with hydrated tracks
PATCH  /api/playlists/:id             Update name/description
DELETE /api/playlists/:id             Delete (not built-ins: favorites, recent)
POST   /api/playlists/:id/tracks      Add track { trackId }
DELETE /api/playlists/:id/tracks/:tid Remove track
PATCH  /api/playlists/:id/reorder     Reorder { tracks: [id, id, ...] }
```

### Other
```
GET    /api/settings                  Get player settings
PATCH  /api/settings                  Save settings (volume, shuffle, repeat, lastTrackId)
GET    /api/search?q=query            Search tracks and playlists
GET    /api/stats                     Library stats (total tracks, size, top artists)
GET    /api/health                    Server health check
```

---

## ☁️ Deploy Online (Free)

### Railway
1. Push to GitHub
2. Connect at [railway.app](https://railway.app)
3. Set `PORT` env variable (Railway sets it automatically)
4. Deploy — get a live URL

### Render
1. Push to GitHub  
2. New Web Service at [render.com](https://render.com)
3. Start command: `node server.js`
4. Free tier available

### Fly.io
```bash
# Install flyctl, then:
fly launch
fly deploy
```

> **Note:** Free tiers have ephemeral storage — uploads won't persist. For persistent music storage on free tiers, add a volume mount or use Fly.io's persistent volumes.

---

## 🌸 Features

- **Persistent library** — music files saved to `uploads/`, metadata in `library.json`
- **Audio streaming** with Range request support (seeking works perfectly)
- **Playlists** — create, edit, reorder, delete
- **Auto-built playlists** — Favorites (liked tracks) and Recently Played
- **Search** — filter by title, artist, album
- **Settings sync** — volume, shuffle, repeat, last track saved server-side
- **Like tracks** — heart button in playlist, syncs to Favorites
- **Theme extraction** — album art color shifts the UI
- **Soft animations** — fade, slide, scale transitions
- **Drag & drop** upload anywhere on the page
- **Responsive** — works on phone/tablet on same WiFi
