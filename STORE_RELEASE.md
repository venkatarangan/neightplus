# Store release

NeightPlus uses the app ID `io.github.venkatarangan.neightplus` and registers `.txt`, `.md` and `.markdown` for Open With. See the [README](README.md) for build commands.

## Windows

The [Microsoft Store](https://apps.microsoft.com/detail/9NF0KFG260S9) is the recommended public download. The unsigned standalone executable is available on [GitHub Releases](https://github.com/venkatarangan/neightplus/releases) and uses the installed WebView2 Runtime.

For Store updates, use the [MSIX build instructions](packaging/msix/README.md) and [listing draft](store/microsoft-store-listing.md). Test Tamil input, save and recovery on Windows 11. See the [Tauri Microsoft Store guide](https://v2.tauri.app/distribute/microsoft-store/).

## macOS

The Apple Silicon bundle targets macOS 15 or later. Follow the [Mac App Store handover](handover/macos-app-store.md) for signing, sandbox and desktop checks. See the [Tauri App Store guide](https://v2.tauri.app/distribute/app-store/).

## Materials

Include the MIT license and current [third-party notices](THIRD_PARTY.md). Use the [privacy statement](PRIVACY.md) and project site for store metadata. Keep signing credentials in the platform keychain or CI secrets.
