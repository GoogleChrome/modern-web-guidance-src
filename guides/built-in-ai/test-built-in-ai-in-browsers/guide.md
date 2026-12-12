---
name: test-built-in-ai-in-browsers
description: Set up a browser for automated or manual testing of pages that use the built-in AI APIs (Prompt, Summarizer, Translator, Language Detector), so availability(), download states, and model sessions behave as they would for real users.
web-feature-ids:
  - languagemodel
  - summarizer
  - translator
  - languagedetector
---

# Testing Built-in AI in a Browser

Default browser automation setups often block on-device AI. `availability()` can then report `unavailable`, or never settle, no matter what the page code does. Set up the test browser as described below before you check a page that uses `LanguageModel`, `Summarizer`, `Translator`, or `LanguageDetector`.

The launch flags, settings, and internal pages in this guide are browser-specific implementation details and may change between browser versions.

## Pick a browser that ships the API

Only test in a browser that ships the API you are checking:

{{ BASELINE_STATUS("languagemodel") }}

{{ BASELINE_STATUS("summarizer") }}

{{ BASELINE_STATUS("translator") }}

{{ BASELINE_STATUS("languagedetector") }}

## Set up the browser

- **Chrome (Stable, Beta, Dev, Canary):** Launch with `--enable-features=OptimizationHints,OnDeviceAiDefaultEnabled`. With `chrome-devtools-mcp`, pass the flag with `--chrome-arg`. Puppeteer-based tools pass `--disable-features=OptimizationHints` by default, and Beta, Dev, and Canary turn off on-device AI in new profiles. When testing in Chrome, use Stable, Beta, Dev, or Canary rather than Chrome for Testing if you need `create()` to run a real model.
- **Chrome for Testing:** Background component updates are off, so the on-device model manifest never loads and `availability()` and `create()` never settle. Pass `--chrome-for-testing-config=<file>` with a JSON file containing `"requiredComponents": ["Optimization Guide On DeviceModels Manifest"]` and a persistent `"requiredComponentsDir"`, plus `--enable-features=OptimizationHints,OnDeviceAiDefaultEnabled` and `--optimization-guide-performance-class=5`. This covers availability and download states only: `create()` still never settles. Don't list model components or use wildcards in `requiredComponents`; Chrome for Testing exits if they don't download within 5 minutes.
- **Microsoft Edge (version 158 or later):** Use a dedicated automation profile. In that profile, open `edge://flags`, enable the flag for each API you test (for example **Prompt API** or **Summarizer API**), and restart. In Canary, Dev, and Beta, enabling one of these flags also turns on the **On-device AI** setting. `Translator` and `LanguageDetector` need no flag. Launch Edge with that profile; with `chrome-devtools-mcp`, set `--executablePath` to the Edge binary and `--userDataDir` to the profile directory. `edge://on-device-internals` must report a device performance class of **Medium** or higher.
- **All browsers:** Keep a persistent user data directory (for example, don't use `chrome-devtools-mcp --isolated`). A fresh directory has no downloaded model, so every run downloads it again, and the language model is several GB. If `availability()` is unexpected, check `chrome://on-device-internals` or `edge://on-device-internals`.

## Also test without flags

Flags enable APIs that are not available with default browser settings. A successful test with flags enabled doesn't show that the API is available to all users. Also test with default settings, and check that the app's fallback works when the API is unavailable.

## Report the setup

Tell the developer which browser, version, and launch options you used, and which API states you could and could not exercise with that setup (for example, Chrome for Testing covers `availability()` and download states but not a running model session).
