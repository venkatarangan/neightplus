# Store release

NeightPlus uses the app ID `io.github.venkatarangan.neightplus` and registers `.txt`, `.md` and `.markdown` for Open With. See the [README](README.md) for build commands.

## Windows

The public Windows download is a standalone executable that uses the installed WebView2 Runtime. For store distribution, follow the applicable signing and packaging requirements and test Tamil input, save and recovery on Windows 11. See the [Tauri Microsoft Store guide](https://v2.tauri.app/distribute/microsoft-store/).

## macOS

The Apple Silicon bundle targets macOS 15 or later. Configure signing and provisioning outside the repository. Check sandbox entitlements, file and folder bookmarks, rename, save, recovery, and reopening after restart. See the [Tauri App Store guide](https://v2.tauri.app/distribute/app-store/).

## Materials

Include the MIT license and current [third-party notices](THIRD_PARTY.md). Use the [privacy statement](PRIVACY.md) and project site for store metadata. Keep signing credentials in the platform keychain or CI secrets.
