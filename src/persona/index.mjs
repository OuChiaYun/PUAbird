// The full instructions sent with every model call: character first, then every situation,
// then the sparring and output rules. The order matches the original single prompt.
import { humor, identity, output, sparring, wording } from './character.mjs';
import { material, tasks } from './tasks.mjs';

export const instructions = [
  identity, wording, humor, material,
  ...Object.values(tasks),
  sparring, output,
].join('\n');
