const assert = require('node:assert/strict')
const { test, suite, before } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vscode = require('vscode')
const vsctm = require('vscode-textmate')
const oniguruma = require('vscode-oniguruma')

const REPO = path.join(__dirname, '..', '..')
const injection = JSON.parse(fs.readFileSync(path.join(REPO, 'syntaxes/teddy.injection.json'), 'utf8'))
const manifest = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'))

// Tokenizes with the grammars shipped in the running VS Code, starting from the one it tokenizes html files with, which is the only way to check that injectTo and injectionSelector wire the grammar up: the extension api exposes no way to read TextMate scopes.
//
// injectTo is read from package.json, where it is declared; the grammar file does not carry it.
const contribution = manifest.contributes.grammars.find(entry => entry.scopeName === injection.scopeName)

// Every grammar the built-in extensions contribute, by scope name, so that what the html grammar embeds, such as the javascript in a <script> and the css in a <style>, is tokenized by the real grammar for it rather than left as plain text.
function builtInGrammars () {
  const extensions = path.join(vscode.env.appRoot, 'extensions')
  const grammars = {}
  for (const name of fs.readdirSync(extensions)) {
    const manifestPath = path.join(extensions, name, 'package.json')
    if (!fs.existsSync(manifestPath)) continue
    const { contributes } = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    for (const entry of contributes?.grammars || []) {
      grammars[entry.scopeName] = { ...entry, path: path.join(extensions, name, entry.path) }
    }
  }
  return grammars
}

let grammar

// Returns, for each line of `text`, the source text of every token on it scoped as a comment.
function commentedLines (text) {
  let ruleStack = vsctm.INITIAL
  return text.split('\n').map(line => {
    const result = grammar.tokenizeLine(line, ruleStack)
    ruleStack = result.ruleStack
    return result.tokens
      .filter(token => token.scopes.some(scope => scope.startsWith('comment')))
      .map(token => line.substring(token.startIndex, token.endIndex))
      .join('')
  })
}

const commentedText = line => commentedLines(line)[0]

suite('highlighting', () => {
  before(async () => {
    assert.ok(contribution, `package.json does not contribute ${injection.scopeName}`)

    // the grammar VS Code registers for the html language is not necessarily the one called html: today it is text.html.derivative, which includes text.html.basic, and an injection reaches only the grammar a file is tokenized with
    const grammars = builtInGrammars()
    const html = Object.values(grammars).find(entry => entry.language === 'html')
    assert.ok(html, 'no built-in grammar is registered for the html language')
    assert.ok(contribution.injectTo?.includes(html.scopeName),
      `package.json must inject into ${html.scopeName}, which html files are tokenized with; it declares ${JSON.stringify(contribution.injectTo)}`)

    const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'))
    await oniguruma.loadWASM(wasm)

    const registry = new vsctm.Registry({
      onigLib: Promise.resolve({
        createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
        createOnigString: line => new oniguruma.OnigString(line)
      }),
      loadGrammar: async scope => {
        if (scope === injection.scopeName) return injection
        const entry = grammars[scope]
        return entry ? vsctm.parseRawGrammar(fs.readFileSync(entry.path, 'utf8'), entry.path) : null
      },
      // exactly what package.json declares in contributes.grammars.injectTo: a scope it does not name gets no injection
      getInjections: scope => contribution.injectTo.includes(scope) ? [injection.scopeName] : undefined
    })

    grammar = await registry.loadGrammar(html.scopeName)
    assert.ok(grammar, `the ${html.scopeName} grammar failed to load`)
  })

  suite('teddy comments are highlighted inside html (issue #3)', () => {
    test('a curly bracket comment is greyed out', () => {
      assert.equal(commentedText('<p>{! server side !}</p>'), '{! server side !}')
    })

    test('the html style teddy comment is already an html comment', () => {
      assert.equal(commentedText('<!--! server side -->'), '<!--! server side -->')
    })

    test('an escape comment is treated as a comment by the html grammar', () => {
      assert.equal(commentedText('<!--#<p>hello</p>-->'), '<!--#<p>hello</p>-->')
    })

    test('a teddy variable is left alone', () => {
      assert.equal(commentedText('<p>{varName}</p>'), '')
    })

    test('markup around a comment is left alone', () => {
      assert.equal(commentedText('<p class="a">{! hidden !}</p>'), '{! hidden !}')
    })

    test('quotes inside a comment do not end it', () => {
      assert.equal(commentedText('<p>{! a "quoted" comment !}</p>'), '{! a "quoted" comment !}')
    })
  })

  // teddy pairs each {! with its own !}, the way brackets pair, and strips the outermost pair whole
  suite('teddy comments nest as teddy pairs them', () => {
    test('a comment inside another is part of it', () => {
      assert.equal(commentedText('<p>{! a {! b !} c !}</p>'), '{! a {! b !} c !}')
    })

    test('a comment that quotes a comment ends where teddy ends it', () => {
      assert.deepEqual(
        commentedLines('{!\n  should remove {! server side comments !}\n!}\n<p>test</p>'),
        ['{!', '  should remove {! server side comments !}', '!}', '']
      )
    })
  })

  // teddy strips {! !} with a string pass over the template before any markup is parsed, so a comment is stripped wherever it appears
  suite('a comment is highlighted everywhere teddy strips one', () => {
    test('inside an attribute value', () => {
      assert.equal(commentedText('<p class="{! hidden !}">x</p>'), '{! hidden !}')
    })

    test('part way through an attribute value', () => {
      assert.equal(commentedText('<a href="/x" title="a {! hidden !} b">y</a>'), '{! hidden !}')
    })

    test('inside a script block', () => {
      assert.equal(commentedText('<script>var a = 1 {! hidden !}</script>'), '{! hidden !}')
    })

    // javascript reads the { as opening a block at the same place, and the injection has to win
    test('inside a script block, where javascript would open a block', () => {
      assert.equal(commentedText('<script>var a = {b: 1}; if (a) {! hidden !} </script>'), '{! hidden !}')
    })

    test('inside a javascript template literal', () => {
      assert.equal(commentedText('<script>const s = `x {! hidden !} y`</script>'), '{! hidden !}')
    })

    test('inside a style block', () => {
      assert.equal(commentedText('<style>a{color:red} {! hidden !}</style>'), '{! hidden !}')
    })

    test('inside a css rule', () => {
      assert.equal(commentedText('<style>a { color: red; {! hidden !} }</style>'), '{! hidden !}')
    })

    test('inside a textarea', () => {
      assert.equal(commentedText('<textarea>{! hidden !}</textarea>'), '{! hidden !}')
    })

    test('inside a pre block', () => {
      assert.equal(commentedText('<pre>{! hidden !}</pre>'), '{! hidden !}')
    })
  })
})
