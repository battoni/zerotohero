# The launch video

`zerotohero.mp4`: vertical 1080×1920, 171.8 s (v2), 30 fps, H.264 + AAC, made for WhatsApp. Captions and
music, no voice-over, pt-BR, light theme. It is for the owner to send to friends; the audience is not
developers, so every trail on screen is an everyday one (violão, inglês, corrida, cozinha, pão,
fotografia) and the people are the demo's fictional personas (Alex, Ana, Rafa, Lu, Carla).

Nothing in it is a mock-up of the product: every app scene is the real app (the demo build of this
repo) driven in a headless Chromium with a phone's viewport. Only the opening, the hook, the closing,
the captions and the tap ring are the video's own, drawn with the app's tokens and fonts
(`app/assets/css/main.css`: Figtree, IBM Plex Mono, the violet and the cover colours).

The sources stay out of git for now (the repo is public); `video/.gitignore` keeps `node_modules/`,
`out/` and the `.mp4` out in any case.

## How it is made

| File | What it is |
| --- | --- |
| `timeline.mjs` | Every scene, caption, scroll and tap, in seconds. Edit the video here. |
| `world.mjs` | The video's demo world: the app's `DemoState` (version 11, key `zth_demo_v11`) with non-technical trails, a course, a shared trail, friends' activity and ideas. Video only: `seed/demo/` is untouched. |
| `render.mjs` | Plays the timeline frame by frame, checks the pacing, synthesises the music, runs ffmpeg. |
| `stage.js` | The page-side clock: frozen `Date`, virtual timers, paused animations, timed events, the overlay kept above the app's modal dialogs. |
| `stage.css` | Recording-only CSS (boards, captions, the tap; hides the "Demo" chip and the demo-only notices on "Montar com IA"). App tokens only. |
| `assets/battoni-dev-b.svg` | The Battoni Dev symbol, an unchanged copy of `titus/video/assets/battoni-dev-b.svg`. |
| `tracks/tracks.py` | The fifteen synthesised music beds, copied unchanged from `queroserpioneiro/design/video/tracks/`. Nothing licensed. |
| `out/` | Frames, stills, music, previews; v1 kept as `out/zerotohero-v1.mp4` and `out/stills-v1/`. Gitignored. |

**Deterministic capture.** Chromium never plays anything. For each of the 5154 frames `render.mjs`
sets the page's clock; `stage.js` fires the events due (a tap, a typed letter, a scroll step), sets
`currentTime` on every animation in `document.getAnimations()` (ours and the app's own CSS animations
and transitions, each paused the moment it exists), and a screenshot is taken at 360×640 with device
scale factor 3. From the scene's start, `setTimeout` and `setInterval` run on the same clock, and
`Date` is frozen at Friday 11 December 2026, 15:00 in Brasília plus the clock, so "há 1 hora", the
greeting and "Nesse ritmo, você termina por volta de 8 de janeiro" come out the same on every render.

**One scene, one page.** Each scene is a fresh load with `world.mjs` in `localStorage`, signed in as
Alex (or Ana). A scene may have a `prep`: real taps in the app, off camera, before it starts. The
friend's scene uses one: Alex really shares the running trail with Ana and Rafa in the app, and the
state the app saves (with the notification it wrote for Ana) is what Ana's scene opens with.

**The public host name.** The browser reaches the local server as `zerotohero.battoni.dev`
(`--host-resolver-rules`, nothing leaves the machine), so the share dialog's link reads the real
address and not `localhost`. Plain http is not a secure context, so `stage.js` supplies
`crypto.randomUUID` from `crypto.getRandomValues`. The link shows `http://`, where the live site has
`https://`; it is cut off after "zerotohero.bat" in the field anyway.

**Taps.** The ring appears and closes in; the tap acts 0.6 s later. Typing is 11.1 characters a
second. Scrolls are eased (smootherstep) and slow. Every hook is a `data-testid` and a missing one
stops the render with an error naming it.

## Re-render

