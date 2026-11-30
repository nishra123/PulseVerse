# PulseVerse 🎆

**The concert where the whole world shows up.** A real-time multiplayer virtual concert in the browser. Fans from anywhere create an avatar, claim a unique username and join a shared, synced show with lasers, fireworks, a giant DJ and a "zero gravity" moment.

| Avatar creator | Live show |
|---|---|
| ![Lobby](docs/lobby.png) | ![Drop](docs/the-drop.png) |

| Stadium | Human avatars |
|---|---|
| ![Stadium](docs/stadium.png) | ![Avatars](docs/avatars.png) |

| Phone controls | Consent-based connect | Emoji picker |
|---|---|---|
| <img src="docs/mobile.png" width="240"> | <img src="docs/connect-request.png" width="240"> | <img src="docs/emoji-picker.png" width="240"> |

## Play online

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/nishra123/PulseVerse)

One click deploys your own copy (free plan, WebSockets supported). Share the `https://….onrender.com` link with friends. On the free plan the server sleeps after ~15 min without visitors and takes ~1 min to wake up on the next visit.

## What's new in v0.8: runway and B-stage

- A **runway** runs from the front of the stage into the crowd and ends in a round **B-stage**. It has LED front panels on its sides, glossy flooring, glowing edge strips and steel barriers along both sides; the main barrier opens where the runway passes through. Fans can't walk onto it.
- **NOVA walks out** twice a show (driven by the shared show clock, so everyone sees the same thing): he leaves the decks, jogs down the runway waving, and **arrives on the B-stage exactly on the main drop**. There he cheers, claps, dances and works each side of the crowd, and **turns to wave at you** if you're standing close. Then he heads back to the decks.
- **B-stage pyro**: flames and CO₂ fire around the B-stage when he arrives, with smaller bursts every 4 bars while he's out. The side screens follow him with live close-ups, and nearby fans turn to watch him.
- The booth and DJ are now **human-sized** (previously a 7.5 m giant), like a real show where the screens provide the close-ups.
- The giant crowd balloons were removed.
- The main stage, runway and B-stage are all **2 m high** and perfectly level (realistic concert height), so NOVA walks straight out from the decks.

## What's new in v0.7: stadium-show atmosphere and more human fans

### 🎆 Show effects, cued by the music
A show controller (`public/js/fx.js`) turns the light director's cues (kick, snare, level, build-up, drop, phrase) into stadium effects:

| Effect | When it fires |
|---|---|
| **LED wristbands** on every fan in the stands (~2,600) | always on: sparkles in quiet parts, waves sweeping round the bowl, left/right splits, pulses on the kick, rainbow after a drop, full white flash on the drop |
| **Flame jets** (8 along the stage front, with fire light on the stage and crowd) | chase across the stage for 2 bars on a drop; full line every 4 bars when it's pumping |
| **CO₂ cannons** | blast on drops and phrase starts; short puffs as a build-up peaks |
| **Fireworks** (peony, ring, golden willow, crackle) | launched from the stadium rim so they **burst exactly on the downbeat**: launch time = burst time − flight time |
| **Confetti cannons** | on drops; confetti flutters down and settles on the floor |
| **Searchlights** | sweep the sky from the stadium roof, faster when it's loud |

The stand crowd turns into silhouettes while the show runs (so the wristbands glow), and lights up again between shows when the floodlights come on.

### 🧍 More human fans and DJ
Muscle-shaped tapered limbs, trapezius muscles, a sculpted head (jaw, chin, cheekbones), 3D eyeballs that glance around, nose with bridge and nostrils, five-finger hands, rounded sneakers, skin with a soft sub-surface sheen, glossy hair, fabric creases, T-shirt/hoodie prints, and idle life (breathing, weight shifts, looking around).
> GTA-level people are photo-scanned characters made by large art teams. The next big step here would be loading licensed rigged 3D characters (glTF) in place of the generated bodies.

## What's new in v0.6: graphics

**Sharp by default.** Earlier versions lowered the rendering resolution whenever the frame rate dipped, so phones often rendered at about half resolution and looked blurry. Now a quality system turns off *effects* first and keeps native resolution (up to 2× on desktop, 1.5× on phones). Only **Battery saver** renders at 1×.

Pick a mode under ⚙️ (or add `?q=ultra|high|medium|battery` to the URL):

