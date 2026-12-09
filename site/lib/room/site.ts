/** Site-wide facts shared by the room's sheets. Mirrors the portfolio's Contact section. */

export const OWNER = 'Bhavith Parna';

export const CONTACT = [
  { label: 'Email', value: 'bhavithparna6@gmail.com', href: 'mailto:bhavithparna6@gmail.com' },
  { label: 'GitHub', value: '@BhavithParna', href: 'https://github.com/BhavithParna' },
  { label: 'LinkedIn', value: 'in/bhavith-parna', href: 'https://www.linkedin.com/in/bhavith-parna-2920b0178/' },
] as const;

/** The night sky's clouds outside the window (and in the portfolio's hero): a CC0 photo; the city is our own render. */
export const SKY_CREDIT = { author: 'Greg Zaal', href: 'https://polyhaven.com/a/kloppenheim_07_puresky', source: 'Poly Haven' } as const;
/** CC BY 4.0: the sleeping dog scan ("Rocco Sleeping" by jtressle) must be credited wherever the room is shown. */
export const DOG_CREDIT = { author: 'jtressle', href: 'https://sketchfab.com/3d-models/rocco-sleeping-aa1b62997735447099132d491ea90aeb', licence: 'CC BY 4.0' } as const;

/**
 * The portfolio's home page. The room and the portfolio are one Next app now, so every link out of
 * the room is a same-origin path and the window hands over with a client-side navigation
 * (components/room/RoomApp.tsx), not a page load.
 */
export const PORTFOLIO_URL = '/home';

/** A page of the portfolio by its path from the origin (`/luca`). */
export function portfolioPage(path: string): string {
  return `/${path.replace(/^\/+/, '')}`;
}

/** A project's full page. The one place that route is spelled. */
export function projectUrl(slug: string): string {
  return portfolioPage(`projects/${encodeURIComponent(slug)}`);
}

/** About copy, taken verbatim from the portfolio's About section. */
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
