# Agentests Constitution.

## Why agentests

- help people be more agentic outside of coding
- help people own their intelligent rules
- help people build intelligent processes that are deterministic
- compliance and alignment by agents

## Articles

- Tests are for every knowledge worker out there, i.e. :
    - tests are for the rest of us, who need to support and rigor around their work, that devs already have
    - it's not just for coders, who already have linters and CI, that said, some usecase might benefit devs.

- Tests are human readable and correctable (narrow simple interface), i.e.:
  - extremely minimal language
  - extremely concise
  - no double meaning words, no obfuscation
  - it should read as a sentence "assert that this that"

- Tests are powerful, extremely deep powerful (check the posix quote beneath)

> Interfaces should be narrow but deep:
> It's a software design principle associated with John Ousterhout's _A Philosophy of Software Design_:
> "The best modules are deep: they have a lot of functionality hidden behind a simple interface."
> Unix/POSIX file I/O is a classic example: `open()`, `read()`, `write()`, `lseek()`, and `close()` expose enormous functionality through a remarkably small interface.

- Tests are multi-purpose not single purpose, i.e.:
  - the definition of flagging should be neither about passing or failing, it's up to the user
  - the usecase is not only CI, not only linting, not only agentic plugin or definition of done (goal) feature... it's so much more and ever evolving.
  - we are open to future evolution of the usecase, and we design with that in mind
