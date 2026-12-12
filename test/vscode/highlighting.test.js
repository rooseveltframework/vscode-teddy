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

// Injects the grammar into the html grammar shipped with the running VS Code, which is the only way to check that injectTo and injectionSelector wire it up: the extension api exposes no way to read TextMate scopes.
//
// injectTo is read from package.json, where it is declared; the grammar file does not carry it.
const contribution = manifest.contributes.grammars.find(entry => entry.scopeName === injection.scopeName)

let grammar

before(async () => {
  assert.ok(contribution, `package.json does not contribute ${injection.scopeName}`)

  const htmlGrammar = path.join(vscode.env.appRoot, 'extensions/html/syntaxes/html.tmLanguage.json')
  assert.ok(fs.existsSync(htmlGrammar), `could not find the html grammar at ${htmlGrammar}`)
  const html = JSON.parse(fs.readFileSync(htmlGrammar, 'utf8'))

  assert.ok(contribution.injectTo?.includes(html.scopeName),
    `package.json must inject into ${html.scopeName}; it declares ${JSON.stringify(contribution.injectTo)}`)

  const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'))
  await oniguruma.loadWASM(wasm)

  const grammars = { [html.scopeName]: html, [injection.scopeName]: injection }
  const registry = new vsctm.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
      createOnigString: line => new oniguruma.OnigString(line)
    }),
    loadGrammar: scope => Promise.resolve(grammars[scope] || null),
    // exactly what package.json declares in contributes.grammars.injectTo: a scope it does not name gets no injection
    getInjections: scope => contribution.injectTo.includes(scope) ? [injection.scopeName] : undefined
  })

  grammar = await registry.loadGrammar(html.scopeName)
  assert.ok(grammar, 'the html grammar failed to load')
})

function commentedText (line) {
  const { tokens } = grammar.tokenizeLine(line, vsctm.INITIAL)
  return tokens
    .filter(token => token.scopes.some(scope => scope.startsWith('comment')))
    .map(token => line.substring(token.startIndex, token.endIndex))
    .join('')
}

suite('highlighting', () => {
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

    test('inside a style block', () => {
      assert.equal(commentedText('<style>a{color:red} {! hidden !}</style>'), '{! hidden !}')
    })

    test('inside a textarea', () => {
      assert.equal(commentedText('<textarea>{! hidden !}</textarea>'), '{! hidden !}')
    })

    test('inside a pre block', () => {
      assert.equal(commentedText('<pre>{! hidden !}</pre>'), '{! hidden !}')
    })
  })
})
