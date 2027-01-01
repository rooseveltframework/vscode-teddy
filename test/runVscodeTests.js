const fs = require('fs')
const path = require('path')
const { Writable } = require('stream')
const { StringDecoder } = require('string_decoder')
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

// The profile the tests run in. Each version gets its own: an older VS Code cannot read one a newer VS Code wrote.
const USER_DATA_DIR = path.resolve(__dirname, '..', '.vscode-test', `user-data-${VSCODE_VERSION}`)

// The profile's settings, written before every run.
//
// VS Code 1.150 and newer build in GitHub Copilot. Its chat starts with the window, then logs warnings and failed sign-ins all through the run, and its suggestions could compete with the completions under test. A VS Code too old to know a setting ignores it.
const SETTINGS = {
  'chat.disableAIFeatures': true
}

// Starts every line the suite prints, so the suite's report can be told apart from VS Code's own output. The suite reads it from TEDDY_TEST_MARK.
const MARK = '\u001e'

// The line the suite ends its report with once every test has run: see test/vscode/index.js.
const SUMMARY = /^\d+ (passing|failing:)$/

// Set VSCODE_TEST_VERBOSE=1 to see VS Code's own output as it is printed.
const VERBOSE = Boolean(process.env.VSCODE_TEST_VERBOSE)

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

// VS Code prints a good deal of its own around the suite's report: what its processes log as they start and stop, and warnings that no setting turns off, such as the url.parse() deprecation from the agent host that VS Code 1.150 and newer always start.
//
// So the lines the suite marks are printed as they arrive, and VS Code's are held back. They are shown when the suite never gets as far as its summary, since they are then the only clue to what went wrong.
function sieve () {
  const output = { held: [], reported: false }

  // a stream for test-electron to write one of VS Code's outputs into, printing what passes through to target
  output.into = target => {
    const decoder = new StringDecoder('utf8')
    let partial = ''

    const hold = line => {
      if (VERBOSE) target.write(line + '\n')
      else output.held.push([target, line])
    }

    const route = line => {
      const at = line.indexOf(MARK)
      if (at === -1) {
        hold(line)
        return
      }
      if (at > 0) hold(line.slice(0, at)) // the start of a line of VS Code's that the suite's line was printed into
      const text = line.slice(at + MARK.length)
      if (SUMMARY.test(text)) output.reported = true
      target.write(text + '\n')
    }

    const stream = new Writable({
      write (chunk, encoding, done) {
        const lines = (partial + decoder.write(chunk)).split('\n')
        partial = lines.pop()
        lines.forEach(route)
        done()
      }
    })

    // test-electron never ends the streams it is given, so a last line with no newline is routed here instead
    stream.flush = () => {
      const rest = partial + decoder.end()
      partial = ''
      if (rest) route(rest)
    }

    return stream
  }

  return output
}

async function main () {
  // Chromium logs "vaInitialize failed" on a machine with no usable hardware video driver. Naming a nonexistent driver stops it from trying.
  process.env.LIBVA_DRIVER_NAME ??= 'null'

  fs.mkdirSync(path.join(USER_DATA_DIR, 'User'), { recursive: true })
  fs.writeFileSync(path.join(USER_DATA_DIR, 'User', 'settings.json'), JSON.stringify(SETTINGS, null, 2) + '\n')

  const output = sieve()
  const stdout = output.into(process.stdout)
  const stderr = output.into(process.stderr)

  let failure
  try {
    await runTests({
      version: VSCODE_VERSION,
      extensionDevelopmentPath: path.resolve(__dirname, '..'),
      extensionTestsPath: path.resolve(__dirname, 'vscode/index.js'),
      extensionTestsEnv: { TEDDY_TEST_MARK: MARK },
      stdout,
      stderr,
      launchArgs: [
        // only the extension under test loads, via extensionDevelopmentPath. built-in extensions stay enabled for the intellisense tests: tag and attribute completions come from html-language-features
        '--disable-extensions',
        '--disable-gpu',
        '--user-data-dir', USER_DATA_DIR,
        // stops settings sync from reaching for an account mid-run
        '--sync', 'off'
      ]
    })
  } catch (err) {
    failure = err
  }
  stdout.flush()
  stderr.flush()

  if (!output.reported && output.held.length) {
    console.error("\nthe suite's summary never came through, so here is everything VS Code printed:")
    for (const [target, line] of output.held) target.write(line + '\n')
  }

  if (failure) {
    console.error('tests failed:', failure)
    process.exit(1)
  }
}

if (!relaunchHeadless()) main()
