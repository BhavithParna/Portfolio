# my portfolio

hey, welcome. the actual site is over at [bhavithparna.netlify.app](https://bhavithparna.netlify.app) if you'd rather look at it than read about it.

one thing to get out of the way first. this is not a resume. if you came here to work out whether i can do the job, this site is a bad way to find out, and you should just ask me for the real thing. i build this because it's fun, and that's about the whole reason it exists.

what it actually is is somewhere for me to play. i'll come across some component or shader or animation at 1am, think "huh, that's cool", and then it's in the site by the weekend whether or not it had any business being there. at the moment there's a bookshelf you browse instead of a project list, an intro that draws itself, some ferrofluid churning around behind the posters, and a whole page that exists for no reason other than staring at. none of that is load bearing. that's sort of the point of it.

it also changes constantly, so half of what i just described might not survive the month. stuff i was proud of in march is gone. i'm sure some of what's in here right now is going the same way.

roughly four months of evenings have gone into it and this is where it's landed, which is not really anywhere in particular. we'll see.

if you've come across something cool i should try, some strange component or effect or an idea that shouldn't work, tell me. i'll almost certainly build it.

(it's next.js. `npm run dev`, if you really want.)

## Layout

| Path | What it is |
| --- | --- |
| `site/` | The website: Next.js 16, React 19, three.js. Netlify builds from here. |
| `public/room/` | The 3D room's baked models, light maps, textures, sound and video. Copied into `site/public/room/` before every dev start and build. |
| `room-src/` | The room's source: Python run inside Blender that builds, bakes and exports `public/room/`. See `room-src/README.md`. |
| `scripts/` | `build-site.sh` (build, optionally serve) and `city/` (the skyline outside the window). |
| `docs/` | Specs, decisions, research notes and the old change log. |
| `PROJECT_CONTEXT.md` | Running log of what was built, decided and left open. |

## Pages

| Address | Page |
| --- | --- |
| `/` | The 3D room |
| `/home` | Hero, About, Contact |
| `/channels` | The Index: a television with one channel per project |
| `/builds` | Timeline of projects, each drawn in ASCII |
| `/luca` | Photos of the dog |
| `/stare` | The page for staring at |

## Running it

Needs Node 22.

```sh
cd site
npm install
npm run dev          # http://localhost:3000
```

| Command (in `site/`) | Does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm run check` | Typecheck, lint and unit tests |
| `npm run format` | Format with Prettier |

A route folder must never be named `index`: a production build serves it as `/`. Check new pages with `npm run build && npm start`, not only in dev.

Pushing to `main` deploys to Netlify. CI (`.github/workflows/ci.yml`) runs the checks and a build on every push to `main` and on pull requests.
