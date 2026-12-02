# engines agent guide

Engines follow the no-validation rule in `src/AGENTS.md`.

Every engine is an `AgentTestEngine` from the folder's own `types.ts`, built by a factory: `createGlobEngine` in `glob.ts` gets a path and returns 1 or 0, `createGrepEngine` in `grep.ts` gets text and returns an occurrence count, `createCountEngine` in `count.ts` gets text and a unit, `lines`, `words`, or `chars`, and returns how many of it the text holds, `createWordEngine` in `word.ts` gets text and a word or phrase and returns how many times it appears whole, in any case, and `createDecideEngine` in `decide.ts` gets text and returns a score from 0 to 1.
The count and word engines follow the counting rules in `core/AGENTS.md` (the `src/count/` entry) by one pass over the code points of the text, classifying each code point on its own with a test of that one code point (`isWordCharacter`, in `count.ts`, is what both call a word character) and folding case with `fold` in `word.ts`: no regular expression there looks behind or ahead, uses a backreference, or carries the `i` flag, no match is collected, and nothing reads the locale, so they take linear time and give the same counts on Node and Bun.
A list of criteria is an OR: return the best result among the alternatives (any glob matching, the highest grep count, the highest count among units or words, the highest model score).
Engines score what they are given. Engine order, early stopping, thresholds, and how many model calls to spend belong to the caller (the orchestrators).
Return a bare number; richer metadata comes later, so do not add it yet.
`utils.ts` holds the model engine's helpers: `RUN_SYSTEM_PROMPT` and `providerSettings`, which reads the API key from the `AgentTestEnv` map passed to `createEngines` when an engine is created, and throws when it is missing or blank; the model is still created on first use. `index.ts` only composes `createEngines` and is the single import for the folder; no file here imports from it.
