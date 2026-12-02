# engines agent guide

Engines follow the no-validation rule in `src/AGENTS.md`.

Every engine is an `AgentTestEngine` from the folder's own `types.ts`, built by a factory: `createGlobEngine` in `glob.ts` gets a path and returns 1 or 0, `createGrepEngine` in `grep.ts` gets text and returns an occurrence count, `createCountEngine` in `count.ts` gets text and a unit, `lines`, `words`, or `chars`, and returns how many of it the text holds by the package's own rules, never `Intl.Segmenter` or the locale, `createWordEngine` in `word.ts` gets text and a word or phrase and returns how many times it appears whole, in any case (`WORD_CHARACTER`, in `count.ts`, is what both call a word character), and `createDecideEngine` in `decide.ts` gets text and returns a score from 0 to 1.
A list of criteria is an OR: return the best result among the alternatives (any glob matching, the highest grep count, the highest count among units or words, the highest model score).
Engines score what they are given. Engine order, early stopping, thresholds, and how many model calls to spend belong to the caller (the orchestrators).
Return a bare number; richer metadata comes later, so do not add it yet.
`utils.ts` holds the model engine's helpers: `RUN_SYSTEM_PROMPT` and `providerSettings`, which reads the API key from the `AgentTestEnv` map passed to `createEngines` when an engine is created, and throws when it is missing or blank; the model is still created on first use. `index.ts` only composes `createEngines` and is the single import for the folder; no file here imports from it.
