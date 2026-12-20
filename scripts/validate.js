// validates the extension manifest's contributions before packaging
//
// vsce checks none of this: it will package a snippets file containing invalid JSON, or an icon that is really a Git LFS pointer
//
// exports validate() for unit tests, and runs as a CLI when invoked directly

const fs = require('fs')
const path = require('path')

const PNG_SIGNATURE = '\x89PNG\r\n\x1a\n'
const LFS_POINTER = 'version https://git-lfs'
const MIN_ICON_SIZE = 128
const CUSTOM_DATA_VERSION = 1.1

// the entries of a list the manifest declares, recording a value that is not a list rather than failing on it
function entriesOf (list, declaredIn, errors) {
  if (list === undefined) return []
  if (Array.isArray(list)) return list
  errors.push(`package.json: ${declaredIn} is not a list`)
  return []
}

// reads and parses a declared JSON file, recording why it could not be used
function readJson (root, file, declaredIn, errors) {
  if (typeof file !== 'string' || !file) {
    errors.push(`package.json: ${declaredIn} has an entry that names no file`)
    return null
  }
  const full = path.join(root, file)
  if (!fs.existsSync(full)) {
    errors.push(`${file}: declared in ${declaredIn}, but the file does not exist`)
    return null
  }
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'))
  } catch (err) {
    errors.push(`${file}: invalid JSON: ${err.message}`)
    return null
  }
}

const stringOrStrings = value => typeof value === 'string' ||
  (Array.isArray(value) && value.every(entry => typeof entry === 'string'))

