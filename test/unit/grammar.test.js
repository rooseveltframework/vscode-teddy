const assert = require('node:assert/strict')
const { test, suite, before } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vsctm = require('vscode-textmate')
const oniguruma = require('vscode-oniguruma')

const REPO = path.join(__dirname, '..', '..')
const injection = JSON.parse(fs.readFileSync(path.join(REPO, 'syntaxes/teddy.injection.json'), 'utf8'))

// Tokenizes the injection grammar on its own, checking the patterns match and carry the scopes an editor greys out.
//
// Whether the grammar reaches html files is covered by test/vscode/highlighting.test.js.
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

function scopesFor (line, needle) {
  const { tokens } = grammar.tokenizeLine(line, vsctm.INITIAL)
  const index = line.indexOf(needle)
  const token = tokens.find(t => t.startIndex <= index && index < t.endIndex)
  return token ? token.scopes : []
}

suite('teddy comment highlighting', () => {
  before(async () => {
    const wasm = fs.readFileSync(require.resolve('vscode-oniguruma/release/onig.wasm'))
    await oniguruma.loadWASM(wasm)
    const registry = new vsctm.Registry({
      onigLib: Promise.resolve({
        createOnigScanner: patterns => new oniguruma.OnigScanner(patterns),
        createOnigString: line => new oniguruma.OnigString(line)
      }),
      loadGrammar: scope => Promise.resolve(scope === injection.scopeName ? injection : null)
    })
    grammar = await registry.loadGrammar(injection.scopeName)
    assert.ok(grammar, 'the injection grammar failed to load')
  })

  test('a curly bracket comment is scoped as a comment', () => {
    assert.equal(commentedText('{! a comment !}'), '{! a comment !}')
  })

  test('the comment scope is one an editor theme greys out', () => {
    assert.ok(
      scopesFor('{! a comment !}', 'a comment').includes('comment.block.teddy.html'),
      'expected the comment.block scope themes key off'
    )
  })

  test('the delimiters are scoped as punctuation', () => {
    assert.ok(scopesFor('{! a comment !}', '{!').includes('punctuation.definition.comment.teddy.html'))
  })

  test('only the comment is scoped, not the markup around it', () => {
    assert.equal(commentedText('<p>{! hidden !}</p> visible'), '{! hidden !}')
  })

  test('a comment with no spaces is still matched', () => {
    assert.equal(commentedText('{!hidden!}'), '{!hidden!}')
  })

  test('an ordinary teddy variable is not treated as a comment', () => {
    assert.equal(commentedText('<p>{varName}</p>'), '')
  })

  test('an unescaped variable flag is not treated as a comment', () => {
    assert.equal(commentedText('<p>{varName|s}</p>'), '')
  })

  test('a lone curly bracket is not treated as a comment', () => {
    assert.equal(commentedText('<style>a{color:red}</style>'), '')
  })

  test('an unterminated comment runs to the end of the line', () => {
    assert.equal(commentedText('{! never closed'), '{! never closed')
  })

  test('two comments on one line are matched separately', () => {
    assert.equal(commentedText('{! one !} between {! two !}'), '{! one !}{! two !}')
  })

  test('a comment continues across lines until it closes', () => {
    assert.deepEqual(commentedLines('{! opens here\nstill inside !} outside'), ['{! opens here', 'still inside !}'])
  })

  // teddy pairs each {! with its own !}, the way brackets pair, and strips the outermost pair whole
  suite('nested comments', () => {
    test('a comment inside another is part of it', () => {
      assert.equal(commentedText('<p>{! a {! b !} c !}</p>'), '{! a {! b !} c !}')
    })

    // teddy's own fixture for this, misc/serverSideCommentsNested.html, which teddy renders as <p>Any comments? </p>
    test('comments nest to any depth', () => {
      assert.equal(
        commentedText('<p>Any comments? {! all {! should {! be !} !} {! removed !} !}</p>'),
        '{! all {! should {! be !} !} {! removed !} !}'
      )
    })

    // the header every teddy test template opens with, which often quotes a comment
    test('a comment that quotes a comment ends where teddy ends it', () => {
      assert.deepEqual(
        commentedLines('{!\n  should remove {! server side comments !}\n!}\n<p>test</p>'),
        ['{!', '  should remove {! server side comments !}', '!}', '']
      )
    })

    test('a close with no comment open is left alone', () => {
      assert.equal(commentedText('{! a !} b !}'), '{! a !}')
    })

    // teddy leaves an unbalanced comment in place as text, but a grammar cannot look ahead to see that no close is coming, so the rest of the file is greyed out instead, as an unclosed /* is in javascript
    test('a comment left open by an unclosed nested one runs on', () => {
      assert.deepEqual(commentedLines('{! a {! b !}\n<p>after</p>'), ['{! a {! b !}', '<p>after</p>'])
    })
  })
})
