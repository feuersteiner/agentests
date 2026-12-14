# agentests init

Set up Agentests in the current directory.

```sh
agentests init
```

The command creates `agentests.config.yaml` and the `.agents/tests/` directory.
It preserves existing files.

## Choose a default model

```sh
agentests init --provider luna
```

This writes the [model definition](../AGENTS.md#configuration) to a new configuration file.
Setup makes no model calls and requires no credentials.
