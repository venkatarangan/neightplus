# macOS App Store build handover

Prepare the current NeightPlus source on a Mac for App Store submission. The Windows 0.4.6 build and macOS-specific code checks do not establish that the current app works on macOS or is ready for App Review.

## Prepare the Mac

1. Check the current branch, release version and working tree. Install Xcode and its command-line tools, Node.js 24 or newer, Rust stable and the appropriate Rust target. The project targets macOS 15 or later. Use Apple Silicon unless a universal build is requested.
2. Run `npm ci`, `npm test`, `npm run build`, `npm run test:editor`, `cargo test --locked --manifest-path src-tauri/Cargo.toml` and `cargo clippy --locked --manifest-path src-tauri/Cargo.toml -- -D warnings`. Set `CHROMIUM_PATH` if the browser smoke test needs it. Record failures and fix them before packaging.
3. Confirm the App Store Connect app record, explicit App ID and bundle identifier match the intended product. Obtain the team ID, valid Apple Distribution signing identity, Mac Installer Distribution identity and matching Mac App Store Connect provisioning profile from the authorized local account. Check the marketing version and increment the build number if required by App Store Connect. Do not invent or commit these values, private keys, profiles or account data. [Apple provisioning profiles](https://developer.apple.com/help/account/provisioning-profiles/create-an-app-store-provisioning-profile/)

## Configure and build

The repository has `src-tauri/NeightPlus-Sandbox.entitlements` with sandbox, user-selected read/write, app-scoped bookmark and network-client capabilities. The base Tauri configuration does not currently apply this entitlements file, add an App Store category, or embed a provisioning profile. Prepare a private, untracked App Store configuration overlay and a private entitlement file based on the existing file. Retain the file-access and bookmark capabilities the editor uses, add the correct application and team identifiers, and verify every entitlement against the profile. Set the category, an appropriate build number and `bundle.macOS.files` to embed the matching profile as `embedded.provisionprofile`. Review encryption export and privacy declarations with the actual app and account details. [Tauri App Store guide](https://v2.tauri.app/distribute/app-store/)

Set the Tauri signing identity and the absolute path to the private overlay in the local shell, without placing their values in the repository. With the Apple Silicon target installed, build the signed bundle from the project root.

```sh
npm run tauri build -- --target aarch64-apple-darwin --bundles app --config "$NEIGHT_APPSTORE_CONFIG" -- --locked
```

Tauri uses `APPLE_SIGNING_IDENTITY` for the app-signing identity. Confirm the resulting bundle's identifier, versions, embedded provisioning profile and entitlements. Run `codesign --verify --deep --strict --verbose=2` on the `.app`, and inspect its signature and entitlements using `codesign -dv --verbose=4` and `codesign -d --entitlements :-`. Check that the license resources are included. Resolve signing and sandbox errors before proceeding. [Apple distribution signing](https://developer.apple.com/documentation/xcode/creating-distribution-signed-code-for-the-mac/)

## Test the signed app

Run the signed sandboxed app on a Mac using disposable files. Check Tamil and English input, shaping, selection, caret movement and undo using the fixtures and `TAMIL_TESTING.md`. Verify Cmd shortcuts and the shortcut card, Ctrl+Cmd+F fullscreen and edge-revealed controls, and native text sharing. Test opening, saving, renaming and switching `.txt` and `.md` files with unsaved edits, name collisions, denied permissions, writing-folder bookmarks, recovery and reopening after restart. Test PDF export and copied Tamil text. Confirm no unintended access prompts or data loss.

## Prepare the submission

Use the Mac Installer Distribution identity to sign a `.pkg` containing the verified `.app` with `xcrun productbuild --sign`, following the Tauri App Store guide. Verify it with `pkgutil --check-signature`. Prepare App Store Connect metadata, privacy details, screenshots and review notes from verified behavior. Present the signed package and validation results for review, then use the authorized App Store Connect upload process when requested. Apple validates and processes uploaded builds before they are available for further distribution. [Apple upload guidance](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)
