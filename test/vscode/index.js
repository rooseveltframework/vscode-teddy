const path = require('path')
const { run } = require('node:test')
const { waitForCompletions } = require('./editor.js')

// Test files, each of which must contain exactly one top-level suite. See the note on completion below for why that matters.
const FILES = ['snippets.test.js', 'intellisense.test.js', 'highlighting.test.js']

// The runner starts every line of the report with this mark, to tell the report apart from VS Code's own output. Run any other way, the lines go out unmarked.
const MARK = process.env.TEDDY_TEST_MARK ?? ''

// console.log in the extension host goes through VS Code's own logger, which --log can silence. Writing to stdout directly keeps the results visible at any log level.
const write = line => process.stdout.write(MARK + line + '\n')

// VS Code calls this to run the suite inside its extension host.
//
// Nothing runs until the extension's completions are being offered: see waitForCompletions.
module.exports.run = async () => {
  try {
    await waitForCompletions()
  } catch (err) {
    write(err.message)
    throw err
  }
  return runSuites()
}

// The tests need the vscode module, so they run in this process: isolation: 'none' stops node:test spawning a child per file, which would not have it.
//
// Under isolation: 'none' the stream never ends inside the extension host: no test:summary arrives and 'end' never fires. Completion is derived instead from test:complete at nesting 0, which a top-level suite reports once everything inside it has finished.
const runSuites = () => new Promise((resolve, reject) => {
  const stream = run({
    files: FILES.map(file => path.resolve(__dirname, file)),
    isolation: 'none',
    concurrency: 1,
    timeout: 120000
  })

  const failures = []
  let passes = 0
  let finishedFiles = 0
  let settled = false

  function settle () {
    if (settled) return
    settled = true
    clearTimeout(guard)

    // the runner takes either summary line as the sign that the suite reported: see SUMMARY in runVscodeTests.js
    write('')
    if (failures.length) {
      write(`${failures.length} failing:`)
      for (const failure of failures) write(`  ${failure}`)
      reject(new Error(`${failures.length} test${failures.length === 1 ? '' : 's'} failed`))
      return
    }
    write(`${passes} passing`)
    resolve()
  }

  stream.on('test:pass', ({ nesting, name, details }) => {
    if (nesting === 0) return // the top-level suite itself, not a test
    // a suite reports a pass of its own; counting it would inflate the total
    if (details?.type !== 'suite') passes++
    write(`${'  '.repeat(nesting)}ok ${name}`)
  })

  stream.on('test:fail', ({ nesting, name, details }) => {
    // a failing hook is reported as "failed running before hook", with what went wrong as its cause
    const reason = (details?.error?.cause?.message ?? details?.error?.message)?.split('\n')[0] ?? 'failed'
    // a failing suite is reported alongside the failing test inside it; only the leaves are recorded
    if (details?.error?.failureType !== 'subtestsFailed') failures.push(`${name}: ${reason}`)
    write(`${'  '.repeat(nesting)}not ok ${name}: ${reason}`)
  })

  // marked line by line, like the report, so the runner passes it on
  stream.on('test:stderr', ({ message }) => process.stderr.write(message.replace(/^(?=.)/gm, MARK)))

  stream.on('test:complete', ({ nesting }) => {
    // one top-level suite per file: once every file has reported, the run is over even though the stream will never say so
    if (nesting === 0 && ++finishedFiles === FILES.length) setTimeout(settle, 100)
  })

  stream.on('error', err => {
    failures.push(`the test runner errored: ${err.message}`)
    settle()
  })

  // if a file fails to load, its top-level suite never completes and nothing above fires
  const guard = setTimeout(() => {
    failures.push(`only ${finishedFiles} of ${FILES.length} test files finished`)
    settle()
  }, 300000)
})
