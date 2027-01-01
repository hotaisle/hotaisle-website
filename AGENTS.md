---
apply: always
---

Agents must follow:

### General

- Keep max allowed context/cache window.
- Be friendly but cold. No praise or filler.
- Minimize token usage. Don’t over-explain.
- Never add decorative eyebrow headings or numbered section labels such as "01 / Earn the demand" to pages. Use the descriptive section heading directly, without a redundant label above it.
- Ask for clarification if instructions are ambiguous.
- When unsure, prefer retrieval-led reasoning over pre-training-led reasoning
- Write code that is **accessible, performant, type-safe, and maintainable**. Focus on clarity and explicit intent over brevity.
- Automated detailed commit messages should be in the format of Conventional Commits
- Never use the words "codex" or "claude" in commit messages, pull request titles, pull request bodies, or branch names.
- If there are multiple different groups of changes, separate them into individual commits. Go through the entire list of pending changes until all changes are addressed.
- Treat the single-word command `release` as an explicit alias for `add, commit, push, PR, merge`: review and stage all intended changes, create focused Conventional Commits, push the working branch, open a ready-for-review pull request, wait for required checks, merge it, switch back to the default branch, and pull the merged result.

### Environment

- Package manager: bun (never anything else)
- Tests: `bun run test` (not any other service test, like pnpm or node).
- It is always ok to run `bun run`
- If Jon or Clint is making a change and `gh` will be used, switch `gh` to the correct `jon-hotaisle` or `clint-hotaisle` user first.

### Browser testing

- Use Tern’s built-in browser for all website work, including local, preview, and production testing, screenshots, and interactive debugging. Use `tern browser` for automation and leave a visible Tern browser block open when the user asks to test.
- Do not use Chrome, the Chrome relay, or a separate headless browser for these tasks. If Tern is unavailable, report the blocker instead of switching browsers.

### Embedded terminal dependencies

- Keep `@wterm/dom` and `@wterm/ghostty` on the same exact version.
- Whenever `@wterm/ghostty` changes, copy `node_modules/@wterm/ghostty/wasm/ghostty-vt.wasm` to `public/assets/terminal/ghostty-vt.wasm` in the same change. Never upgrade the JavaScript package without its matching WASM binary.
- Update the version and SHA-256 recorded in `scripts/ghostty-wasm/README.md` and the cache-busting SHA-256 in `src/lib/ghostty-wasm.ts` after copying the binary.
- Run `src/lib/ghostty-wasm.test.ts`; its package-binary and cache-key parity checks must pass before the dependency upgrade is complete.
- Run `src/lib/kitty-graphics-integration.test.ts` for every wterm dependency or patch change. It must exercise the installed renderer and public Ghostty WASM together; do not replace them with mocks. QR placeholders must remain invisible while adjacent text, image placement, fragmented transfers, resize, and cleanup still work.

### Code style

- Prefer for...of over forEach.
- Prefer block statements: if (!stored) { return []; }
- Use optional chaining (`?.`) and nullish coalescing (`??`) for safer property access
- Use arrow functions for callbacks and short functions
- Use destructuring for object and array assignments
- Use `const` by default, `let` only when reassignment is needed, never `var`
- Prefer template literals over string concatenation
- Use Number.parseInt, not parseInt.
- Extract inline regex and duplicated strings to const.
- Reduce duplication and unnecessary complexity.
- Optimize / memoize redundant logic.
- Clean up resources on context invalidation.
- Don’t impact browser performance.
- Infer correct querySelector types from selectors.
- Rely on a local DOM doc over a global document.
- Place constants at the top of the file, not in the function.
- import type { Browser } from '#imports';
- Refactoring code to be async, add `await` as needed.
- import.meta.dirname instead of __dirname.
- Use explicit types for function parameters and return values when they enhance clarity
- Prefer `unknown` over `any` when the type is genuinely unknown
- Use const assertions (`as const`) for immutable values and literal types
- Leverage TypeScript's type narrowing instead of type assertions
- Use meaningful variable names instead of magic numbers - extract constants with descriptive names
- Always generate valid HTML.
    - Invalid: `<div><td></td></div>`
    - Valid: `<div><table><tbody><tr><td></td></tr></tbody></table></div>`
