
## Builds

Shown on /builds, newest first. Edit here, then tell me and I will move it into `site/lib/projects.ts` (the `log` field). A line marked TODO is a fact only you know; it is not shown on the page until filled.

### BrainEngine
- Date: Pending
- Kind: Classified
- What it is: Redacted until further notice.
- What I built: TODO
- Hardest part: TODO (not shown until you write it)
- One number: TODO (not shown until you give one)
- Photo: none yet
- Needed from you: nothing to add until you decide what can be shown

### Non-Invasive BCI Drone Controller
- Date: Feb 2026 – Present
- Kind: Internship
- What it is: An internship project: controlling a drone from EEG in real time.
- What I built: The path from headset to drone. An OpenBCI Cyton board reads the signal and streams it over Lab Streaming Layer. PsychoPy presents the mVEP stimuli, and a Python machine-learning pipeline classifies the responses.
- Hardest part: TODO (not shown until you write it)
- One number: TODO (not shown until you give one)
- Photo: /images/about/bci-headset.webp
- Needed from you: hardest part, in your words; one number (classes, accuracy, latency, subjects, or flight tests); has the drone flown on EEG yet; your own role versus the lab's

### Applied Signal Processing for Visual BCI
- Date: Feb 2026 – Present
- Kind: Research
- What it is: Research into how the brain responds to visual stimuli: eliciting, recording and processing SSVEP and mVEP evoked potentials.
- What I built: The PsychoPy experiments that present the stimuli, and the processing of the recordings.
- Hardest part: TODO (not shown until you write it)
- One number: 2 (evoked responses studied: SSVEP and mVEP)
- Photo: none yet
- Needed from you: the research question; hardest part; a result or a plot; supervisor or lab, if you want it named

### Visual Reaction Timer
- Date: Jan – Mar 2026
- Kind: Third Year Project
- What it is: A portable device that measures visual reaction time, with a web dashboard that tracks results over time. A third-year project, January to March 2026.
- What I built: I led a team of two through the whole build: the hardware triggers and the web dashboard.
- Hardest part: TODO (not shown until you write it)
- One number: 2 (people on the team)
- Photo: /images/about/reaction-timer.webp
- Needed from you: hardest part; timing resolution in milliseconds; how many trials per session (the photo shows 10)

### Gamified Rehab Device for Cerebral Palsy
- Date: Jan 2026
- Kind: Anveshana Competition
- What it is: A wearable that turns physical therapy for children with cerebral palsy into a game, built for the Anveshana competition with a practising doctor.
- What I built: I led a team of four through design and development, shaped around the needs of the doctor's patients. The project received an Appreciation Award.
- Hardest part: TODO (not shown until you write it)
- One number: 4 (people on the team)
- Photo: none yet
- Needed from you: hardest part; which sensors and which exercise; any result from a patient or the doctor; photos (none exist yet)

### TeerBench
- Date: 2026 – Present
- Kind: Companion Software
- What it is: The software for the TEER instrument: a desktop app that drives the device, so it no longer has to be run from a terminal.
- What I built: Live impedance readout with real-time plotting, plus session logging and export for later analysis.
- Hardest part: TODO (not shown until you write it)
- One number: TODO (not shown until you give one)
- Photo: none yet
- Needed from you: hardest part; one number (update rate, or measurements per session); a screenshot; stack and export format

### ZeroRisk
- Date: 2026
- Kind: Web Build
- What it is: A web platform for risk assessment, built end to end.
- What I built: The whole front end and the deployment pipeline, in Next.js, React and TypeScript.
- Hardest part: TODO (not shown until you write it)
- One number: TODO (not shown until you give one)
- Photo: none yet
- Needed from you: what it actually assesses and for whom; hardest part; one number; a link or screenshots

### Emergency Dashboard
- Date: 2026
- Kind: Web Build
- What it is: A live dashboard for emergency response, usable from a wall screen down to a phone.
- What I built: The real-time views and their layout, built in React.
- Hardest part: TODO (not shown until you write it)
- One number: TODO (not shown until you give one)
- Photo: none yet
- Needed from you: what data it shows and where it comes from; hardest part; one number; a link or screenshots

### TEER Measurement Device
- Date: 2025
- Kind: IITH Internship
- What it is: A benchtop instrument for measuring trans-epithelial electrical resistance (TEER), which shows how intact a layer of cultured cells is. Built during a research internship at IIT Hyderabad.
- What I built: The analog front end and the electrode interface that measure impedance.
- Hardest part: TODO (not shown until you write it)
- One number: TODO (not shown until you give one)
- Photo: none yet
- Needed from you: hardest part; one number (noise floor, range, or accuracy against a reference resistor); photos (none exist yet); exact internship dates

