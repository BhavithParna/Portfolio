# Library: other ways to show the same 19 books

29 December 2026. Proposal only; no site code was changed.

The content is settled: the 19 books already in the Library. This is only about how they are shown.

**Recommendation: concept 1, one book at a time, its cover breaking into pieces that the wind carries into the next book.**

## The 19 books

Projects (11), in current shelf order. Each opens and is read in place, except BrainEngine.

| Title | What it opens to now |
|---|---|
| Non-Invasive BCI Drone Controller | printed book, has a photo |
| Gamified Rehab Device for Cerebral Palsy | printed book |
| TEER Measurement Device | printed book |
| TeerBench | printed book; leans on the TEER book as its companion software |
| Smart Helmet System | printed book, has a photo |
| Visual Reaction Timer | printed book, has a photo |
| Applied Signal Processing for Visual BCI | printed book |
| Geotagging of Plantation in Hydro Project Catchment | printed book |
| ZeroRisk | printed book |
| Emergency Dashboard | printed book |
| BrainEngine | the neon maze; "Redacted until further notice." |

The others (8).

| Title | What it opens to now |
|---|---|
| Reading | a random Backrooms level, then back |
| The Soundtrack | the same |
| Luca | the photo wall at `/luca` |
| Horror | the scare |
| Something to Stare At | a random Backrooms level, then back |
| Recipes | the same |
| Food | the same |
| Coffee | the same |

Every concept below keeps these actions as they are. The data is in `site/lib/projects.ts` and `site/components/library3d/books.ts`.

## What is wrong now

Seen at 1440x900 and 390x844.

1. **It looks like another site.** Home and Builds are navy, cream and ember. The Library is near-black (`#05070b`) with a brown bookcase and an orange-lit floor. No clouds, moon, navy or type pictures.
2. **Too many colours.** The spines are red, green, mustard, olive, purple and blue. The rest of the site uses four colours.
3. **No heading.** Builds opens on a huge Playfair word with its echo. The Library's heading exists only for screen readers.
4. **Titles are hard to read.** They all run sideways. "Geotagging of Plantation in Hydro Project Catchment" is squeezed into three lines on a spine.
5. **It does not move.** Home and Builds are about 8,000 to 11,000 px of scrolling. The Library is one fixed screen, still until a book is clicked.
6. **The furniture gets the attention.** The bookcase and floor fill more of the screen than the books. The shadow bands on the spines look like a game model.
7. **An open book starts half empty.** The first spread is a large blank left page beside a short right page, with three pill buttons below and the dark bookcase behind.
8. **On a phone** only five books show at once, still sideways, on a case you drag inside a fixed screen. The other pages scroll normally. An open page is a picture of text, so it shrinks with the screen.

The unused clouds version (`/library?v=c`) is much closer to the site: real clouds, moon, uniform covers. Its faults: about eight books on screen, most blurred and unreadable; the nearest is under a quarter of the width; the covers are a brighter blue than the site's navy; the clouds are dimmed to brown.

What to keep: opening a book and reading it in place, the printed pages, and the odd books that do something else.

### Already rejected, so avoided here

Books floating in space with a grid on screen, gold foil, star confetti, procedural stars, a wooden slab, an all-navy page with nothing else in it, info cards, small faint text, numbered lists and side rails.

## References

"Seen" means I opened it in a browser. "Read" means I read an article or page about it.