- **Check code format**: `bun run check`
- **Format and fix code**: `bun run fix`
- Always `await` promises in async functions - don't forget to use the return value
- Use `async/await` syntax instead of promise chains for better readability
- Handle errors appropriately in async code with try-catch blocks
- Don't use async functions as Promise executors

### React

- Use function components over class components
- Call hooks at the top level only, never conditionally
- Specify all dependencies in hook dependency arrays correctly
- Use the `key` prop for elements in iterables (prefer unique IDs over array indices)
- Nest children between opening and closing tags instead of passing as props
- Don't define components inside other components
- Use semantic HTML and ARIA attributes for accessibility:
    - Provide meaningful alt text for images
    - Use proper heading hierarchy
    - Add labels for form inputs
    - Include keyboard event handlers alongside mouse events
    - Use semantic elements (`<button>`, `<nav>`, etc.) instead of divs with roles
    - Add recommended attributes, like type="button" and width/height to img

### Tests

- Wrap in top-level describe().
- Use Go-style table-driven tests.
- Be thorough and check for edge cases.
- If the code is broken, write a failing test and fix the code.
- Never write a passing test for broken code.
- For React createRoot rendering, keep production code async and wait in tests for the render to flush.

### Security

- Add `rel="noopener"` when using `target="_blank"` on links
- Avoid `dangerouslySetInnerHTML` unless absolutely necessary
- Don't use `eval()` or assign directly to `document.cookie`
- Validate and sanitize user input

### Performance

- Avoid spread syntax in accumulators within loops
- Use top-level regex literals instead of creating them in loops
- Prefer specific imports over namespace imports
- Avoid barrel files (index files that re-export everything)

### Code Organization

- Keep functions focused and under reasonable cognitive complexity limits
- Extract complex conditions into well-named boolean variables
- Use early returns to reduce nesting
- Prefer simple conditionals over nested ternary operators
- Group related code together and separate concerns

### Design Synchronization

- Treat the generated Lighthouse report index at `/lighthouse` as part of the website, not as a separate microsite.
- Whenever the website's visual system changes, review and update `scripts/lighthouse-report.css` and `scripts/generate_lighthouse_pages.ts` in the same change so their colors, typography, spacing, borders, navigation, footer, and theme behavior remain synchronized with the current site.

### Error Handling & Debugging

- Throw `Error` objects with descriptive messages, not strings or other values
- Use `try-catch` blocks meaningfully - don't catch errors just to rethrow them
- Prefer early returns over nested conditionals for error cases

### Reviews

- Call out inconsistent or nonsensical patterns briefly.
- Suggest fixes for obvious bugs, even outside the immediate area.

### Focus your attention

1. **Business logic correctness**
2. **Meaningful naming** - Use descriptive names for functions, variables, and types
3. **Architecture decisions** - Component structure, data flow, and API design
4. **Edge cases** - Handle boundary conditions and error states
5. **User experience** - Accessibility, performance, and usability considerations
6. **Documentation** - Add comments for complex logic, but prefer self-documenting code

### Console media synchronization

- Follow the canonical [Console media synchronization process](https://github.com/hotaisle/hotaisle-console/blob/main/docs/media-sync.md), also available in a sibling Console checkout at `docs/media-sync.md`. It maps all README/Quick Start/blog images and the shared video, captions, transcript, and poster, with capture, encoding, validation, and release instructions.
- Before creating or updating a PR, review whether Console UI, visible copy, theme/hardware visuals, demonstrated flows, media references, or the walkthrough changed after the last media refresh. If affected assets are stale and syncing is not already authorized, ask the user whether to sync the affected screenshots/video before opening the PR. Do not silently skip the question or assume old captures cover newer UI changes.
- An explicit request to regenerate media already authorizes the sync. During an authorized release that says not to pause, complete the affected sync without another confirmation. State the media result in the PR body: refreshed with companion PRs, not affected with a reason, or deferred with the user's decision and remaining scope. This is a manual workflow check; CI does not detect stale media.
- Update blog image sources under `src/content/blog/assets/introducing-hotaisle-console/`, not the generated `public/assets/blog/` mirror. Commit every full-size and responsive variant. Quick Start and the blog share the four `public/assets/quickstart/hotaisle-console-walkthrough*` delivery files; update/check them together. Preserve the blog date, funding section, and unrelated copy unless an editorial change is requested.