```bash
# the app, in demo mode, from the repo root (Node 24)
source ~/.nvm/nvm.sh && nvm use
NUXT_PUBLIC_DATA_MODE=demo npx nuxt build
NUXT_PUBLIC_DATA_MODE=demo NUXT_PUBLIC_SITE_URL=https://zerotohero.battoni.dev PORT=3118 node .output/server/index.mjs &

cd video
npm install
npx playwright install chromium-headless-shell
python3 -c "import numpy, scipy"      # tracks.py needs both; ffmpeg must be on the PATH

node render.mjs                        # frames → music → zerotohero.mp4 (about 10 minutes)
node render.mjs --pacing               # the caption timing table, checked against the rules
node render.mjs --table                # the scene timing table
node render.mjs --stills               # a still at the middle of every caption → out/stills/
node render.mjs --still 24.5,58.8      # stills at those seconds
node render.mjs --scene marco          # only that scene's frames …
node render.mjs --mux                  # … then put the video together again
node render.mjs --mux --track 5        # same picture, another bed
node render.mjs --mux --out out/preview.mp4   # a preview, the final untouched
node render.mjs --contrast             # the text pairs, measured
```

Stop the server afterwards by its PID. ffmpeg: `libx264 -crf 17 -preset slow`, `yuv420p` tagged
BT.709, `aac 160k`, `-movflags +faststart`; the sound fades in over 0.5 s; the picture fades to the
app's background (`--bg`) over the last 1.2 s and the sound over the last 3.5 s. The first frame is
the Zero to Hero mark on that background, so that is WhatsApp's thumbnail.

## Music

Bed 09, "Folk esperançoso" (strummed guitar, marked kick drum, claps, 118 bpm), chosen by the owner on
2026-12-11 for v2, after the feedback that bed 10 ("Eletrônico suave", used in v1) was already in
the titus and queroserpioneiro videos. `render.mjs` generates it at the video's exact length
(`python3 tracks.py 171.8 9` for v2), so the bed is composed to end with the picture.

## Pacing

The owner's rules, checked by `node render.mjs --pacing` on the timeline (the render fails nothing by
itself; run the check after every edit):

