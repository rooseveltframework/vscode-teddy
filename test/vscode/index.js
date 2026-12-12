const path = require('path')
const { run } = require('node:test')

// Test files, each of which must contain exactly one top-level suite. See the note on completion below for why that matters.
const FILES = ['snippets.test.js', 'intellisense.test.js', 'highlighting.test.js']

// console.log in the extension host goes through VS Code's own logger, which --log can silence. Writing to stdout directly keeps the results visible at any log level.
const write = line => process.stdout.write(line + '\n')

// VS Code calls this to run the suite inside its extension host.
//
// The tests need the vscode module, so they run in this process: isolation: 'none' stops node:test spawning a child per file, which would not have it.
//
// Under isolation: 'none' the stream never ends inside the extension host: no test:summary arrives and 'end' never fires. Completion is derived instead from test:complete at nesting 0, which a top-level suite reports once everything inside it has finished.
module.exports.run = () => new Promise((resolve, reject) => {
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
    const reason = details?.error?.message?.split('\n')[0] ?? 'failed'
    // a failing suite is reported alongside the failing test inside it; only the leaves are recorded
    if (details?.error?.failureType !== 'subtestsFailed') failures.push(`${name}: ${reason}`)
    write(`${'  '.repeat(nesting)}not ok ${name}: ${reason}`)
  })

  stream.on('test:stderr', ({ message }) => process.stderr.write(message))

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
