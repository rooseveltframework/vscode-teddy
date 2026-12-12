# How to contribute

## Development

- Install dependencies: `npm ci`
- Lint: `npm run lint` (`npm run lint-fix` fixes what it can)
- Run the unit tests: `npm t`
- Run the tests in a real Visual Studio Code: `npm run test-vscode` (it puts itself under xvfb, so no window opens; set `VSCODE_TEST_DISPLAY=1` to watch it)
- Check coverage: `npm run coverage`
- Validate the manifest's contributions: `npm run validate` (`npm run package` runs this first)
- Create extension: `npm run package`
- Install extension: `code --install-extension *.vsix`
- Cycling through changes to the extension quickly: `npm run package && code --install-extension *.vsix && code`

## Before opening a pull request

- Be sure all tests pass:
  - `npm t` runs the unit tests.
  - `npm run test-vscode` downloads a real Visual Studio Code, loads the extension into it, and checks functionality in the editor. It runs itself under xvfb on Linux, so it needs no display and opens no window. Set `VSCODE_VERSION` to drive a particular build; CI runs it against stable and an older pin.
- Be sure `npm run lint` is clean.
- Keep coverage of `scripts/` at or near 100%: `npm run coverage`.

## Release process

If you are a maintainer, please follow the following release procedure:

- Merge all desired pull requests into master.
- Bump `package.json` to a new version and run `npm i` to generate a new `package-lock.json`.
- Add new version to CHANGELOG.
- Paste contents of CHANGELOG into new version commit.
- Open and merge a pull request with those changes.
- Tag the merge commit as the new release version number.
- Publish the extension to the Visual Studio Marketplace: `npm run publish`.
