export type Project = {
  slug: string;
  title: string;
  context: string;
  dates: string;
  summary: string;
  bullets: string[];
  tags: string[];
  category: string[];
  featured: boolean;
  award?: string;
  classified?: boolean;
  /** Slug of the project this one is a companion volume to. Companions share
   *  their parent's number and binding, and sit beside it on the shelf. */
  companionOf?: string;
  /** The /builds entry. Everything here is plain fact; anything unknown is left out and
   *  named in `todo` so the owner can fill it in. Never invent numbers. */
  log?: BuildLog;
};

export type BuildLog = {
  /** Sort key, newest first: year + month/12 (month unknown: 0). Not shown. */
  sort: number;
  /** What it is, in a sentence or two. */
  what: string;
  /** What I built myself (first person, like the rest of the site). */
  built?: string;
  /** The hardest part, in your words. */
  hardest?: string;
  /** One real number. */
  number?: { value: string; label: string };
  photos?: { src: string; w: number; h: number; alt: string }[];
  /** Facts the owner still needs to supply. Not rendered. */
  todo: string[];
};

export const projects: Project[] = [
  {
    slug: "bci-drone-controller",
    title: "Non-Invasive BCI Drone Controller",
    context: "Internship",
    dates: "Feb 2026 – Present",
    summary:
      "An advanced Brain-Computer Interface project bridging neurological signals and physical hardware control — building a real-time system to pilot a drone using EEG data.",
    bullets: [
      "Real-time BCI drone control via EEG using OpenBCI Cyton board and Lab Streaming Layer (LSL)",
      "Architected a scalable Python-based ML pipeline to process mVEP stimuli evoked by PsychoPy, classifying high-fidelity brainwaves",
    ],
    tags: ["Python", "OpenBCI", "LSL", "PsychoPy", "EEG", "Machine Learning"],
    category: ["Neurotech / BCI", "Internship"],
    featured: true,
    log: {
      sort: 2026.17,
      what: "An internship project: controlling a drone from EEG in real time.",
      built:
        "The path from headset to drone. An OpenBCI Cyton board reads the signal and streams it over Lab Streaming Layer. PsychoPy presents the mVEP stimuli, and a Python machine-learning pipeline classifies the responses.",
      photos: [
        {
          src: "/images/about/bci-headset.webp",
          w: 675,
          h: 1200,
          alt: "A 3D-printed EEG headset frame with an OpenBCI board wired to it",
        },
      ],
      todo: [
        "hardest part, in your words",
        "one number (classes, accuracy, latency, subjects, or flight tests)",
        "has the drone flown on EEG yet",
        "your own role versus the lab's",
      ],
    },
  },
  {
    slug: "gamified-rehab-cerebral-palsy",
    title: "Gamified Rehab Device for Cerebral Palsy",
    context: "Anveshana Competition",
    dates: "Jan 2026",
    summary:
      "A wearable rehabilitation tool that gamifies physical therapy for individuals with Cerebral Palsy. Built with direct clinical input from a practising doctor.",
    bullets: [
      "Led a team of four through design and development",
      "Custom-engineered to meet specific clinical needs of the doctor's patients",
      "Successfully gamified physical therapy — making it highly engaging for CP patients",
      "Received an Appreciation Award for the project's impact",
    ],
    tags: ["Wearables", "Biomedical", "Hardware", "Gamification", "Rehabilitation"],
    category: ["Biomedical", "Competition"],
    featured: true,
    award: "Appreciation Award — Anveshana Competition",
    log: {
      sort: 2026.08,
      what: "A wearable that turns physical therapy for children with cerebral palsy into a game, built for the Anveshana competition with a practising doctor.",
      built:
        "I led a team of four through design and development, shaped around the needs of the doctor's patients. The project received an Appreciation Award.",
      number: { value: "4", label: "people on the team" },
      todo: [
        "hardest part",
        "which sensors and which exercise",
        "any result from a patient or the doctor",
        "photos (none exist yet)",
      ],
    },
  },
  {
    slug: "iith-teer-device",
    title: "TEER Measurement Device",
    context: "IITH Internship",
    dates: "2025",
    summary:
      "A benchtop instrument built during a research internship at IIT Hyderabad to measure Trans-Epithelial Electrical Resistance (TEER) — quantifying the barrier integrity of cell-culture monolayers for in-vitro tissue models.",
    bullets: [
      "Research internship at the Indian Institute of Technology, Hyderabad (IITH)",
      "Measures Trans-Epithelial Electrical Resistance to assess cell-monolayer barrier integrity",
      "Custom low-noise analog front-end and electrode interface for impedance measurement",
    ],
    tags: ["Biomedical", "Instrumentation", "Impedance", "Electronics", "Cell Culture"],
    category: ["Biomedical", "Internship"],
    featured: true,
    log: {
      sort: 2025.5,
      what: "A benchtop instrument for measuring trans-epithelial electrical resistance (TEER), which shows how intact a layer of cultured cells is. Built during a research internship at IIT Hyderabad.",
      built: "The analog front end and the electrode interface that measure impedance.",
      todo: [
        "hardest part",
        "one number (noise floor, range, or accuracy against a reference resistor)",
        "photos (none exist yet)",
        "exact internship dates",
      ],
    },
  },
  {
    slug: "teerbench",
    title: "TeerBench",
    context: "Companion Software",
    dates: "2026 – Present",
    summary:
      "The software half of the TEER instrument — a desktop GUI that turns the benchtop device into something you can actually drive, with live impedance readout and session logging.",
    bullets: [
      "Desktop GUI for the TEER measurement device — no more driving the instrument from a terminal",
      "Live impedance readout with real-time plotting across a measurement session",
      "Session logging and export for downstream analysis of barrier-integrity data",
    ],
    tags: ["GUI", "Desktop App", "Instrumentation", "Data Logging", "TEER"],
    category: ["Biomedical", "Software"],
    featured: false,
    companionOf: "iith-teer-device",
    log: {
      sort: 2026.02,
      what: "The software for the TEER instrument: a desktop app that drives the device, so it no longer has to be run from a terminal.",
      built: "Live impedance readout with real-time plotting, plus session logging and export for later analysis.",
      todo: [
        "hardest part",
        "one number (update rate, or measurements per session)",
        "a screenshot",
        "stack and export format",
      ],
    },
  },
  {
    slug: "smart-helmet",
    title: "Smart Helmet System",
    context: "Minor Project",
    dates: "2025",
    summary:
      "A smart helmet equipped with a comprehensive sensor network for real-time safety monitoring and automated crash detection.",
    bullets: [
      "Hardware integration: GPS, accelerometers, alcohol detection sensors",
      "Automated crash detection protocol with API-driven emergency alerts",
      "Custom web dashboard for live sensor data visualization",
    ],
    tags: ["IoT", "Arduino", "GPS", "API", "Web Dashboard", "Embedded Systems"],
    category: ["IoT & Embedded"],
    featured: true,
    log: {
      sort: 2025.4,
      what: "A minor project: a helmet that detects a crash and the presence of alcohol, and sends an alert.",
      built:
        "The sensor build and the software around it. GPS, an accelerometer and an alcohol sensor feed crash detection, which triggers an emergency alert through an API, and a web dashboard shows the live readings.",
      number: { value: "3", label: "sensors: GPS, accelerometer, alcohol" },
      photos: [
        {
          src: "/images/about/smart-helmet.webp",
          w: 1200,
          h: 900,
          alt: "Bhavith wearing a helmet with sensor boards and wiring mounted on the side",
        },
      ],
      todo: ["hardest part", "the crash threshold and how it was tested", "who receives the alert"],
    },
  },
  {
    slug: "visual-reaction-timer",
    title: "Visual Reaction Timer",
    context: "Third Year Project",
    dates: "Jan – Mar 2026",
    summary:
      "A portable IoT device engineered to test, track, and analyze visual reaction times with high precision. Includes a real-time web dashboard for cognitive performance tracking.",
    bullets: [
      "Led a team of two through the full build",
      "Engineered complete system architecture: custom hardware triggers + web-based frontend dashboard",
      "Real-time cognitive performance tracking and data visualization",
    ],
    tags: ["IoT", "Hardware", "Python", "Web Dashboard", "Embedded Systems"],
    category: ["IoT & Embedded", "Academic"],
    featured: false,
    log: {
      sort: 2026.1,
      what: "A portable device that measures visual reaction time, with a web dashboard that tracks results over time. A third-year project, January to March 2026.",
      built: "I led a team of two through the whole build: the hardware triggers and the web dashboard.",
      number: { value: "2", label: "people on the team" },
      photos: [
        {
          src: "/images/about/reaction-timer.webp",
          w: 675,
          h: 1200,
          alt: "Hands holding a clear box with a lit LCD reading Trial 2 of 10",
        },
      ],
      todo: ["hardest part", "timing resolution in milliseconds", "how many trials per session (the photo shows 10)"],
    },
  },
  {
    slug: "applied-signal-processing-bci",
    title: "Applied Signal Processing for Visual BCI",
    context: "Research",
    dates: "Feb 2026 – Present",
    summary:
      "Deep-dive research into neurological signal processing — capturing and interpreting brain responses to visual stimuli using custom PsychoPy pipelines.",
    bullets: [
      "Advanced Visual Neuroinformatics research",
      "Eliciting, capturing, and processing SSVEP and mVEP visual evoked potentials",
      "Custom PsychoPy experimental pipelines",
    ],
    tags: ["Python", "PsychoPy", "SSVEP", "mVEP", "Signal Processing", "EEG"],
    category: ["Neurotech / BCI", "Research"],
    featured: false,
    log: {
      sort: 2026.17,
      what: "Research into how the brain responds to visual stimuli: eliciting, recording and processing SSVEP and mVEP evoked potentials.",
      built: "The PsychoPy experiments that present the stimuli, and the processing of the recordings.",
      number: { value: "2", label: "evoked responses studied: SSVEP and mVEP" },
      todo: ["the research question", "hardest part", "a result or a plot", "supervisor or lab, if you want it named"],
    },
  },
  {
    slug: "hydro-plantation-geotagging",
    title: "Geotagging of Plantation in Hydro Project Catchment",
    context: "Smart India Hackathon (SIH) 2023",
    dates: "Dec 2023",
    summary:
      "A suspended mobile IoT unit for geotagging and monitoring plantations within hydro project catchment areas. SIH 2023 Finalist.",
    bullets: [
      "SIH 2023 Finalist — engineered a suspended mobile IoT unit",
      "Raspberry Pi + camera systems with image recognition algorithms",
      "Colour variation analysis for tracking plant growth rates",
      "Automated surveillance with anomaly detection and real-time alerts",
    ],
    tags: ["Raspberry Pi", "Computer Vision", "IoT", "Image Recognition", "Python"],
    category: ["IoT & Embedded", "Hackathon"],
    featured: false,
    award: "SIH 2023 Finalist",
    log: {
      sort: 2023.92,
      what: "A suspended mobile unit that geotags and monitors plantations in the catchment of a hydro project. A Smart India Hackathon 2023 finalist.",
      built:
        "The unit itself: a Raspberry Pi with a camera, image recognition, colour analysis to follow plant growth, and automatic alerts when something looks wrong.",
      todo: [
        "hardest part",
        "one number (team size, teams in the round, or plants tracked)",
        "how far the prototype got",
        "photos",
      ],
    },
  },
  {
    slug: "zerorisk",
    title: "ZeroRisk",
    context: "Web Build",
    dates: "2026",
    summary:
      "A web platform built end-to-end — from the interface down to the data layer — around risk assessment and keeping the people using it one step ahead of trouble.",
    bullets: [
      "Designed and built the full front-end and deployment pipeline",
      "Responsive, accessible interface with a clean component system",
    ],
    tags: ["Next.js", "React", "TypeScript", "Web"],
    category: ["Software", "Web"],
    featured: false,
    log: {
      sort: 2026.0,
      what: "A web platform for risk assessment, built end to end.",
      built: "The whole front end and the deployment pipeline, in Next.js, React and TypeScript.",
      todo: ["what it actually assesses and for whom", "hardest part", "one number", "a link or screenshots"],
    },
  },
  {
    slug: "emergency-dashboard",
    title: "Emergency Dashboard",
    context: "Web Build",
    dates: "2026",
    summary:
      "A live operations dashboard for emergency response — status at a glance, the right numbers big, nothing in the way when seconds matter.",
    bullets: [
      "Real-time data views with clear visual hierarchy for high-stress use",
      "Built as a responsive web app, usable from a wall screen down to a phone",
    ],
    tags: ["React", "Dashboards", "Data Viz", "Web"],
    category: ["Software", "Web"],
    featured: false,
    log: {
      sort: 2026.0,
      what: "A live dashboard for emergency response, usable from a wall screen down to a phone.",
      built: "The real-time views and their layout, built in React.",
      todo: ["what data it shows and where it comes from", "hardest part", "one number", "a link or screenshots"],
    },
  },
  {
    slug: "brainengine",
    title: "BrainEngine",
    context: "Classified",
    dates: "Pending",
    summary: "Redacted until further notice.",
    bullets: [],
    tags: [],
    category: ["Neurotech / BCI"],
    featured: false,
    classified: true,
    log: {
      sort: 2027.0,
      what: "Redacted until further notice.",
      todo: ["nothing to add until you decide what can be shown"],
    },
  },
];

