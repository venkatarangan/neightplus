# NeightPlus

**Write into the night.** A lightweight desktop editor for Tamil and English.

NeightPlus is a feature-parity implementation of [Neight v2026.089](https://github.com/venkatarangan/neight/tree/5ab7ab5cb8e96935c7abc978b08ed30b27063229), which uses Python and Qt 6 through PySide6. NeightPlus implements the same writing workflows with Tauri 2, a Rust backend, and a TypeScript, HTML and CSS interface. It uses WebKit's WKWebView on macOS and Microsoft Edge WebView2 on Windows.

This test build makes it easier to compare how the two desktop WebViews render Tamil Unicode, place the caret, handle Tamil keyboard input and mixed-script edits, and preserve text through save and reopen. See the [feature audit](FEATURE_PARITY.md) for differences and the [Tamil test record](TAMIL_TESTING.md) for observed results.

[Project site](https://venkatarangan.github.io/neightplus/) · [Build guide](DEVELOPMENT.md) · [Privacy](PRIVACY.md) · [Report an issue](https://github.com/venkatarangan/neightplus/issues)

## Download NeightPlus 0.4.1

| Platform | Direct download | How to run |
| --- | --- | --- |
| Windows 11 x64 | [Setup installer](https://github.com/venkatarangan/neightplus/releases/download/v0.4.1/NeightPlus_0.4.1_x64-setup.exe) | Run Setup and launch NeightPlus from the Start menu. Setup includes the offline WebView2 installer. |
| Windows 11 x64 | [Standalone EXE](https://github.com/venkatarangan/neightplus/releases/download/v0.4.1/NeightPlus_0.4.1_x64.exe) | Run the EXE directly. It uses the Microsoft Edge WebView2 Runtime already installed on your PC. |
| macOS 15+ on Apple Silicon | [NeightPlus macOS ZIP](https://github.com/venkatarangan/neightplus/releases/download/v0.4.1/NeightPlus_0.4.1_macos_arm64.zip) | Unzip the archive and open `NeightPlus.app`. |

These are unsigned test builds. GitHub Actions built Windows Setup and verified that the same executable launches on its own. See the [prerelease](https://github.com/venkatarangan/neightplus/releases/tag/v0.4.1) for checksums and license notices.

![NeightPlus editing a bilingual document beside its Markdown preview](docs/assets/markdown-preview.png)

[About dialog screenshot](docs/assets/about.png) · [Social preview artwork](docs/assets/social-preview.jpg)

## Writing tools

- Open and save plain text and Markdown. Find and replace literal text, normalize Unicode to NFC on request, and use Tamil and English word counts and reading times.
- Use a searchable system font list, configurable line spacing and margins, and a side-by-side Markdown preview. Export searchable A4 PDFs using supported installed fonts, with Noto Sans Tamil available as a fallback.
- Enable double-Control under **Settings → Language Switch** to toggle configured input sources. **Control+,** and **Control+.** select each source directly.
- Switch between **Help → Writer (சொல்வெளி) Mode** and **Techie (நுட்பர்) Mode**. Save custom versions under **Settings → Save Current Settings to**.
- Configure autosave and recovery. If a save is refused, the editor retains the draft and protects the existing file. Read the [save and recovery notes](DEVELOPMENT.md#save-and-recovery) before testing unusual storage providers.

## Build on Windows

Use an x64 Windows 11 PC with [Node.js 24 LTS](https://nodejs.org/), [Rust stable](https://rustup.rs/) with the MSVC toolchain, [Visual Studio Build Tools with Desktop development with C++](https://v2.tauri.app/start/prerequisites/#microsoft-c-build-tools), and [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). WebView2 is usually preinstalled on Windows 11.

```powershell
git clone https://github.com/venkatarangan/neightplus.git
cd neightplus
rustup target add x86_64-pc-windows-msvc
npm ci
npm test
npm run tauri build -- --target x86_64-pc-windows-msvc --bundles nsis
```

The standalone executable is written to `src-tauri/target/x86_64-pc-windows-msvc/release/neightplus.exe` and Setup to `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`. Run `npm run tauri dev` to launch from source. The [Windows build workflow](.github/workflows/windows.yml) checks both forms. The [store preparation guide](STORE_RELEASE.md) covers signing and installation checks.

## Build on macOS

Use Apple Silicon with macOS 15 or later, Xcode Command Line Tools, Node.js 24 LTS and Rust stable.

```sh
npm ci
npm test
npm run tauri build -- --target aarch64-apple-darwin --bundles app
open src-tauri/target/aarch64-apple-darwin/release/bundle/macos/NeightPlus.app
```

## Privacy and license

Editing and PDF rendering run locally. Web searches, opening links, validating URLs and explicitly loading a remote Markdown image can contact external services. [Privacy details](PRIVACY.md)

NeightPlus source is MIT-licensed. Bundled fonts and third-party dependencies retain their own licenses. [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md)
