const path = require('path')
const { spawnSync } = require('child_process')
const { runTests } = require('@vscode/test-electron')

// Launches a real VS Code, loads this extension into it, and runs the suite in test/vscode.
//
// @vscode/test-electron already passes --no-sandbox, --disable-gpu-sandbox, --disable-updates, --skip-welcome, --skip-release-notes, --no-cached-data and --disable-workspace-trust, and points --user-data-dir and --extensions-dir at .vscode-test. Only what it does not cover belongs below.
//
// Do not add --log here. Any --log level, including off, silences the extension host's output as well, so a broken suite reports nothing and looks like a passing one.

// Which VS Code to drive. "stable" by default; CI also pins an older build.
//
// That pin cannot be the floor declared in engines.vscode: this suite runs node:test with isolation: 'none', which needs Node 22.8, and VS Code 1.100 and older run on Node 20 or earlier.
const VSCODE_VERSION = process.env.VSCODE_VERSION || 'stable'

// Runs VS Code under xvfb, so it needs no display and opens no window.
//
// Set VSCODE_TEST_DISPLAY=1 to run it on the real display and watch the tests.
function relaunchHeadless () {
  if (process.platform !== 'linux') return false
  if (process.env.VSCODE_TEST_DISPLAY || process.env.VSCODE_TEST_XVFB) return false

  // -a picks a free display number
  const run = spawnSync('xvfb-run', ['-a', process.execPath, __filename], {
    stdio: 'inherit',
    env: { ...process.env, VSCODE_TEST_XVFB: '1' }
  })

  if (run.error?.code === 'ENOENT') {
    if (process.env.DISPLAY) return false // no xvfb, but there is a display to use
    console.error('no display and no xvfb-run: install xvfb, or set DISPLAY to run on a real one')
    process.exit(1)
  }
  if (run.error) throw run.error

  process.exit(run.status ?? 1)
}

async function main () {
  // Chromium logs "vaInitialize failed" on a machine with no usable hardware video driver. Naming a nonexistent driver stops it trying.
  process.env.LIBVA_DRIVER_NAME ??= 'null'

  try {
    await runTests({
      version: VSCODE_VERSION,
      extensionDevelopmentPath: path.resolve(__dirname, '..'),
      extensionTestsPath: path.resolve(__dirname, 'vscode/index.js'),
      launchArgs: [
        // only the extension under test loads, via extensionDevelopmentPath. built-in extensions stay enabled for the intellisense tests: tag and attribute completions come from html-language-features
        '--disable-extensions',
        '--disable-gpu',
        // each version gets its own profile: an older VS Code cannot read one a newer VS Code wrote
        '--user-data-dir', path.resolve(__dirname, '..', '.vscode-test', `user-data-${VSCODE_VERSION}`),
        // stops settings sync reaching for an account mid-run
        '--sync', 'off'
      ]
    })
  } catch (err) {
    console.error('tests failed:', err)
    process.exit(1)
  }
}

if (!relaunchHeadless()) main()
