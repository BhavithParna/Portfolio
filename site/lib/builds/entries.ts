/* The /builds timeline. Source: the owner's CV (BhavithParnaCV_updated.pdf, read 2026-12-29).
   Newest first by start date. Do not add facts or numbers the CV does not contain. */
import type { Scene } from "./ascii";
import { scene as capnography } from "./scenes/capnography";
import { scene as bciDrone } from "./scenes/bci-drone";
import { scene as visualBci } from "./scenes/visual-bci";
import { scene as teer } from "./scenes/teer";
import { scene as safesight } from "./scenes/safesight";
import { scene as reactionTimer } from "./scenes/reaction-timer";
import { scene as rehab } from "./scenes/rehab";
import { scene as helmet } from "./scenes/helmet";
import { scene as hydro } from "./scenes/hydro";

export type BuildEntry = {
  /** Anchor id; matches lib/projects.ts where the same project exists. */
  slug: string;
  title: string;
  dates: string;
  context: string;
  points: string[];
  /** First and last month as YYYYMM, only where the CV gives months. Used to find projects that ran at the same time. */
  months?: [number, number];
  scene: Scene;
};

/** The other builds that were running during this one (by the CV's months). */
export function concurrent(b: BuildEntry): BuildEntry[] {
  if (!b.months) return [];
  const [a0, a1] = b.months;
  return builds.filter((o) => o !== b && o.months && o.months[0] <= a1 && o.months[1] >= a0);
}

export const builds: BuildEntry[] = [
  {
    slug: "intraoperative-capnography",
    title: "Intraoperative Capnography Monitoring",
    dates: "Sep 2026 – Present",
    context: "Major project",
    points: [
      "Developing an AI model, in a team of three, to interpret CO2 and airway-pressure waveforms recorded during surgery.",
      "Designed the breath-level input and self-supervised encoder in PyTorch, using the open VitalDB dataset.",
    ],
    months: [202609, 202612],
    scene: capnography,
  },
  {
    slug: "bci-drone-controller",
    title: "Non-Invasive BCI Drone Controller",
    dates: "Aug – Nov 2026",
    context: "Internship, Applix",
    points: [
      "Worked on a real-time brain-computer interface to pilot a drone from EEG, using OpenBCI Cyton and Lab Streaming Layer.",
      "Architected a scalable Python machine-learning pipeline to classify mVEP responses to PsychoPy stimuli.",
    ],
    months: [202608, 202611],
    scene: bciDrone,
  },
  {
    slug: "applied-signal-processing-bci",
    title: "Applied Signal Processing for Visual BCI",
    dates: "Aug – Nov 2026",
    context: "Internship, Applix",
    points: [
      "Elicited, captured and processed steady-state (SSVEP) and motion-onset (mVEP) visual evoked potentials with custom PsychoPy pipelines.",
    ],
    months: [202608, 202611],
    scene: visualBci,
  },
  {
    slug: "iith-teer-device",
    title: "TEER Validation & Clinical Data-Capture App",
    dates: "Summer 2026",
    context: "Internship, IIT Hyderabad",
    points: [
      "Validated the measurement chain of an experimental Trans-Epithelial Electrical Resistance setup through precision-resistor calibration and frequency sweeps on saline phantoms.",
      "Developed a secure clinical data-capture app for the NIMS Emergency Department to digitize patient case sheets and track offloading timers.",
      "Continuing research with the supervising professor.",
    ],
    scene: teer,
  },
  {
    slug: "safesight",
    title: "SafeSight AI Safety Platform & Company Website",
    dates: "Feb – Apr 2026",
    context: "Internship, Applix",
    points: [
      "Co-developed SafeSight, an AI safety platform for factories: the core computer-vision pipelines and the live monitoring that detects hazards and alerts operators.",
      "Led the build of the company website, applix.ai, with Next.js, React and Three.js.",
    ],
    months: [202602, 202604],
    scene: safesight,
  },
  {
    slug: "visual-reaction-timer",
    title: "Visual Reaction Timer",
    dates: "Jan – Mar 2026",
    context: "Third year project",
    points: [
      "Led a team of two to build a portable IoT device that tests, tracks and analyses visual reaction times.",
      "Engineered the whole system: the custom hardware triggers and a web dashboard for real-time tracking.",
    ],
    months: [202601, 202603],
    scene: reactionTimer,
  },
  {
    slug: "gamified-rehab-cerebral-palsy",
    title: "Gamified Rehab Device for Cerebral Palsy",
    dates: "Jan 2026",
    context: "Anveshana competition",
    points: [
      "Led a team of four to develop a wearable rehabilitation tool that turns physical therapy into a game.",
      "Worked closely with a doctor to engineer it to the clinical needs of their patients.",
      "Received an Appreciation Award.",
    ],
    months: [202601, 202601],
    scene: rehab,
  },
  {
    slug: "smart-helmet",
    title: "Smart Helmet System",
    dates: "2025",
    context: "Minor project",
    points: [
      "Engineered a helmet with a sensor network (GPS, accelerometers, alcohol detection) for real-time monitoring.",
      "Built automated crash detection that sends API-driven emergency alerts, with a web dashboard for live sensor data.",
    ],
    scene: helmet,
  },
  {
    slug: "hydro-plantation-geotagging",
    title: "Geotagging of Plantations in a Hydro Project Catchment",
    dates: "Dec 2023",
    context: "Smart India Hackathon, finalist",
    points: [
      "Engineered a suspended, mobile IoT unit to geotag and monitor plantations in hydro project catchment areas.",
      "Ran image recognition on a Raspberry Pi and cameras, using colour variation to track plant growth.",
      "Added automated monitoring that raises real-time alerts on illegal activity or environmental change.",
    ],
    months: [202312, 202312],
    scene: hydro,
  },
];
