const assert = require('node:assert/strict')
const { test, suite } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { listFiles, PackageManager } = require('@vscode/vsce')

const { fixture } = require('./helpers.js')

const REPO = path.join(__dirname, '..', '..')
const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'))

// The files a .vsix built from `root` would hold, as vsce lists them. The extension has no runtime dependencies, so none are looked for.
const packaged = async root => (await listFiles({ cwd: root, packageManager: PackageManager.None })).sort()

// What the extension needs, at runtime or on its marketplace page: the manifest and its docs, the icon, and every file a contribution names.
const expected = [...new Set([
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'LICENSE.md',
  manifest.icon,
  ...manifest.contributes.snippets.map(entry => entry.path),
  ...manifest.contributes.grammars.map(entry => entry.path),
  ...manifest.contributes.html.customData
].map(file => path.posix.normalize(file)))].sort()

suite('the package', () => {
  // .vscodeignore is an allowlist, so a file a new contribution needs has to be named there as well
  test('holds every file the extension needs, and nothing else', async () => {
    assert.deepEqual(await packaged(REPO), expected)
  })

  // what the allowlist is for: vsce packages anything in the folder that .vscodeignore does not leave out
  test('leaves out files lying in the folder that are not part of the extension', async t => {
    const files = {}
    for (const file of [...expected, '.vscodeignore']) files[file] = fs.readFileSync(path.join(REPO, file))
    const root = fixture(t, {
      ...files,
      '.claude/settings.local.json': '{}',
      '.npm-cache/_cacache/index-v5/aa/entry': 'cache',
      'coverage/lcov.info': 'TN:',
      'notes.txt': 'scratch'
    })
    assert.deepEqual(await packaged(root), expected)
  })
})