### Smart Helmet System
- Date: 2025
- Kind: Minor Project
- What it is: A minor project: a helmet that detects a crash and the presence of alcohol, and sends an alert.
- What I built: The sensor build and the software around it. GPS, an accelerometer and an alcohol sensor feed crash detection, which triggers an emergency alert through an API, and a web dashboard shows the live readings.
- Hardest part: TODO (not shown until you write it)
- One number: 3 (sensors: GPS, accelerometer, alcohol)
- Photo: /images/about/smart-helmet.webp
- Needed from you: hardest part; the crash threshold and how it was tested; who receives the alert

### Geotagging of Plantation in Hydro Project Catchment
- Date: Dec 2023
- Kind: Smart India Hackathon (SIH) 2023
- What it is: A suspended mobile unit that geotags and monitors plantations in the catchment of a hydro project. A Smart India Hackathon 2023 finalist.
- What I built: The unit itself: a Raspberry Pi with a camera, image recognition, colour analysis to follow plant growth, and automatic alerts when something looks wrong.
- Hardest part: TODO (not shown until you write it)
- One number: TODO (not shown until you give one)
- Photo: none yet
- Needed from you: hardest part; one number (team size, teams in the round, or plants tracked); how far the prototype got; photos


## About

Shown on /home#about. Edit here and tell me; the page is `site/components/sections/About.tsx`. Lines marked TODO are things only you can confirm; until you do, the page uses the cautious wording shown.

### Headline
A bench in Hyderabad

### Paragraph 1 (drop cap "I")
I'm Bhavith. I'm in my fourth year of a B.Tech in biomedical engineering at B.V. Raju Institute of Technology in Hyderabad, and I finish in 2027. I started with Lego, and I still learn the same way: I build the thing, then find out where it breaks.

### Paragraph 2
The builds don't stay in one field. In 2023 our team was a finalist at the Smart India Hackathon with a Raspberry Pi and a camera that tracked plant growth in a hydro project's catchment by reading changes in colour. In 2025, for my minor project, I built a helmet that knows when its rider has crashed: an accelerometer for the impact, GPS for the location, an alcohol sensor, and a web dashboard that shows the readings live.

### Photo 1: smart helmet, labels
- MPU-6050 accelerometer (printed on the board, safe)
- GPS module. TODO: confirm the blue square board is the GPS
- Microcontroller. TODO: name it if you like (it looks like a NodeMCU / ESP8266)

### Paragraph 3
The same year I spent a research internship at IIT Hyderabad building a benchtop instrument for TEER, trans-epithelial electrical resistance, which tells you how tightly a layer of cultured cells holds together. Now I'm writing TeerBench, the desktop app that drives it, plots the reading live and logs each session.

### Paragraph 4
Some builds start with a person. For the Anveshana competition in January 2026 I led a team of four on a wearable that turns physiotherapy for children with cerebral palsy into a game. We designed it around what a practising doctor told us their patients needed, and it won an Appreciation Award.
- TODO: confirm "children" (lib/projects.ts says "individuals"; the old About said "kids"). What does the wearable sense, and what is the game?

### Pull-quote (with the echo)
I build the thing, then find out where it breaks.
(Lifted from paragraph 1, as a magazine pull-quote would be.)

### Paragraph 5
From January to March 2026, for a third-year project, a teammate and I built a reaction timer in a clear case. It runs you through ten trials on a small LCD and sends the times to a web dashboard. Since February I've been on an internship working on controlling a drone with EEG, with an OpenBCI Cyton board streaming into a Python pipeline. I also build for the web, mostly in Next.js and TypeScript.
- TODO: "ten trials" is read off the photo (LCD shows "Trial 2 of 10"); confirm it is always ten. Name a web build here if you want one named (ZeroRisk / Emergency Dashboard still have placeholder write-ups, so they are not named).

### Photos 2 and 3: reaction timer and EEG headset (side by side), labels
- Reaction timer: 16×2 character LCD; Wiring in a clear case
- EEG headset: OpenBCI Cyton board; 3D-printed frame. TODO: did you print the frame yourself?

### Paragraph 6
Away from the bench I cook, play pick-up basketball, make playlists and watch horror films. I also have a dog, Luca.

## Contact

Shown on /home#contact. Page: `site/components/sections/Contact.tsx`.

- The email, set large: bhavithparna6@gmail.com (click copies it; it reads "copied" for a moment)
- Links: GitHub ↗ · LinkedIn ↗ · CV (the CV link appears by itself once `site/public/bhavith-parna-cv.pdf` exists)
- Colophon:
  - Cover photograph by Ivan Levy on Unsplash.
  - Set in Playfair Display, Newsreader and Martian Mono.
  - © 2026 Bhavith Parna, Hyderabad.
  - Back to the room
