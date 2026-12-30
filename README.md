# NeightPlus

**Write into the night.** A lightweight desktop editor for Tamil and English, inspired by [Neight](https://github.com/venkatarangan/neight).

NeightPlus makes bilingual writing comfortable with a clean editor, Markdown preview, searchable PDF export and tools for everyday writing. It runs on Windows and macOS using Tauri, Rust, TypeScript and the system WebView.

![NeightPlus editing a Tamil and English document](docs/assets/editor-writing.png)

## Get NeightPlus

- [Windows 11 x64 standalone, 0.4.6](https://github.com/venkatarangan/neightplus/releases/download/v0.4.6/NeightPlus_0.4.6_x64.exe) uses the installed WebView2 Runtime.
- [macOS 15+ Apple Silicon, 0.4.1](https://github.com/venkatarangan/neightplus/releases/download/v0.4.1/NeightPlus_0.4.1_macos_arm64.zip) opens as an app after unzipping.

The downloads are unsigned. Version 0.4.1 contains the earlier interface. See [releases](https://github.com/venkatarangan/neightplus/releases) for download details and license notices.

## What’s new in 0.4.6

Windows menu access keys are visible when you press Alt. Keyboard shortcut handling is also improved for Tamil and international keyboard layouts.

## Write

- Open and save `.txt`, `.md` and `.markdown` documents. Click the filename to rename a file or switch between text and Markdown.
- Preview Markdown beside your writing, format text and export searchable PDFs.
- Use Tamil and English input sources, find and replace, word counts, reading time, fonts and writing modes.
- Configure autosave and recovery. Right-click the editor or gutter to share the entire document as text, up to 50 KB.
- Choose Writer or Techie mode from **View**. Press **F11** on Windows or **Ctrl+Cmd+F** on macOS for a distraction-free fullscreen view. Move the pointer to the top or bottom edge to reveal controls.

Press **Ctrl+/** on Windows or **Cmd+/** on macOS for the shortcut guide. Input-source shortcuts use Control on both platforms.

![NeightPlus Markdown editing and preview](docs/assets/editor-markdown.png)

| Keyboard shortcuts | About NeightPlus |
| --- | --- |
| ![Keyboard shortcuts grouped by menu](docs/assets/editor-shortcuts.png) | ![About NeightPlus](docs/assets/editor-about.png) |

## Why I wrote it

I started Neight after running into Tamil text rendering and editing issues in the newer Windows Notepad. Other editors were either too heavy, too cluttered, or simply not suited to quick bilingual writing.

The goal was simple: make a small, dependable editor that feels close to Notepad, but works better for the way I actually write.

NeightPlus continues that idea with modern web tools. Its editor uses the platform WebView's Unicode shaping and text input alongside a Tauri desktop shell, offering another foundation for Tamil and English writing.

## Thanks

Pa. Raghavan, editor of [MadrasPaper.com](https://madraspaper.com), sparked the idea for Neight through his search for a distraction-free writing app on macOS. Thanks to Muthu Nedumaran of [Murasu.com](https://murasu.com) for his encouragement and support.

## Build on Windows

Install [Node.js 24 or later](https://nodejs.org/), [Rust stable](https://rustup.rs/), [Visual Studio C++ Build Tools](https://v2.tauri.app/start/prerequisites/#microsoft-c-build-tools) and the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

```powershell
git clone https://github.com/venkatarangan/neightplus.git
cd neightplus
rustup target add x86_64-pc-windows-msvc
npm ci
npm run tauri build -- --target x86_64-pc-windows-msvc --no-bundle
```

The standalone executable is in `src-tauri/target/x86_64-pc-windows-msvc/release/`.

## Build on macOS

On Apple Silicon with macOS 15 or later, install [Xcode and its command-line tools](https://v2.tauri.app/start/prerequisites/#macos), [Node.js 24 or later](https://nodejs.org/) and [Rust stable](https://rustup.rs/). Accept the Xcode license and select Xcode with `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`.

```sh
git clone https://github.com/venkatarangan/neightplus.git
cd neightplus
rustup target add aarch64-apple-darwin
npm ci
npm test
npm run tauri build -- --target aarch64-apple-darwin --bundles app -- --locked
open src-tauri/target/aarch64-apple-darwin/release/bundle/macos/NeightPlus.app
```

The macOS GitHub Actions workflow can also build an unsigned Apple Silicon app as a downloadable artifact. An unsigned build is for testing; distribution and Mac App Store submission require Apple signing and additional configuration described in [the Mac App Store handover](handover/macos-app-store.md).

For development and testing, see [Development](DEVELOPMENT.md). The [project site](https://plus.neight.app/) and [issue tracker](https://github.com/venkatarangan/neightplus/issues) provide more information.

## Privacy and license

Editing and PDF export run locally. Searches, links, URL validation, explicitly loaded remote images and the system share action may involve other services. See [Privacy](PRIVACY.md).

NeightPlus is MIT-licensed. Bundled fonts and dependencies retain their own licenses. [License](LICENSE) · [Third-party notices](THIRD_PARTY.md)