| | Ultra | High | Medium | Battery saver |
|---|---|---|---|---|
| Resolution | native, max 2× | native, max 2× | native, max 1.5× | 1× |
| Anti-aliasing | 4× MSAA | 4× MSAA | 2× MSAA | off |
| Soft shadows (crowd & DJ, from the stage backlight) | 2048 px | 1024 px | – | – |
| LED wall lights the stage (area light) | ✓ | ✓ | ✓ | – |
| Mirror floor reflections | ✓ | – | – | – |
| Ambient occlusion (GTAO) | ✓ | – | – | – |
| Live-camera side screens (DJ close-ups / crowd shots) | every frame | every 2nd | every 3rd | visuals only |
| Colour grade, vignette, film grain | ✓ | ✓ | ✓ | – |

**Auto** (the default) starts at High on desktops and Medium on phones, steps effects down if the frame rate drops below 28 fps and back up when there is headroom. Floors use 1024 px textures on desktop.

![Ultra](docs/hd-ultra.png)

## What's new in v0.5

### 📺 YouTube video on the stadium screen (no more pop-up)
The video plays **on the centre LED screen above the DJ**: a CSS perspective transform (a homography computed from the screen's projected 3D corners) maps the YouTube player onto the screen every frame, so it moves with the camera. The player element stays 640×360 (above YouTube's minimum size), and playback only **starts** while the screen is at least half on screen, per YouTube's autoplay rule. Turn away and it simply goes out of view, like scrolling past a video.

> **Why not download the songs?** YouTube's terms forbid downloading videos, and NCS's own policy (as quoted by developers) treats use in games/apps as commercial use that needs a signed licence. PulseVerse therefore plays YouTube songs through YouTube's player only. To use real audio files, add properly licensed tracks to **Your music** (below).

### 💿 "Your music" mode: licensed audio files with full analysis
Drop audio files into `public/music/` and list them in `public/music/tracks.json`:
```json
[{ "id": "my-track", "title": "Song", "artist": "Artist", "sources": ["song.mp3"], "credit": "CC BY 4.0, https://…", "link": "https://…" }]
```
Use music you have the rights to, e.g. Creative Commons tracks (credit them as their licence requires), your own productions, or tracks you have licensed. A generated demo track (`NOVA – Pulse Set`) is included.
Everyone in a room hears the same file at the same position (synced to ±0.25 s), and the credit scrolls on the LED wall and ribbon board.

### 💡 Light director: lights driven by the music itself
Built on standard music-analysis techniques (spectral-flux onset detection with adaptive thresholds, autocorrelation tempo, beat-grid phrase/drop detection; similar in spirit to the beat grids and phrase detection of DJ lighting tools like SoundSwitch):

| Source | How cues are made | Accuracy |
|---|---|---|
| Synth vibes | The synth reports every kick, clap and hat as it schedules it (latency-compensated) | sample-exact |
| Your music | Offline analysis per track (cached): tempo, beat phase, kick/snare/hat onsets snapped to the beat grid, loudness curve, drops and build-ups. Cues fire by song position, independent of frame rate | demo track: 128 BPM exact, beat ±8 ms, drop found at the exact bar, 87.5% of kicks found with 9 false alarms |
| YouTube songs | Browsers can't read the audio, so lights follow the beat grid (tap 🥁 once per song) | as tapped |
| Anything else | Live spectral flux per band from the Web Audio analyser | frame-rate dependent |

Cues drive the fixtures: kick → blinders, subs, LED flashes, crowd jumps; snare/clap → laser flashes + strobes in drops (kept under 3 per second); hats → shimmer; level → overall intensity; **drop** → fireworks, blinders on every beat, moving heads converge on the DJ; **build-up** → rising energy.

### 🏟️ HD stage and a human DJ
- Solid stage: LED video fascia on the deck front, subwoofer row, glossy floor, steel lattice truss roof on four towers, hanging line-array PA, moving-head fixtures with soft volumetric beams, blinders, stage haze, and a backstage wall that closes the stadium bowl.
- **NOVA is now human**: a scaled-up avatar (headphones, leather jacket, chain, LED bands) at a booth with two decks, a mixer and a laptop. He works the decks, cues in his headphones, fist-pumps and throws his hands up on drops.
- Rendering: 4× MSAA through the post-processing chain (2× on phones), concert-lit environment reflections on metal/gloss/leather, 512 px textures with 16× anisotropic filtering on desktop, double-resolution faces, LED pixel-grid screens, contact shadows under every avatar, and a front-of-house key light.

