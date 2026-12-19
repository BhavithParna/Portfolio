import basketball from './basketball';
import clock from './clock';
import drawer from './drawer';
import lamp from './lamp';
import laptop from './laptop';
import leds from './leds';
import monitor from './monitor';
import mug from './mug';
import phone from './phone';
import reactionTimer from './reaction-timer';
import tapeDeck from './tape-deck';
import tv from './tv';
import wallScreen from './wall-screen';
import { registerProp, type PropDefinition } from './types';

/** Every prop module in the room. Add new modules here. */
export const propDefinitions: readonly PropDefinition[] = [
  reactionTimer,
  monitor,
  laptop,
  wallScreen,
  phone,
  tv,
  clock,
  lamp,
  basketball,
  drawer,
  mug,
  leds,
  tapeDeck,
];

let registered = false;

export function registerAllProps(): void {
  if (registered) return;
  registered = true;
  for (const def of propDefinitions) registerProp(def);
}
