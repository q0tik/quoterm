// The office's extensions, in the order they apply (lib/scene/layers.js says
// what one is). Decor and themes restyle the building first; life moves the
// free people next; night and animals draw over it. Each lives in its own file
// here; add one import and one entry.
import { life } from "./life.js";
import { zoo } from "./animals.js";

export const EXTENSIONS = [life, zoo];
