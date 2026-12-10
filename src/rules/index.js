// Dot owns this file and everything else in src/rules/ except contract.js.
// The engine imports the rules object from here and nowhere else.
import { assertRules } from './contract.js';
import baseline from './baseline.js';

export default assertRules(baseline);
