# Test metadata

Top-level properties of an agentest.

```yaml
id: new-test
title: New test
description: This is a new test description.
```

## Target

target is required. Exactly one value per test.
Determines what kind of source the test evaluates.
All selectors and assertions operate on that kind of source.

### Available targets follow simpfs

- file: any file, regardless of type
- dir: a directory and its contents
- text: text files only
- image: images only
- binary: other binary files

Future targets: pdf, audio, video.

```yaml
target: text
```

## Chunk

Optional. Requires target: text.
Applies only to model assertions.
Omit to evaluate the entire file together.
line: evaluate each nonblank line independently.
Preserve original line numbers, offsets and quotes.
Batch all model assertions into one request per chunk.

```yaml
chunk: line
```

## Assumes

Optional condition that must remain true for this test to stay relevant.

```yaml
assumes: The company publishes customer-facing content.
```

## Thresholds

Optional model thresholds, shared across asserts.
Defaults shown below. Assert-level thresholds take precedence.
Requires `0 <= clear < flag <= 1`.

```yaml
thresholds:
  clear: 0.3 # at or below this score
  flag: 0.7 # at or above this score
```

## Model

Optional model configuration.
Overrides the model defined in the config file.
Built-in providers supply their own endpoint.
Agentests supplies default model names and environment variables.
Both can be overridden.

### Built-in providers

```text
jev:    jev-latest        TYPESAFE_AI_API_KEY
luna:   gpt-6-luna        OPENAI_API_KEY
google: gemini-decision-1 GEMINI_API_KEY
clef:   clef              CLOUDFLARE_AUTH_TOKEN
```

### Custom providers

- customSystemOne
- customLuna

### Model examples

Reference only. Mutually exclusive alternatives are shown together.

```yaml
model:
  provider: luna
```

```yaml
model:
  provider: luna
  name: gpt-6-luna
  apiKeyEnv: OPENAI_API_KEY
```

```yaml
model:
  provider: clef
  accountIdEnv: CLOUDFLARE_ACCOUNT_ID
```

```yaml
model:
  provider: customSystemOne
  url: https://example.com/v1/systemone
  name: custom-model
  apiKeyEnv: CUSTOM_API_KEY
  headers: {} # optional
```
