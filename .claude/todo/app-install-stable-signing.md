# Stable code signature for the installed app

Observed 2026-11-27 while adding `scripts/install-app.sh`.

Every build of `BrainMap.app` is linker-signed ad hoc, and its designated requirement is its own hash (`codesign -d -r- /Applications/BrainMap.app` prints `designated => cdhash ...`). Each rebuild is therefore a different application as far as macOS privacy controls are concerned. Folder-access grants (Desktop, Documents, Downloads) are stored against the code requirement, so macOS may prompt again after every automatic update. The install hooks make updates frequent, which turns a once-a-year prompt into a per-commit one.

This was not verified on this machine. Check it first: install twice with a source change in between, launch the app each time, open a segment under `~/Desktop`, and see whether the prompt repeats.

## Fix if the prompt repeats

Create a self-signed code-signing certificate in the login keychain (Keychain Access, Certificate Assistant, "Create a Certificate", type "Code Signing"), then sign the bundle between the build and the install in `install_bundle`:

```bash
codesign --force --deep --sign "BrainMap Local" "$bundle"
```

A certificate-based signature gives a designated requirement that survives rebuilds. `security find-identity -v -p codesigning` reported 0 valid identities on 2026-11-27, so no signing code was added. Add a test case to `scripts/install-app.test.sh` if the step becomes conditional on an environment variable.

This is separate from Developer ID signing and notarization, which only matter for distributing the app to other machines.