- one caption at a time, at least 5 s each; hook and closing sentences at least 6 s;
- a caption never enters or leaves within 1.5 s of a screen change (scene cut, a tap acting, a scroll
  starting or ending, typing starting or ending, the bell's ring);
- after a tap acts, 1.5 s before anything else changes;
- typing between 10 and 12 characters a second;
- captions 19 px at 360 wide (57 px at 1080), weight 800, at most two lines (`stage.js` stops the
  render if one wraps to three).

| Legenda | Cena | Início | Fim | Segundos |
| --- | --- | --- | --- | --- |
| Quer aprender algo novo? | `gancho` | 0:03.4 | 0:09.4 | 6.0 |
| Violão, inglês, cozinha, uma prova… o que você quiser. | `gancho` | 0:09.7 | 0:15.7 | 6.0 |
| O difícil é não desistir no meio do caminho. | `gancho` | 0:16.0 | 0:22.0 | 6.0 |
| Divida em fases e marcos. | `trilha` | 0:26.7 | 0:32.2 | 5.5 |
| E veja quando você termina, no seu ritmo. | `trilha` | 0:33.7 | 0:39.2 | 5.5 |
| Não sabe por onde começar? A IA monta a trilha com você. | `ia` | 0:52.0 | 0:58.0 | 6.0 |
| Cada marco concluído é comemorado. | `marco` | 1:17.2 | 1:23.2 | 6.0 |
| Junte trilhas num curso, na ordem certa. | `curso` | 1:26.5 | 1:32.6 | 6.1 |
| Chame seus amigos para aprender junto. | `compartilhar` | 1:37.8 | 1:45.9 | 8.1 |
| Siga, use como modelo ou estude junto. | `amiga` | 1:59.1 | 2:05.1 | 6.0 |
| Cada um no seu ritmo, todo mundo vendo o progresso. | `juntos` | 2:10.2 | 2:16.2 | 6.0 |
| E um anima o outro a cada marco. | `juntos` | 2:19.2 | 2:25.2 | 6.0 |
| Tem uma ideia ou achou um problema? Me conta por aqui. | `ideias` | 2:34.3 | 2:40.3 | 6.0 |
| Comece a sua: zerotohero.battoni.dev | `fecho` | 2:42.5 | 2:51.8 | 9.3 |
| Desenvolvido por Battoni Dev | `fecho` | 2:44.2 | 2:51.8 | 7.6 |

## Scheme and contrast

Light, throughout. Measured by `node render.mjs --contrast` on 2026-12-11:

| Pair | Use | Contrast |
| --- | --- | --- |
| `--ink` #1b1830 on `--bg` #f2f1fa | board sentences | 15.36:1 |
| `--muted` #625d7c on `--bg` | supporting text, credit | 5.55:1 |
| `--violet` #5b3fe6 on `--bg` | the address in the closing | 5.68:1 |
| `--on-color` #fff on `--violet` | captions | 6.37:1 |
| `--violet` on `--surface` #fff | the tap ring over a card | 6.37:1 |

## Scenes

| # | Part | Scene | Start | Length | What is on screen |
| --- | --- | --- | --- | --- | --- |
| 0 | Abertura | `abertura` | 0:00.0 | 3.0 s | The Zero to Hero mark, "Aprenda o que quiser, no seu ritmo." |
| 1 | 1. Gancho | `gancho` | 0:03.0 | 19.4 s | Three sentences, one at a time |
| 2 | 2. Trilha | `trilha` | 0:22.4 | 18.3 s | Violão do zero, opened directly: phases, progress ring, finish forecast |
| 3 | 3. Montar com IA | `ia` | 0:40.7 | 23.0 s | Typing the goal; a stop on the goal and the research box (caption); a silent stop on Claude and ChatGPT |
| 4 | 4. Concluir marco | `marco` | 1:03.7 | 21.0 s | Tap "Batida com abafado", complete with a link as evidence, the celebration |
| 5 | 5. Cursos | `curso` | 1:24.7 | 10.0 s | "Inglês em 3 meses": the combined ring and its three trails in order |
| 6 | 6. Compartilhar | `compartilhar` | 1:34.7 | 12.8 s | Alex shares "Corrida: dos 0 aos 5 km" with Ana and Rafa |
| 7 | 6. Compartilhar | `amiga` | 1:47.5 | 19.1 s | As Ana, without a caption: the bell rings, Alex's notice; then the choice screen (Seguir / Usar como modelo / Colaborar) |
| 8 | 7. Juntos | `juntos` | 2:06.6 | 20.1 s | Lu's "Cozinha do dia a dia": Lu and Alex each with their own ring; then Amigos, where Alex cheers Lu's newest milestone |
| 9 | 8. Ideias | `ideias` | 2:26.7 | 15.1 s | The lamp → the ideas board, a vote |
| 10 | 9. Fecho | `fecho` | 2:41.8 | 10.0 s | "Comece a sua: zerotohero.battoni.dev", "Desenvolvido por Battoni Dev" |

What the demo cannot show honestly, and what the video does instead:

- **Montar com IA.** In demo mode no AI app is connected and nothing comes back, and the video never
  presents an answer as the AI's. The scene stops at the send row (Claude and ChatGPT ready, the goal
  filled in); it does not show a resulting trail. The page's demo-only notices (files and dictation
  need a real account) are hidden by `stage.css`; the second scroll, to the send row, still passes the
  files, "Sobre mim" and prompt boxes, which sit between them on a phone.
- **The friend's bell.** The notification is real (written by the app when Alex shared), but a demo
  tab cannot receive it live from another person's tab, so Ana's page opens with it already there;
  the bell's ring, which the app plays when the count goes up on load, is held until 1.0 s in so it
  plays after the fade.
- **Colaborar** is picked but not confirmed: confirming would send Alex a request, which the video
  does not need.

## Versions

| Version | Date | Notes |
| --- | --- | --- |
| 1 | 2026-12-11 | First cut, 176.2 s, bed 10. Non-technical trails, group learning in scenes 6–7. |
| 2 | 2026-12-11 | Owner's review: app fix on phones (a milestone's date under its title); demo-only notices hidden on "Montar com IA"; "Seus amigos recebem direto no app." dropped (the bell moment is silent); "juntos" and "torcida" merged; the trail scene opens on the trail; the AI scene stops on the goal and research, then on Claude/ChatGPT. 171.8 s, bed 09 "Folk esperançoso" (chosen by the owner). |