export const featuredProjects = projects.filter((p) => p.featured);
export const allCategories = ["All", "Neurotech / BCI", "IoT & Embedded", "Biomedical", "Hackathon", "Research"];

export type Shelved = {
  project: Project;
  /** Catalogue number. A companion shares its parent's number. */
  number: string;
  /** "I" / "II" — only set on the two halves of a companion pair. */
  volume?: string;
  /** Which binding (spine colour / poster ink) to use. Companions share their parent's. */
  binding: number;
  /** The project this one is bound with, if any. */
  companion?: Project;
};

/**
 * Assigns catalogue numbers and bindings. Companion volumes don't take a
 * number of their own — they share their parent's and are marked Vol. II,
 * so the pair reads as two volumes of one work.
 */
export function shelveProjects(list: Project[] = projects): Shelved[] {
  const bySlug = new Map(list.map((p) => [p.slug, p]));
  const primary = new Map<string, { number: string; binding: number }>();

  let n = 0;
  for (const p of list) {
    if (p.companionOf && bySlug.has(p.companionOf)) continue;
    primary.set(p.slug, { number: String(++n).padStart(2, "0"), binding: n - 1 });
  }

  const hasCompanion = new Set(
    list.filter((p) => p.companionOf && bySlug.has(p.companionOf)).map((p) => p.companionOf!),
  );

  return list.map((p) => {
    const parentSlug = p.companionOf && bySlug.has(p.companionOf) ? p.companionOf : null;
    const base = primary.get(parentSlug ?? p.slug)!;
    return {
      project: p,
      number: base.number,
      binding: base.binding,
      volume: parentSlug ? "II" : hasCompanion.has(p.slug) ? "I" : undefined,
      companion: parentSlug ? bySlug.get(parentSlug) : list.find((c) => c.companionOf === p.slug),
    };
  });
}

export const primaryCount = shelveProjects().filter((s) => !s.project.companionOf).length;
