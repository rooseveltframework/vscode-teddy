## 3.0.0

- Added a `filledin` snippet for Teddy 3's `|t` flag, which fills in the `{variables}` in a variable's contents.
- Updated the `selected-value` and `checked-value` hover documentation to say that they can take a list in Teddy 3.
- Updated the `<inline>` hover documentation to say that Teddy 3 keeps its other attributes.
- Updated dependencies.

## 2.1.2

- Added `hideunresolved` and `displayunresolved` snippets for the `|h` and `|d` variable flags.
- Added a `mode` choice of `both`, `shadow`, or `light` to the `includemode` snippet.
- Fixed nested server-side comments, such as `{! outer {! inner !} still outer !}`, being highlighted only up to the first `!}`.
- Fixed the `and`, `or`, and `xor` hover documentation on `<unless>` and `<elseunless>`, which described when an `<if>` renders.
- Fixed the `<elseif>` and `<elseunless>` hover documentation saying that each can follow only one kind of tag.
- Fixed the `<noteddy>` hover documentation saying that Teddy skips `<script>`, `<style>`, and `<textarea>`.
- Fixed stray files in the project folder being packaged into the extension.
- Fixed the validator rejecting VS Code's placeholder and choice syntax, such as `${1:default}` and `${1|a,b|}`.
- Fixed the validator crashing on a contribution that names no file, and rejecting grammar rules that use `while` instead of `end`.
- Updated dependencies.

## 2.1.1

- Added highlighting for `{! server-side comments !}` written inside attribute values, `<script>`, `<style>`, `<textarea>`, and `<pre>`, since Teddy strips a comment wherever it appears.
- Added an `includemode` snippet for an `<include>` rendered as a web component with an explicit `mode`.
- Added `npm run validate`, wired to `vscode:prepublish`, so neither `vsce package` nor `vsce publish` can build a vsix out of contributions that do not check out.
- Added validation of a grammar's `#name` includes against its repository, and of descriptions on tag attributes.
- Added linting with `standard`: `npm run lint` and `npm run lint-fix`.
- Fixed the validator throwing instead of reporting on a PNG truncated before its header, on a snippet whose prefix or body is not text, and on a snippet that is not an object.
- Fixed the validator rejecting `$0`, which is the final cursor position rather than a tabstop of its own.
- Fixed an empty "Caching" section left in the README by the 2.1.0 removal of the `<cache>` element.
- Updated dependencies.

## 2.1.0

- Breaking: Removed the `<cache>` snippets (`cache`, `cachekey`, `cachemaxage`, `cachemaxcaches`, and `cacheall`) and the `<cache>` IntelliSense, since Teddy has removed the `<cache>` element.
- Updated dependencies.

## 2.0.0

- Breaking: Bumped minimum supported Visual Studio Code version to 1.75.
- Breaking: Changed snippet bodies to use double quotes for attribute values, matching the Teddy documentation.
- Added IntelliSense for the attributes that make an `<include>` a web component: `as`, which names the custom element to render into, `hydrate`, which names the model keys the component is sent, and `mode`, which says where its markup goes. The three values `mode` accepts are completed and documented individually.
- Added `includeas`, `includeasarg`, and `includehydrate` snippets for those.
- Added snippets for the rest of the Teddy feature set: `{var|s}`, `{var|p}`, `<escape>`, escape comments, server-side comments, `<inline>`, `<if>`/`<unless>` value checks, `and`/`or`/`xor`/`not:` boolean logic, one-line if value checks, `selected-value`, `checked-value`, `<noteddy>`, `<noparse>`, and `<pre parse>`.
- Added IntelliSense for Teddy tags and attributes via VS Code custom data, so they autocomplete and document themselves on hover.
- Added syntax highlighting for `{! server-side comments !}`, which are now greyed out like the `<!--! -->` form already was.
- Updated the `<include>` hover documentation to mention that a child which is not an `<arg>` becomes the component's light DOM.
- Fixed element snippets inserting a doubled `<` when the `<` was typed before the prefix, e.g. typing `<loop` producing `<<loop through="" val="">`. Element snippets now carry both a bare and an angled prefix.
- Fixed the `<arg>` snippet: `<arg>` requires an argument name, e.g. `<arg myArg>`.
- Fixed the one-line if snippet: the `true` and `false` attributes now use single quotes so the attributes written inside them can use double quotes.
- Added `<include>` with `<arg>` and `<unless>` with `<else>` snippets.
- Updated dependencies.

## 1.0.2

- Added support for `<cache>` element.
- Various refactoring.

## 1.0.1

- Added icon and updated README.

## 1.0.0

- Initial release.