| Site | What it does | Borrow | Avoid |
|---|---|---|---|
| [Stripe Press](https://press.stripe.com/) (seen) | A row of real book spines; one turns to face you and its title is set large above | One book faces you, with a big readable title | Bracketed mono labels, black background |
| [Cathy Dolle](https://www.cathydolle.com/) (seen) | A list of titles tied to a strip of images by scroll | The list and one picture always agree | Tiny faint text, numbers |
| [Robin Noguier](https://robin-noguier.com/) (seen) | One project per scroll step; large serif title; the page colour changes | One project owns the screen | Dot rail |
| [Patrick Heng](https://patrickheng.com/) (seen) | Bold type, projects travel sideways | Travel between items as the main event | Type so big it hides the work |
| [Bruno Arizio](https://brunoarizio.com/) (seen), [case study](https://tympanus.net/codrops/2019/12/18/case-study-portfolio-of-bruno-arizio/) (read) | One large image, others small at the side; items bend and shrink as they leave the centre | Weight and easing tied to scroll speed | Thumbnail rail, pale small text |
| [Stefan Vitasovic](https://stefanvitasovic.dev/projects) (seen) | 19 projects as a plain list beside large images | Proof that 19 titles fit one list | Numbers, small list type |
| [Aino](https://aino.agency/) (seen) | One large live shape made of characters, which changes on scroll | Type pictures can be big and carry a page | Character noise with no subject |
| [ertdfgcvb Play](https://play.ertdfgcvb.xyz/) (seen) | Live text-character sketches | Craft: tone and edges from characters | Terminal look |
| [Billcreates](https://billcreates.tech/) (seen) | A personal index with live character art; Awwwards nominee | Mixed work in one index | Tables, tabs, panels, mascot: too busy |
| [cratedigger.js](https://risq.github.io/cratedigger/) (seen) | Record crates you flip through, pulling one out | Covers face out; flipping is satisfying | Wooden crates, dozens of covers at once |
| [Interactive 3D bookshop](https://discourse.threejs.org/t/interactive-3d-bookshop-experience/92446) (forum read, demo not opened) | Walk around, pick up a book, read it | Pick up and read without leaving | Walking and collisions; a reply raises its download size |
| [Google's infinite bookcase](https://developers.googleblog.com/en/designing-an-infinite-digital-bookcase/) (read) | A spiral of over 10,000 books; a click brings one forward | The clicked book comes to you | Built for thousands of books, not 19 |
| [Rauno, Craft](https://rauno.me/craft) (seen) | Many small works, each a live piece | Every item is alive in its own way | Grid of cards |
| [Lynn Fisher, archive](https://lynnandtonic.com/archive/) (seen) | Very different designs treated the same way | One treatment makes a mixed set belong together | Version numbers |
| [Figures in the Sky](https://figuresinthesky.visualcinnamon.com/) (seen) | The same stars joined into different figures | Points that become a new figure | Dense lines and labels |
| [Civilization Star Map](https://from2050-github-io.pages.dev/lab/civilization-star-map/) (read) | A sky of items; hover stops it | Hold still while someone reads | Labels fighting stars; phone overflow |

Three patterns recur: one item owns the screen, all items get one treatment, and the move between items is the memorable part.

## The concepts

Sizes: small means mostly existing code; medium means one substantial new piece; large means several.

### 1. The book the wind turns into the next (keeps the book)

One large book faces you on the navy, with a low bank of the hero clouds beneath it. As you scroll, the cover breaks into pieces, and the wind carries them over to settle as the next cover. It is the Builds effect, with books. Covers are one series in site colours: navy, cream, ember or teal cloth, a large Playfair title, and one picture made of characters where one exists.

Desktop

```
 Bhavith Parna                About  Library  Builds  Contact  The room

                       +----------------------+
                       |                      |
                       |  Smart               |   .  '
                       |  Helmet              |  '  . `     pieces leaving
                       |  System              |    .  '  .  on the wind
                       |                      |  .  `       toward
                       |    [type picture]    |     '  .    "Visual Reaction
                       |                      |   `         Timer"
                       +----------------------+
 ~~~~~~~~~~~~~~~~~~~~~~~~~~ clouds ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
```

Phone

```
 Bhavith Parna
 About Library Builds Contact The room

    +----------------------+
    |  Smart               |
    |  Helmet              |
    |  System              |
    |                      |
    |    [type picture]    |
    +----------------------+
 ~~~~~~~~~ clouds ~~~~~~~~~~~~
```

- **Start and end:** the page opens on "Library" in Playfair with its echo, and the word breaks up into the first book. It ends with all 19 titles in large type, so anyone can go straight to "Coffee".
- **Opening:** click or tap. The cover swings open and the book is read in place. The first spread should have something on the left page.
- **Motion:** at rest the book leans slightly to the pointer and its picture plays. On scroll there is one gust, about a second and a half. Scrolling fast skips the books in between. With reduced motion the cover simply changes.
- **The other eight:** they follow the projects in cream cloth. Horror is ember. Food and Coffee are smaller books. Luca could carry a photo of him.
- **Reuses:** the flight engine (`builds/body.ts`, `wind.ts`). It can already carry a painted canvas cut into cells, not only live pictures, so painted covers fit. Also `cover.ts`, `pages.ts`, the open book, the hero clouds and the seven Builds pictures that match projects (drone, rehab, TEER, helmet, reaction timer, visual BCI, hydro).
- **Cost:** medium. New: the page, cover painting, and the handover from flat cover to opening book. Twelve books have no picture; they can start with title-only covers and gain pictures one by one.
- **Risks:** a solid cover has more pieces than a line picture, so speed on phones needs testing first. The handover to the opening book must not jump. It shares its main effect with Builds; here the book stands alone in the centre with no text beside it.

### 2. The pile (keeps the book)

The books lie flat in one tall pile, spines toward you, so every title reads left to right. Each spine is a wide cloth band in navy, cream, ember or teal with its title in Playfair. Together they read as a large typographic list that is also a pile of books. You scroll down it from the top book to the clouds it stands on.

Desktop

```
        +--------------------------------------------------+
        |  Non-Invasive BCI Drone Controller               |
     +--+--------------------------------------------+-----+
     |  Gamified Rehab Device for Cerebral Palsy     |
     +----+------------------------------------------+--+
          |  TEER Measurement Device                    |
          +--------------------------------+------------+
          |  TeerBench                     |
   +------+--------------------------------+---------+
   |  Smart Helmet System                            |  ==>  slides out
   +-------------------------------------------------+
```

Phone

```
 +--------------------------+
 | Non-Invasive BCI         |
 | Drone Controller         |
 +--------------------------+
   | Gamified Rehab Device  |
   | for Cerebral Palsy     |
 +--------------------------+
 | TEER Measurement Device  |
 +-----------------------+--+
 | TeerBench             |
 +-----------------------+
```

- **Opening:** the book slides out of the pile, turns to face you and opens. The pile settles into the gap, and lifts again when it goes back.
- **Motion:** the pile sways a little with scroll speed, like something tall. The book under the pointer eases out a finger's width.
- **The other eight:** they are the lower part of the pile, in cream. Coffee is the thinnest, as now.
- **Reuses:** `book.glb`, `pages.ts`, the opening code, cloud art, `cover.ts` colours.
- **Cost:** medium. New: the pile, its movement and the slide-out.
- **Risks:** five or six books are visible at once, so it is busier than concept 1. It does not use the pixel effect. Lighting must stay matte or it will look like a game again.

### 3. Above the clouds, redone (keeps the book)

You glide over the hero's clouds under the moon and meet one book at a time. Each rises out of the cloud in front of you, holds while you read its cover, then sinks back as the next comes up. This fixes `?v=c`: one large book instead of eight small ones, the site's own navy and cream, and clouds at the hero's brightness.

Desktop

```
              ( moon )
                                  +----------------+
                                  |  TEER          |
                                  |  Measurement   |
                                  |  Device        |
                                  |                |
   ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~|                |~~~~~~~~~
 ~~~~~~~~~~~~ cloud passes in front of its foot ~~~~~~~~~~~~~~
     TeerBench is still under the cloud
```

Phone

```
        ( moon )
     +----------------+
     |  TEER          |
     |  Measurement   |
     |  Device        |
     |                |
 ~~~~~~~~~~~~~~~~~~~~~~~~~
 ~~~~~~~~ clouds ~~~~~~~~~
```

- **Opening:** the book comes to you and opens; the clouds dim behind it.
- **Motion:** slow, tied to scroll, with cloud passing in front of and behind the book.
- **The other eight:** the sky warms toward dusk after BrainEngine, and the cream books begin with Reading.
- **Reuses:** almost all of `library3d/table/`.
- **Cost:** small to medium. Mostly layout, colour and timing.
- **Risks:** it is still books in the sky, the family he called tacky. It is also the least new of the five.

### 4. Titles in the wind (drops the book)

All 19 titles run down the left in large Playfair. The one you are on is cream; the rest are teal outlines, like the echo. One live type picture sits on the right and flows into the next as you scroll.

Desktop

```
   Smart Helmet System                 (outline)

   Visual Reaction Timer               (cream)         [ one live      ]
                                                       [ type picture: ]
   Applied Signal Processing                           [ the timer     ]
   for Visual BCI                      (outline)

   Geotagging of Plantation in
   Hydro Project Catchment             (outline)
```

Phone

```
 [ one live type picture ]

 Smart Helmet System          (outline)
 Visual Reaction Timer        (cream)
 Applied Signal Processing
 for Visual BCI               (outline)
```

- **Opening:** the other titles blow away, the chosen one moves to the top, and its text comes up below in Newsreader. Closing brings them back.
- **Motion:** the same gust as Builds.
- **The other eight:** each needs its own picture, such as a cup for Coffee or headphones for The Soundtrack.
- **Reuses:** nearly all of Builds, plus the project text.
- **Cost:** medium to large. The page is simple, but it needs 12 new pictures before it can launch.
- **Risks:** it looks very like Builds, with a title on the left and a picture on the right. Two such pages in a row weakens both.

### 5. Shapes in the night (drops the book)

The page is the hero's night sky, with the moon as its light. A single scatter of soft points drifts above the clouds. On scroll they gather into one figure at a time, a helmet, a drone, a cup, with its title in large Playfair beneath. Then they loosen and drift into the next.

Desktop

```
        ( moon )               .    .
                          .  .-""-.   .
                            /  . . \
                           | .  .  .|           .
                       .    \_.__._/    .
                              |  |
                      Smart Helmet System
 ~~~~~~~~~~~~~~~~~~~~~~~~~ clouds ~~~~~~~~~~~~~~~~~~~~~~~~
```

Phone

```
   ( moon )
         .-""-.
        /  . . \
       | .  .  .|
        \_.__._/
          |  |
   Smart Helmet System
 ~~~~~~~~ clouds ~~~~~~~~~
```

- **Opening:** the points spread out to the edges, and the text appears in the cleared sky.
- **Motion:** continuous and slow; nothing is ever fully still.
- **The other eight:** they are figures like the rest. BrainEngine never quite forms.
- **Reuses:** hero clouds and moon, the wind, and models from the About section for the helmet, TEER device, timer and headset.
- **Cost:** large. It needs a new point renderer and about 19 figures.
- **Risks:** the closest to the star confetti he rejected. Long abstract projects such as ZeroRisk have no obvious figure.

## Side by side

| | Book kept | Matches the site | Different from Builds | One thing at a time | Cost |
|---|---|---|---|---|---|
| 1. Wind turns the book | yes | strong | fairly | yes | medium |
| 2. The pile | yes | good | yes | no, five or six | medium |
| 3. Above the clouds | yes | strong | yes | yes | small to medium |
| 4. Titles in the wind | no | strong | no | yes | medium to large |
| 5. Shapes in the night | no | good | yes | yes | large |

## Recommendation

Build **concept 1**.

- It uses the effect he has asked for by name: pixels breaking and flowing into the next.
- It keeps the books, and opening one to read it.
- One book fills the screen, so titles are large and level on both desktop and phone.
- It can launch without waiting for 12 new pictures.

**The pile is the second choice.** It is the most distinct from Builds, and the best if he wants to see many books together.

First step: a rough clickable version with three books (Smart Helmet System, Visual Reaction Timer, Coffee), tried on a real phone. That tests the two real risks, speed and the handover to the opening book, before all 19 are made. A rough pile beside it would let him choose by looking.

## Questions for him

1. Which one: the wind turning one book into the next (1), the pile (2), or another?
2. One book on screen at a time, or several visible together?
3. Covers in the site's navy, cream, ember and teal, or keep each book's current colour?

## Limits of this check

- The Library took 33 to 43 seconds to appear in my test browser. That browser has no graphics card and was loading two pages at once, so it says nothing about real visitors.
- None of the concepts has been prototyped. Whether the engine can carry a full cover smoothly is a reading of the code, not a test.
- `PROJECT_CONTEXT.md` has not been updated, because this task allowed one output file.

Screenshots: `/private/tmp/claude-501/s/862576698265/scratchpad/library/` (references in `refs/`). That folder is temporary.

---

# Round 2: what the section is for, and formats other than a library

The section has two jobs:

- **Projects:** every project easy to find and open, without going through the timeline. Builds stays the dated CV.
- **Personal:** the things he keeps on the site because they are about him.

None of the concepts below uses books or shelves. The Round 1 concepts are set aside.

## The 19 items, split by what they really contain

**Projects (11).** Ten open to real text: summary, what he did, tags, sometimes a photo.

| Project | Picture that exists today |
|---|---|
| Non-Invasive BCI Drone Controller | Builds picture, photo |
| Gamified Rehab Device for Cerebral Palsy | Builds picture |
| TEER Measurement Device | Builds picture |
| TeerBench | none |
| Smart Helmet System | Builds picture, photo |
| Visual Reaction Timer | Builds picture, photo |
| Applied Signal Processing for Visual BCI | Builds picture |
| Geotagging of Plantation in Hydro Project Catchment | Builds picture |
| ZeroRisk | none |
| Emergency Dashboard | none |
| BrainEngine | none; reads "Redacted until further notice." and opens the Neon Maze |

**Personal (8).** Only two do something of their own today. The other six open a random Backrooms level and come back.

| Item | What it does now | What the site already has for it |
|---|---|---|
| Luca | Opens the draggable photo wall | The wall, plus a photo of Luca in headphones |
| Horror | Plays the scare once | The scare, and the tape on the room's TV |
| The Soundtrack | Backrooms | Three real playlists with audio, on the room's cassette deck |
| Something to Stare At | Backrooms | Its real page, `/stare`, a full-screen swirl. It still works, but nothing links to it |
| Coffee | Backrooms | An unused counter of cups drunk worldwide today, and the mug in the room |
| Reading | Backrooms | Nothing on the site. A deleted page listed three books, which he would need to confirm |
| Recipes | Backrooms | Nothing |
| Food | Backrooms | Nothing |

## Do the two kinds belong together?

They need **different treatment**.

- A project is something to read. It needs a clear title, a picture and text.
- A personal item is something to do: hear the tape, drag Luca's photos, get scared. Giving it a project-style page makes it feel empty.

They can still share **one page**, as long as the names look related and what happens next differs. Three places were considered for the personal half:

- **The same page.** Visitors who came for projects see it without looking for it. This is the best default.
- **The room.** The deck, TV, mug and Luca's corner are already there, so it is the natural home. But only people who enter the 3D room would find them. Concept 4 covers this.
- **About.** Not advised. He already said About is about him rather than a list of hobbies, and that projects and hobbies live here.

## References

"Seen" means I opened it at 1280x800 and 390x844. "Read" means I only read about it, or it did not load properly for me.

| Site | What it does | Borrow | Avoid | Phone |
|---|---|---|---|---|
| [Brittany Chiang, archive](https://brittanychiang.com/archive) | Every project in one plain table, apart from the curated home page | A full list beside a curated story, like this section beside Builds | Small text, tag pills | Good: drops to year and name |
| [Dennis Snellenberg, work](https://www.dennissnellenberg.com/work) | Large client names in rows, picture on hover, list or grid | Big names as the interface | Filters and columns, too much for 11 | Good: becomes pictures |
| [Lynn Fisher](https://lynnandtonic.com/) | Home page is only a contents list | How little is needed | Numerals and capitals | Good: same layout |
| [Daniel Sun](https://danielsun.space/) | A Work / Story switch in the header | One switch for two jobs | Hiding half the site | Good |
| [Ryo Lu](https://ryo.lu/) | One huge sentence with linked words, then work | Personal things as large words | Tracked mono labels | Good |
| [Ethan Marcotte](https://ethanmarcotte.com/) | Large serif introduction with linked words | Serif links that need no buttons | Needs a written introduction | Good |
| [Tim Holman](https://tholman.com/) | Dozens of project names swirling behind his own | Names as moving material | Constant motion; names are hard to read or catch | Loads, but same problem |
| [Paco Coursey](https://paco.me/) | Whole site as columns of names | Everything at once | Small, faint text | Poor: columns run off the edge |
| [Anthony Fu, projects](https://antfu.me/projects) | Projects under big outlined headings | Outlined type, close to the echo | Icons, faint text | Fair: headings overlap items |
| [Robin Rendle](https://robinrendle.com/) | Photos beside an index of writing | Work and life sharing one page | Two things competing at once | Good |
| [Sina Gholizadeh](https://www.c-na.dev/) | Working 3D desk beside a plain work list | Object scene plus readable list | Retro computer styling | Good: scene stacks above list |
| [HOME 3D](https://acondawayuno.com/) | A room whose objects open chapters, with a plain index of everything | Never make 3D the only way in | Slow start | Scene loaded, but no text showed in my capture |
| [Poolsuite](https://poolsuite.net/) | A retro desktop built around a music player | Music that plays, not a page about music | Windows and icons everywhere | Good: player stays whole |
| [Radio Garden](https://radio.garden/) | Turn a globe to hear stations | One action gives an instant result | Full-screen control | Good, with an app banner |
| [Digital stamps](https://marijanapav.com/stamps) | A family collection you can pick up and inspect | Personal through real objects | Sideways handwritten notes | Good: stamps come after the text |
| [Derek Sivers, now](https://sive.rs/now) | A plain dated page about his life | Directness | Goes stale without upkeep | Good |
| [Nate Steele](https://n8steele.com/) | Shoreline scene with a playable cassette deck and photos | Tapes as the music interface | Long loading screen | Read; it stayed on its loading screen for me |

What this adds up to:

- Plain lists are the fastest way to find a project, and they hold up on phones.
- Sites with 3D scenes still need a list beside them.
- Personal sections work when the thing itself is there: the song, the photos, the object.
- Hover cannot be the only way to see something.

## The four concepts

### 1. All the names

One page with all 19 names in large Playfair: projects in cream, personal items in ember. Choose a name and its letters break up, ride the wind and become that thing.

**Finding a project:** all 11 titles are on screen at once. I set the real titles in the real font to check:

- At 1440x900, 11 projects at 39px and eight personal names fit on one screen.
- At 390x844, all 19 fit on one screen at 21px.

**Personal side:** each name turns into something that works.

- The Soundtrack becomes a cassette, and his playlists play.
- Luca becomes Luca's photo, then the photo wall.
- Horror plays the tape or the scare.
- Something to Stare At opens the swirl.
- Coffee becomes a mug filling with the live count.

```
Desktop
Non-Invasive BCI Drone Controller
Gamified Rehab Device for Cerebral Palsy
TEER Measurement Device                       [ the chosen thing forms here;
TeerBench                                       moon and a little cloud
Smart Helmet System                             when nothing is chosen ]
Visual Reaction Timer
Applied Signal Processing for Visual BCI
Geotagging of Plantation in Hydro...          Reading  The Soundtrack  Luca
ZeroRisk                                      Horror  Something to Stare At
Emergency Dashboard                           Recipes  Food  Coffee
BrainEngine

Phone                         After tapping Smart Helmet System
Non-Invasive BCI Drone...     [ picture forms from the letters ]
Gamified Rehab Device...      Smart Helmet System
TEER Measurement Device       summary, what he did, photo
...                           (back returns to the same place)
Reading
The Soundtrack
Luca
...
```

- **Opening:** hovering or focusing previews; clicking opens. On a phone, one tap opens. A project keeps its picture and shows its existing text as normal page text, with its own link.
- **Motion:** still until someone chooses. Moving to another name sends the first picture's characters into the next. The wind differs every time, as on Builds.
- **Reused:** the Builds flight engine, wind and seven pictures; the Echo heading; project text; Luca wall; scare; `/stare`; playlist audio; coffee counter.
- **Build cost:** medium. New work is the page, four project pictures, the personal pictures, and playing music outside the room.
- **Risks:**
  - It could feel like Builds again. Using photos built from characters where they exist would help.
  - Fast mouse movement must not set off a burst of changes, so it should wait briefly before starting.
  - Photo-level detail in the engine is untested on phones.

### 2. The list, then his things

The page opens on a large project list. Scroll past it and the night sky opens onto a small group of his real things: cassette deck, TV, mug, photo of Luca. They are the objects from the 3D room, each doing its job.

**Finding a project:** the list fills the first screen.

**Personal side:** the strongest of the four, because you handle his things. The empty items are the weakness: Recipes, Food and Reading have no object that does anything.

```
Desktop, first screen                 Desktop, after scrolling
Projects (echo heading)               moon, clouds
Non-Invasive BCI Drone Controller
TEER Measurement Device                  [ TV ]        [ Luca's photo ]
Smart Helmet System      [picture]             [ cassette deck ]
Visual Reaction Timer                       [ mug ]
...

Phone
Project list, then one object per screen, swiped or scrolled:
[ cassette deck ]
The Soundtrack
```

- **Opening:** a project opens to its existing text. An object works where it stands: press play, turn the TV on. Luca opens the wall. BrainEngine still opens the Neon Maze.
- **Motion:** the last picture from the list breaks up and settles as the first object. After that, objects move only when touched.
- **Reused:** the room's deck and TV models, audio and video; Luca wall; project text; clouds and moon; the Builds engine for the handover.
- **Build cost:** large. The deck and TV code expects the room's engine around it, so it must be adapted. Some items also need new objects.
- **Risks:**
  - It can turn into clutter, or repeat the room.
  - 3D adds loading time on phones.
  - Floating objects could recall the floating books he rejected, so they need a ground to stand on.

### 3. Night and day

One page with two sides. Night holds the projects on navy. Day holds the personal side, above the clouds on warm cream. A switch sweeps from one to the other, spreading like the cassette deck's skin change that he liked.

**Finding a project:** night is the default, so the list shows at once.

**Personal side:** it gets its own light and mood. The day side shows one thing at a time, large, with the other names beneath it.

```
Desktop, night                        Desktop, day
Projects   Me                         Projects   Me
Non-Invasive BCI Drone Controller     sun, cloud tops
TEER Measurement Device                     [ Luca, large ]
Smart Helmet System     [picture]
...                                   Luca  The Soundtrack  Horror  Coffee
                                      Reading  Recipes  Food  Something to Stare At

Phone
The same two sides. The switch sits under the masthead, one tap.
```

- **Opening:** projects open to their existing text. Personal items play or open on the day side.
- **Motion:** one sweep from the point you pressed. Clouds part, the moon sets, the sun rises.
- **Reused:** cloud cut-outs, moon and sky from the current Library; the approach behind the deck's skin wave; project text; Luca wall; audio.
- **Build cost:** medium to large. The day side needs its own colours and pictures.
- **Risks:**
  - Many visitors will never press the switch, so the personal side is easy to miss.
  - A bright side is a new look for the site, which is called Night Edition.

### 4. A projects page, and the room for everything else

Split them completely. This page becomes projects only. The personal items live in the 3D room, where most already have an object. One line at the end of the page, "The rest is in my room", flies you in.

**Finding a project:** the simplest and fastest of the four, with nothing else on the page.

**Personal side:** the room is the most personal thing on the site. It needs a plain list of what is in it, for people who do not want to explore.

```
Desktop
Projects (echo heading)
Non-Invasive BCI Drone Controller
Gamified Rehab Device for Cerebral Palsy
TEER Measurement Device                [ picture ]
...
BrainEngine

The rest is in my room  ->  camera moves in to the desk

In the room
The Soundtrack = cassette deck     Horror = TV     Coffee = mug
Luca = Luca's corner               Something to Stare At = window

Phone
Same list and same line. The room's phone view was not tested here.
```

- **Opening:** projects open to their existing text. Personal links go straight to the matching object.
- **Motion:** the wind effect on project pictures, then one camera move into the room.
- **Reused:** nearly everything, including the room's guided tour stops.
- **Build cost:** small to medium. New work is the projects page, links to objects in the room, and places for Reading, Recipes and Food.
- **Risks:**
  - The personal side is hidden behind a heavy 3D load.
  - It weakens the reason he gave for having this section at all.

## Side by side

| | Finding a project | Personal feel | Fit with the site | Phone | Build cost |
|---|---|---|---|---|---|
| 1. All the names | very fast | good | strongest: uses the Builds effect | strong | medium |
| 2. The list, then his things | very fast | strongest | strong | fair | large |
| 3. Night and day | fast | good, but easy to miss | good; the bright side is new | good | medium to large |
| 4. Projects page plus the room | fastest | strong, but hidden | strong | page good; room untested | small to medium |

## Recommendation

Build **concept 1, All the names**.

- Projects and personal items are visible together, and neither gets in the way of the other.
- It is still at rest. The only big movement is the one he asked for: pixels breaking and flowing into the next thing.
- Projects open to read. Personal items play, move or scare. That gives each kind its own treatment without a second page.
- It works the same way on a phone.

Concept 2 is the one to choose if the personal side matters more to him than cost and speed. Its objects could also be added to concept 1 later.

**Rough out first:** all 19 names on the page, with four of them working:

1. Smart Helmet System: letters become the picture, then its text opens.
2. Visual Reaction Timer: shows one project flowing into another.
3. The Soundtrack: letters become a cassette and a song plays.
4. Luca: letters become the headphones photo, then the wall.

Try it on a real phone as well. If the change from name to thing does not feel good with these four, the concept fails and concept 2 is next.

## Choices for him

1. Concept 1, or another?
2. Reading, Recipes and Food have nothing behind them yet. Leave them out until they do, or keep the Backrooms joke? One surprise is funny; several in a row feel broken. My suggestion is to keep it on one.
3. "Library" no longer fits as the menu name. "Index" is a plain option.

## Limits of this round

- The fit test covered only the names at two screen sizes. The full layout with a picture has not been mocked up.
- No motion was prototyped.
- Site checks were first screens in an automated browser, so "good on a phone" means the layout held up, not that every interaction was tried.
- Fit tests: `/private/tmp/claude-501/s/862576698265/scratchpad/library/mock-sheet.png`. That folder is temporary.