function validateSnippets (file, snippets, errors) {
  const prefixes = new Map()

  for (const [name, snippet] of Object.entries(snippets)) {
    if (!snippet || typeof snippet !== 'object' || Array.isArray(snippet)) {
      errors.push(`${file}: "${name}" is not a snippet object`)
      continue
    }

    for (const field of ['prefix', 'body', 'description']) {
      if (!snippet[field]) errors.push(`${file}: "${name}" is missing a ${field}`)
    }
    if (!snippet.prefix || !snippet.body) continue

    // the checks below read a prefix and a body as text, so anything else is reported here
    if (!stringOrStrings(snippet.prefix)) {
      errors.push(`${file}: "${name}" has a prefix that is not a string or an array of strings`)
      continue
    }
    if (!stringOrStrings(snippet.body)) {
      errors.push(`${file}: "${name}" has a body that is not a string or an array of strings`)
      continue
    }

    // a prefix may be a string or an array of strings; each must be unique across the file or the duplicate is unreachable
    for (const prefix of [snippet.prefix].flat()) {
      if (prefixes.has(prefix)) {
        errors.push(`${file}: "${name}" reuses the prefix "${prefix}" already used by "${prefixes.get(prefix)}"`)
      }
      prefixes.set(prefix, name)
    }

    // multiline bodies must be arrays of lines: VS Code joins array elements with newlines
    if (Array.isArray(snippet.body) && snippet.body.some(line => line.includes('\n'))) {
      errors.push(`${file}: "${name}" has an array body whose elements contain newlines; use one array element per line`)
    }

    const body = Array.isArray(snippet.body) ? snippet.body.join('\n') : snippet.body

    // VS Code reads a Teddy template literal like ${someVar} as a snippet variable, so one has to be escaped as \${someVar}
    //
    // a "${" followed by a digit is VS Code's own placeholder syntax, such as ${1:default} or the choice ${1|one,two|}, so it is left alone
    if (/(^|[^\\])\$\{(?!\d)/.test(body)) {
      errors.push(`${file}: "${name}" contains an unescaped "\${", which VS Code reads as a snippet variable; escape it as "\\\${"`)
    }

    // tabstops must run 1..n with no gaps, or Tab navigation skips fields
    //
    // a tabstop is written $1 or ${1}, and a placeholder holding a default or a choice is a tabstop too. $0 is the final cursor position, not a field, so it sits outside the sequence
    const tabstops = [...body.matchAll(/(?<!\\)\$(?:(\d+)|\{(\d+))/g)]
      .map(match => Number(match[1] ?? match[2]))
      .filter(stop => stop !== 0)
    const ordered = [...new Set(tabstops)].sort((a, b) => a - b)
    const expected = ordered.map((_, index) => index + 1)
    if (String(ordered) !== String(expected)) {
      errors.push(`${file}: "${name}" has non-sequential tabstops (${ordered.join(', ') || 'none'}); they must run 1 to ${ordered.length}`)
    }

    // an element snippet needs a prefix that includes the "<", or VS Code anchors the replacement at the word and leaves a typed "<" behind, producing "<<if >"
    if (body.startsWith('<')) {
      const prefixList = [snippet.prefix].flat()
      const bare = prefixList.filter(prefix => !prefix.startsWith('<'))
      if (!prefixList.some(prefix => prefix.startsWith('<'))) {
        errors.push(`${file}: "${name}" inserts an element but has no prefix starting with "<", so typing "<" before it doubles the bracket`)
      }
      // the bare prefix ranks the snippet above similarly named built-in html tags
      if (!bare.length) {
        errors.push(`${file}: "${name}" has only an angled prefix; keep the bare prefix too so it outranks built-in html tags`)
      }
    }
  }

  return Object.keys(snippets).length
}

// collects every "#name" include in a grammar, at any depth
//
// "$self", "$base" and bare scope names are not repository references
function collectIncludes (node, found = []) {
  if (Array.isArray(node)) {
    for (const entry of node) collectIncludes(entry, found)
    return found
  }
  if (!node || typeof node !== 'object') return found
  if (typeof node.include === 'string' && node.include.startsWith('#')) found.push(node.include.slice(1))
  for (const value of Object.values(node)) collectIncludes(value, found)
  return found
}

function validateGrammar (file, grammar, contribution, errors) {
  if (grammar.scopeName !== contribution.scopeName) {
    errors.push(`${file}: declares scopeName "${grammar.scopeName}", but package.json declares "${contribution.scopeName}"`)
  }
  if (contribution.injectTo && !grammar.injectionSelector) {
    errors.push(`${file}: is injected via injectTo but has no injectionSelector`)
  }
  if (!grammar.patterns?.length) {
    errors.push(`${file}: has no patterns`)
  }
  const repository = grammar.repository || {}
  for (const [name, rule] of Object.entries(repository)) {
    // a begin rule ends at its end pattern, or continues for as long as its while pattern keeps matching
    if (rule.begin && !rule.end && !rule.while) errors.push(`${file}: repository rule "${name}" has a begin with no end or while`)
    if (!rule.begin && !rule.match && !rule.include && !rule.patterns) {
      errors.push(`${file}: repository rule "${name}" matches nothing`)
    }
  }

  // an include naming a rule that is not there highlights nothing and reports nothing
  for (const name of new Set(collectIncludes(grammar))) {
    if (!(name in repository)) {
      errors.push(`${file}: includes "#${name}", which is not a rule in the repository`)
    }
  }
}

function validateCustomData (file, data, errors) {
  if (data.version !== CUSTOM_DATA_VERSION) {
    errors.push(`${file}: declares version ${data.version}; expected ${CUSTOM_DATA_VERSION}`)
  }

  const described = entry => typeof entry.description === 'string' ||
    typeof entry.description?.value === 'string'

  const tags = new Set()
  for (const tag of data.tags || []) {
    if (!tag.name) errors.push(`${file}: a tag has no name`)
    else if (tags.has(tag.name)) errors.push(`${file}: duplicate tag "${tag.name}"`)
    tags.add(tag.name)
    if (!described(tag)) errors.push(`${file}: tag "${tag.name}" has no description`)

    const attributes = new Set()
    for (const attribute of tag.attributes || []) {
      if (!attribute.name) errors.push(`${file}: tag "${tag.name}" has an attribute with no name`)
      else if (attributes.has(attribute.name)) {
        errors.push(`${file}: tag "${tag.name}" has a duplicate attribute "${attribute.name}"`)
      }
      attributes.add(attribute.name)
      if (!described(attribute)) {
        errors.push(`${file}: attribute "${attribute.name}" of tag "${tag.name}" has no description`)
      }
    }
  }

  const globals = new Set()
  for (const attribute of data.globalAttributes || []) {
    if (!attribute.name) errors.push(`${file}: a global attribute has no name`)
    else if (globals.has(attribute.name)) errors.push(`${file}: duplicate global attribute "${attribute.name}"`)
    globals.add(attribute.name)
    if (!described(attribute)) errors.push(`${file}: global attribute "${attribute.name}" has no description`)
  }
}

// the icon must be a real PNG of at least the size the marketplace expects
//
// reading the header also catches a Git LFS pointer left behind by a checkout without LFS support
function validateIcon (root, icon, errors) {
  if (typeof icon !== 'string' || !icon) {
    errors.push('package.json: icon names no file')
    return null
  }
  const full = path.join(root, icon)
  if (!fs.existsSync(full)) {
    errors.push(`${icon}: declared as the icon, but the file does not exist`)
    return null
  }

  const buffer = fs.readFileSync(full)
  if (buffer.subarray(0, 8).toString('binary') !== PNG_SIGNATURE) {
    const isPointer = buffer.subarray(0, 40).toString('utf8').startsWith(LFS_POINTER)
    errors.push(`${icon}: ${isPointer
      ? 'is a Git LFS pointer, not a PNG; check out with LFS support (actions/checkout with lfs: true)'
      : 'is not a PNG'}`)
    return null
  }

  // the dimensions live in the IHDR chunk, always the first one; a file that does not reach it is truncated
  if (buffer.length < 24 || buffer.subarray(12, 16).toString('ascii') !== 'IHDR') {
    errors.push(`${icon}: is a truncated or corrupt PNG; it has the signature but no readable IHDR header`)
    return null
  }

  const width = buffer.readUInt32BE(16)
  const height = buffer.readUInt32BE(20)
  if (width < MIN_ICON_SIZE || height < MIN_ICON_SIZE) {
    errors.push(`${icon}: is ${width}x${height}; the marketplace expects at least ${MIN_ICON_SIZE}x${MIN_ICON_SIZE}`)
    return null
  }
  if (width !== height) {
    errors.push(`${icon}: is ${width}x${height}; it must be square`)
    return null
  }
  return { width, height }
}

// validates the extension rooted at `root`, returning notes for what checked out and the problems found
function validate (root) {
  const notes = []
  const errors = []

  const manifest = readJson(root, 'package.json', 'the extension root', errors)
  if (!manifest) return { notes, errors }

  for (const contribution of entriesOf(manifest.contributes?.snippets, 'contributes.snippets', errors)) {
    const before = errors.length
    const snippets = readJson(root, contribution?.path, 'contributes.snippets', errors)
    if (!snippets) continue
    const count = validateSnippets(contribution.path, snippets, errors)
    if (errors.length === before) notes.push(`${contribution.path}: ${count} snippets OK`)
  }

  for (const contribution of entriesOf(manifest.contributes?.grammars, 'contributes.grammars', errors)) {
    const before = errors.length
    const grammar = readJson(root, contribution?.path, 'contributes.grammars', errors)
    if (!grammar) continue
    validateGrammar(contribution.path, grammar, contribution, errors)
    if (errors.length === before) notes.push(`${contribution.path}: grammar OK (${grammar.scopeName})`)
  }

  for (const file of entriesOf(manifest.contributes?.html?.customData, 'contributes.html.customData', errors)) {
    const before = errors.length
    const data = readJson(root, file, 'contributes.html.customData', errors)
    if (!data) continue
    validateCustomData(file, data, errors)
    if (errors.length === before) {
      notes.push(`${file}: ${(data.tags || []).length} tags, ${(data.globalAttributes || []).length} global attributes OK`)
    }
  }

  if (manifest.icon !== undefined) {
    const size = validateIcon(root, manifest.icon, errors)
    if (size) notes.push(`${manifest.icon}: ${size.width}x${size.height} PNG OK`)
  }

  return { notes, errors }
}

// prints what validate() found and returns the exit code the caller should use
function report ({ notes, errors }, log = console.log, logError = console.error) {
  for (const note of notes) log(note)

  if (errors.length) {
    logError(`\n${errors.length} problem${errors.length === 1 ? '' : 's'} found:`)
    for (const message of errors) logError(`  - ${message}`)
    return 1
  }

  log('\nAll contributions valid.')
  return 0
}

module.exports = { validate, report }

if (require.main === module) {
  process.exitCode = report(validate(path.join(__dirname, '..')))
}
