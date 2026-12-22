# Store preparation

NeightPlus is a desktop test build. The app ID is `io.github.venkatarangan.neightplus`. Use this identity consistently for later NeightPlus upgrades and register separate store entries. The bundles advertise `.txt`, `.md` and `.markdown` for Open With. Default app changes require an explicit system action.

## Windows x64

Build the NSIS setup executable with the [Windows build steps](README.md#build-on-windows). `bundle.windows.webviewInstallMode` uses the offline Evergreen WebView2 installer. For a future Microsoft Store release, reserve the product under the **EXE or MSI** path, sign the offline installer and executable as required, and register the installer with silent argument `/S`. Decide how Store and direct distributions will receive updates before accepting users. [Tauri Microsoft Store guide](https://v2.tauri.app/distribute/microsoft-store/)

The prerelease also offers a standalone app EXE. It runs using an installed WebView2 Runtime and keeps its preferences and recovery drafts in the regular local app profile. Setup handles Start-menu shortcuts and file-association registration. The Windows Actions build and release workflow record which source commit produced the executable.

Before submission, install and upgrade on a fresh Windows 11 x64 PC. Verify Open With, explicit default-app selection, Tamil 99 and Tamil Phonetic, printing and save/reopen when another process locks the target. Verify the signed package on a Smart App Control system. Run the uninstall and reinstall checks with synthetic drafts.

## macOS arm64

Build the `.app` using the [macOS build steps](README.md#build-on-macos). Deployment target is macOS 15.0. `src-tauri/NeightPlus-Sandbox.entitlements` prepares a Mac App Store sandbox profile with user-selected read/write and app-scoped bookmarks. A developer build uses the local profile without App Store signing. [Tauri Mac App Store guide](https://v2.tauri.app/distribute/app-store/)

Before submission, configure the Apple signing identity and provisioning profile outside the repository. Verify the signed bundle's entitlements and test Open With, system Markdown defaults, picker-granted bookmarks, reopening across restarts, safe writes in a remembered folder and recovery after a cloud provider refuses a file grant. Plan signing and notarization separately for direct downloads.

## Materials and remaining checks

- Use the [public project site](https://venkatarangan.github.io/neightplus/) and [privacy statement](PRIVACY.md) as starting points for store metadata. Use public fixtures for screenshots and provide actual hardware and build details for reports.
- Refresh the [third-party notices](THIRD_PARTY.md) for the exact release dependency graph. Include the MIT license and bundled font notice with the installer.
- Keep credentials and signing material in the platform keychain or CI secrets. The source and public test assets contain no signing materials.
- Verify physical Tamil input, safe upgrades, signed installers and permission recovery before submitting to either store.
