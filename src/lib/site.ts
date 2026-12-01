/** Site-wide facts shared by the Pages view and room panels. Mirrors the Portfolio's Contact section. */

export const OWNER = 'Bhavith Parna';

export const CONTACT = [
  { label: 'Email', value: 'bhavithparna6@gmail.com', href: 'mailto:bhavithparna6@gmail.com' },
  { label: 'GitHub', value: '@BhavithParna', href: 'https://github.com/BhavithParna' },
  { label: 'LinkedIn', value: 'in/bhavith-parna', href: 'https://www.linkedin.com/in/bhavith-parna-2920b0178/' },
] as const;

export const SKY_CREDIT = { author: 'Ivan Levy', href: 'https://unsplash.com/@ilevyv', source: 'Unsplash' } as const;

/**
 * The owner's portfolio: where the room's window leads (room/ui/outside.ts), and the base of every
 * link out of the room. ONE constant. The Vite env var VITE_PORTFOLIO_URL overrides it: the
 * combined build sets `/home` (same origin), local dev may set `http://localhost:3124/home`.
 */
const DEFAULT_PORTFOLIO_URL = 'https://bhavithparna.netlify.app/';
export const PORTFOLIO_URL: string = import.meta.env?.VITE_PORTFOLIO_URL || DEFAULT_PORTFOLIO_URL;

/** The portfolio's origin: PORTFOLIO_URL may be a same-origin path, so it is resolved against this page. */
function portfolioOrigin(): string {
  try {
    const here = typeof location === 'undefined' ? DEFAULT_PORTFOLIO_URL : location.href;
    return new URL(PORTFOLIO_URL, here).origin;
  } catch {
    return new URL(DEFAULT_PORTFOLIO_URL).origin;
  }
}

/** The portfolio's origin without a trailing slash (`https://bhavithparna.netlify.app`, or this page's own). */
export const LIVE_SITE = portfolioOrigin();

/** A page of the portfolio by its path from the origin (`/luca`). */
export function portfolioPage(path: string): string {
  return `${LIVE_SITE}/${path.replace(/^\/+/, '')}`;
}

/** A project's full page: `<portfolio origin>/projects/<slug>`. The one place that route is spelled. */
export function projectUrl(slug: string): string {
  return portfolioPage(`projects/${encodeURIComponent(slug)}`);
}

/** About copy, taken verbatim from the Portfolio's About section. */
export const ABOUT = {
  lead:
    'I’m Bhavith, a fourth-year biomedical engineering student in Hyderabad. I build things that sit between people and machines: a drone you steer with brain signals, a rehab game for kids with cerebral palsy. It started with Lego. It never really stopped.',
  definition:
    'Bhavith (noun): a state of restless building, characterized by an inability to leave a working thing alone. Triggered by brain signals, loose wires and unsolved problems. Usually found between a breadboard and a deadline, reading EEG at an hour that should not exist. The condition is incredibly persistent and can only be managed with coffee.',
  facts: [
    ['Studies', 'B.Tech, Biomedical Engineering, B.V. Raju Institute of Technology'],
    ['Class of', '2027'],
    ['Based', 'Hyderabad, Telangana'],
    ['Status', 'Open to opportunities'],
  ],
} as const;
