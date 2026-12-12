const assert = require('node:assert/strict')
const { test, suite } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')

const REPO = path.join(__dirname, '..', '..')
const snippets = JSON.parse(fs.readFileSync(path.join(REPO, 'snippets/teddy.json'), 'utf8'))
const readme = fs.readFileSync(path.join(REPO, 'README.md'), 'utf8')

// Checks both ways: every snippet has a table row, and every table row still has a snippet behind it.

const prefixesOf = snippet => [snippet.prefix].flat()
const bareOf = snippet => prefixesOf(snippet).find(prefix => !prefix.startsWith('<'))

// the first cell of a table row, which is where a prefix is documented
const ROW = /^\| `([^`]+)` \|/gm
const documented = [...readme.matchAll(ROW)].map(match => match[1])

suite('the readme', () => {
  suite('documents every snippet', () => {
    for (const [name, snippet] of Object.entries(snippets)) {
      const bare = bareOf(snippet)
      test(`${name} is documented as \`${bare}\``, () => {
        assert.ok(documented.includes(bare), `README.md has no table row for the ${bare} prefix`)
      })
    }
  })

  test('documents no prefix that no longer exists', () => {
    const live = new Set(Object.values(snippets).flatMap(prefixesOf))
    const stale = documented.filter(prefix => !live.has(prefix))
    assert.deepEqual(stale, [], `README.md documents prefixes with no snippet behind them: ${stale.join(', ')}`)
  })

  test('has no section left empty by a removed snippet', () => {
    const empty = readme
      .split(/^### /m)
      .slice(1)
      .filter(section => !/^\| `/m.test(section))
      .map(section => section.split('\n')[0])
    assert.deepEqual(empty, [], `README.md has sections with no rows: ${empty.join(', ')}`)
  })

  test('every documented prefix is listed once', () => {
    const seen = new Set()
    const repeated = documented.filter(prefix => seen.size === seen.add(prefix).size)
    assert.deepEqual(repeated, [], `README.md documents the same prefix twice: ${repeated.join(', ')}`)
  })
})