## What's new in v0.4

### 💡 Light show locked to the beat
- **Moving-head spotlights** jump to a new position on every beat (chosen the same way on every screen) and converge on the DJ on off-beats during drops.
- **Lasers** change formation every bar: fan → sweep → scissor → tilt-on-the-beat.
- **Blinders** (warm lamp rows on the front truss) fire on each downbeat, and on every beat for the first 2 bars of a drop.
- LED wall and stadium ribbon flash on the kick; colours swap every 4 bars; crowd jumps on the beat.
- Flashing stays under 3 per second (the WCAG safety limit), and is softened when the device has *Reduce motion* turned on.

### 🥁 Tap-to-sync for YouTube songs
Browsers can't read audio from inside a YouTube player, so automatic beat detection isn't possible for the playlist. Instead, any fan taps 🥁 and taps along with the song (16 taps, about 8 s). The app fits a tempo and beat phase (snapped to whole-number BPM so it doesn't drift over the song), shares it with the room, and the server saves it per song in `data/beats.json`. In simulation: 98.6% of tap sessions give the exact tempo, with the beat within ~13 ms for the whole song. Uneven taps are rejected. Synth vibes are always beat-exact.
> On Render's free plan the disk is reset on each deploy, so saved beat grids are lost then. A small database (or committing `data/beats.json`) keeps them.

### 📺 Compact YouTube tile
The "Now playing" card is gone. Credits now scroll **only inside the stadium** (stage LED wall + ribbon board). The video is a 200×200 tile you can drag to any corner. YouTube's terms require it to stay visible, so ✕ hides it and switches you to the synth set; 🎵 brings the songs back.

### 😀 WhatsApp-style emoji
- Quick bar shows your **6 most recent** emoji (newest first). Keys 1–6 on desktop, **E** opens everything.
- Full picker: Recent, Smileys & People, Animals & Nature, Food & Drink, Activity, Travel & Places, Objects, Symbols, Flags (~1,870 emoji, Unicode 15, from `unicode-emoji-json`, MIT), with search.
- The emoji pops above your head and your avatar acts it out: 😂 laughs, 👏 claps, 😱 hands-on-head, 😢 slumps, 🤦 facepalms, 👍 thumbs-up, ❤️/😍 heart hands, 💃 dances, 🙌🔥 cheers, 👋 waves…
- **Multi-touch:** emoji buttons react on touch-down, so you can tap them with a second finger while steering with the joystick.
- Server only accepts real emoji, max 5 per second per fan.

## What's new in v0.3

### 🎵 Real songs from a YouTube playlist (with credits)
- The **Playlist** vibe (default) plays [this playlist](https://www.youtube.com/playlist?list=PLRBp0Fe2Gpgn8Y9qI-p0aTxVtw8onBSFj) in a random order, one song after another.
- Everyone in a room hears the **same song at the same moment**. The server shuffles the order and broadcasts each track's start time; every browser keeps its player within ~1.5 s of that.
- **Credits on screen:** a "Now playing" card shows song, artist, "Music provided by &lt;channel&gt;" and a *Watch on YouTube* link. The title also scrolls on the stage LED wall and the stadium ribbon board.
- Uses YouTube's **official embedded player**: plays count as YouTube views for the artists, and the player stays visible (YouTube's API terms require ≥200×200 px, no hidden players).
- The playlist ID is fixed in the code, so nobody can make a room play other videos. Unavailable or non-embeddable videos are skipped automatically.
- If YouTube can't load (blocked network, school Wi-Fi…), it falls back to the built-in synth set.
- iPhone/Safari may need one tap on the player ("▶ Tap to start the music").

### 🧍 Human avatars
Jointed skeleton (hips, knees, ankles, shoulders, elbows, neck) with walk, groove and emote animations. Options modelled on popular avatar creators:
**Body** (type, height, 8 skin tones) · **Face** (eye colour, facial hair, freckles) · **Hair** (8 styles, 9 colours) · **Outfit** (T-shirt, hoodie, leather jacket, flannel, tank · jeans, joggers, shorts, skirt · sneakers, high-tops, boots) · **Extras** (sunglasses, headphones, cap, beanie, chain, LED wristbands).
Materials are **generated textures with normal maps** (`public/js/textures.js`): cotton jersey, denim twill, fleece, pebbled leather, flannel plaid, knit, skin pores, hair strands. They are fully original (no licensing issues, nothing to download). The face is painted per avatar (iris, lids, brows, lips, freckles, beard).

### 🏟️ Stadium
Two raked seating tiers with ~2,600 animated fans (900 on phones) who jump on the beat and raise **phone lights** in the chill sections, a scrolling **LED ribbon board**, roof canopy, four **floodlight towers** (on only between shows), steel **crowd barricade**, tiled event flooring, coloured **stage wash** lighting and a night-sky dome.

### 🐛 Fixes
- Chat messages appeared twice for the sender (shown locally *and* echoed by the server). Now they are shown once, after the server echo. Android keyboard double-Enter is ignored too.

## What's new in v0.2

### 🎧 Vibe lobbies
Pick **EDM ⚡ (128 BPM)**, **Synthwave 🌆 (108)**, **Lo-fi 🌙 (82, swung, vinyl crackle)** or **Hip-hop 🎤 (90, 808 glide)** in the lobby. Each vibe has its own generated track and its own rooms, so you meet people who like the same music.

### 📱 Phones (Android / iPhone) and Mac
- Virtual joystick (analog speed), jump button, swipe to look, pinch to zoom, tap a fan to open their card
- Landscape and portrait layouts, notch/safe-area aware, no accidental page zoom or pull-to-refresh
- Adaptive quality: lower resolution, half-res glow and a smaller NPC crowd on phones; it automatically drops resolution and then glow if FPS falls
- Screen stays awake during the show (Wake Lock), audio resumes after switching apps, fullscreen + landscape lock on Android
- Mac: trackpad pinch / scroll-wheel zoom, Safari audio unlock, `roundRect` fallback for older Safari

### 🔗 Connect safely (Instagram / Snapchat / Discord)
1. Turn on **Open to connect** (requires confirming 13+ and at least one valid username). A 🔗 appears on your name tag.
2. Tap a fan (or 👥 → Connect). They get **Accept / Not now / Block**.
3. If accepted, **each person picks which handles to share**.
4. Handles are revealed **only if both people share**, and only to each other.

**Security design**
| Risk | Protection |
|---|---|
| Account takeover | PulseVerse never asks for passwords, logins or OAuth tokens: only public usernames |
| Handles exposed in the lobby | Never broadcast, never sent at join, never stored on the server; held in memory only during the exchange, then discarded, and never logged |
| One-sided sharing | Reveal happens only after **both** sides commit; sharing nothing cancels for both |
| Spam requests | 8 s between requests, max 3 pending per person, 45 s expiry, 5 min cooldown after "Not now" (and the requester only sees a neutral "not available") |
| Harassment | Block (stops chat and requests both ways), Report with reasons (logged for moderation) |
| Sneaking contacts into chat | Server redacts links, @handles, emails, phone numbers and "ig: name" patterns |
| Malicious input | Handles validated against each platform's username format on both client and server, links built with `encodeURIComponent` and opened with `noopener noreferrer`, no HTML rendering of user text |
| Storage on the device | Handles saved in the browser only if you tick "Remember on this device" |

**Next steps for production:** verified accounts via Discord OAuth / Snapchat Login Kit (proves you own the handle; Instagram has no public login API for this), a stronger age check, moderation dashboard for reports, and per-IP connection limits.

## Run it

```bash
npm install
npm start          # http://localhost:3000
```

Open it in two browser windows to see multiplayer. Add `?t=105` to the URL to jump this client to the drop (a dev tool for previewing sections).

## What's in v0.1

| Feature | How it works |
|---|---|
| **Avatar creator** | 4 heads × 4 eyes × 6 headwear × 4 auras × 24 colours, live 3D preview, randomize, remembered in localStorage |
| **Unique usernames** | Live availability check (`/api/check-name`), enforced again on join (case-insensitive), released when a player leaves |
| **Synced show** | Server owns the show clock; clients sync with NTP-style pings, so every fan hears and sees the same beat |
| **Original music** | Synthesized live with the Web Audio API (no audio files, no copyright issues): a 3-min, 128 BPM track with intro, groove, breakdown, zero-G, riser, drop, outro and intermission countdown |
| **Atmosphere** | Curved stage, 44 m LED wall, NOVA the robot DJ (face is a live equalizer), sweeping lasers, spotlights, fireworks on the drop, bloom glow, 36 ambient NPC fans |
| **Zero Gravity** | During that section every fan floats at the same time, because it's driven by the shared clock |
| **Social** | Chat (rate-limited, rendered as plain text), 5 emotes with floating emoji, name tags |
| **Scaling basics** | Rooms ("Stages") cap at 60 fans and new ones open automatically; 15 Hz batched delta snapshots; per-socket flood guard |

```
server.js            HTTP + WebSocket hub: names, rooms, state snapshots, chat, clock
public/js/show.js    Show timeline + Web Audio synth (shared by audio and visuals)
public/js/stage.js   Arena, stage, DJ, lasers, fireworks, NPC crowd
public/js/avatar.js  Avatar builder, name tags, beat-synced animation, emotes
public/js/main.js    Lobby, networking, movement, camera, render loop
```

---

## Roadmap ideas

### Experience
- **Real artists and licensed music**: stream a licensed track or a live DJ set (HLS or WebRTC) and send beat or cue markers alongside it, so visuals stay synced to real audio.
- **Show director timeline**: a JSON cue sheet per show (lasers, colour palettes, camera moves, gravity, fireworks) so new concerts are data, not code.
- **Signature moments**: world transforms (underwater, space, a city skyline), a crowd-wide jump that registers when 80% of fans press Space together, a "light your phone" sea of lights.
- **Song requests and voting**: fans vote on the encore; the result is broadcast to every room.
- **Collectibles**: an attendance badge per show, an exclusive outfit for attending live, and an emote unlocked at the drop.
- **Friends and squads**: join a friend's room, party chat, spatial voice chat (WebRTC/LiveKit) that's louder for nearby players.
- **Mobile**: on-screen joystick, lower-poly crowd and no bloom on weak GPUs, PWA install.
- **Accessibility**: a photosensitivity mode (no strobes), captions for MC lines, colour-blind-safe palettes, a reduced-motion camera.

### Creator tools
- An avatar item editor with uploadable glTF accessories (with moderation).
- Artist dashboard: schedule a show, upload a cue sheet, see live attendance.

### Moderation and safety
- A profanity filter on usernames and chat, report/mute/block, server-side moderation using Claude (see below).
- Account system (OAuth) so names persist and bans stick.

---

## Scaling to a global audience

1. **Shards are the unit of scale.** A "room" of about 50–100 fans is what one player can actually see. Millions attend by running thousands of identical rooms on the same clock (this is how big in-game concerts do it).
2. **Stateless gateways + room servers.** Split this server into (a) a matchmaker/API (usernames, auth, room assignment) and (b) room servers that each host N rooms. Use Redis for the global name registry and room directory.
3. **Region-aware matchmaking.** Deploy room servers in several regions (Fly.io, AWS GameLift, Hathora, Edgegap) and send fans to the nearest one. The show clock is just UTC plus an offset, so every region stays in sync for free.
4. **Bandwidth.** Switch JSON to binary (MessagePack/FlatBuffers), quantise positions to int16, use interest management (only send nearby players at full rate), and use WebTransport/UDP later.
5. **Rendering.** InstancedMesh for crowds, LOD and impostor sprites for distant fans, GPU particles, and adaptive quality based on FPS.
6. **Global "together" feeling.** Aggregate cheers and emotes across all rooms through Redis pub/sub to show a worldwide counter ("2.3M fans are jumping!") and drive crowd-wide effects.
7. **Ops.** Load-test with k6/artillery WebSocket scenarios, add metrics (concurrent users, tick time, RTT), autoscale on room count, use a CDN for static assets.

## Security notes (already handled / still to do)
- ✅ Names validated with a strict regex and globally unique; avatar fields allow-listed; positions clamped; chat stripped of control chars and rendered as text; per-socket message budget; 4 KB max payload.
- ⬜ Add auth, a profanity filter, per-IP connection limits, server-side speed checks (anti-teleport), and TLS (`wss://`) behind a reverse proxy.
