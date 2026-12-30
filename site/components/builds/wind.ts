/* The wind that carries the type from one shape to the next. No two are alike:
   each has its own way, strength and turn, and rides on eddies that go on
   changing as it blows. The eddies are the curl of a few slow waves, so they
   carry things round one another and never heap them up. Cells and seconds. */

const EDDIES = 6;
const GUST = 30; // cells a second at full strength
const STIR = 13; // how strong the eddies are, likewise

const random = (a: number, b: number) => a + Math.random() * (b - a);

export class Wind {
  /** which way it sets out */
  east = 0;
  south = -1;
  /** after at(): how fast the air moves there */
  vx = 0;
  vy = 0;
  private heading = 0;
  private veer = 0;
  private gust = 0;
  private stir = 0;
  private readonly kx = new Float32Array(EDDIES);
  private readonly ky = new Float32Array(EDDIES);
  private readonly pace = new Float32Array(EDDIES);
  private readonly start = new Float32Array(EDDIES);
  private readonly phase = new Float32Array(EDDIES);

  /** A new one, setting out more or less towards `bearing` (radians, a quarter turn being down); `speed` 0 to 1. */
  rise(bearing: number, speed: number, swing: number): void {
    this.heading = bearing + random(-0.95, 0.95);
    this.east = Math.cos(this.heading);
    this.south = Math.sin(this.heading);
    this.veer = random(1.4, 4.4) * (Math.random() < 0.5 ? -1 : 1);
    this.gust = GUST * swing * (0.75 + 0.6 * speed) * random(0.85, 1.15);
    this.stir = STIR * swing * (0.8 + 0.4 * speed);
    for (let n = 0; n < EDDIES; n++) {
      const turn = random(0, 2 * Math.PI),
        k = (2 * Math.PI) / ((18 + 11 * n) * random(0.8, 1.2));
      this.kx[n] = Math.cos(turn) * k;
      this.ky[n] = Math.sin(turn) * k;
      this.pace[n] = random(0.8, 2.2) * (Math.random() < 0.5 ? -1 : 1);
      this.start[n] = random(0, 2 * Math.PI);
    }
    this.blow(0);
  }

  blow(now: number): void {
    for (let n = 0; n < EDDIES; n++) this.phase[n] = this.start[n] + ((this.pace[n] * now) % (2 * Math.PI));
  }

  /** The air at a place, for something `p` of its way along. */
  at(x: number, y: number, p: number): void {
    const way = this.heading + this.veer * p;
    let vx = 0,
      vy = 0;
    for (let n = 0; n < EDDIES; n++) {
      const kx = this.kx[n],
        ky = this.ky[n],
        c = Math.cos(kx * x + ky * y + this.phase[n]) / Math.sqrt(kx * kx + ky * ky);
      vx += ky * c;
      vy -= kx * c;
    }
    this.vx = Math.cos(way) * this.gust + vx * this.stir;
    this.vy = Math.sin(way) * this.gust + vy * this.stir;
  }

  /** 0 to 1, slowly varying over the page: an uneven edge for the wind to get under. */
  ragged(x: number, y: number): number {
    return (
      0.5 +
      0.25 *
        (Math.sin(this.kx[1] * x + this.ky[1] * y + this.start[1]) +
          Math.sin(this.kx[2] * x + this.ky[2] * y + this.start[2]))
    );
  }
}
