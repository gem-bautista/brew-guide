/* Proves each guard: its bad example must be reported and its good one must not. Runs the real config on a scratch copy. */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import test, { after } from 'node:test'
import assert from 'node:assert/strict'

const sheet = (deps, effect, extra = '') => `import { useEffect, useEffectEvent } from 'react'
export function Sheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  ${extra}
  useEffect(() => {
    if (open) ${effect}
  }, [${deps}])
  return null
}
`
const app = (body) => `import { saveFavorites } from '../storage/library'
export function keep(ids: Set<string>) {
  ${body}
}
`
const clock = (body) => `import { useState } from 'react'
export function useClock() {
  const [now, setNow] = useState(0)
  const [on, setOn] = useState(false)
  const toggle = () => { ${body} }
  return { now, on, toggle }
}
`
const EXAMPLES = [
  { rule: 'house(no-callback-prop-in-effect-deps)', file: 'src/ui/Sheet.tsx', bad: sheet('open, onClose', 'onClose()'), good: sheet('open', 'close()', 'const close = useEffectEvent(onClose)') },
  { rule: 'house(no-ignored-save)', file: 'src/features/keep.ts', bad: app('saveFavorites(ids)'), good: app('return saveFavorites(ids)') },
  { rule: 'house(no-ignored-save)', file: 'src/features/keep.ts', bad: 'import { savePersonalWithPhotos } from \'../storage/photos\'\nexport const keep = () => { void savePersonalWithPhotos([]) }\n', good: 'import { savePersonalWithPhotos } from \'../storage/photos\'\nexport const keep = () => savePersonalWithPhotos([])\n' },
  { rule: 'house(pure-state-updater)', file: 'src/features/clock.ts', bad: clock('setOn((was) => { setNow(Date.now()); return !was })'), good: clock('setNow(Date.now()); setOn((was) => !was); setTimeout(() => setNow(0), 5)') },
  { rule: 'house(format)', file: 'src/a.ts', bad: 'export const a = 1;\n', good: 'export const a = () => { const b = 1; return b }\n' },
  { rule: 'house(format)', file: 'src/b.ts', bad: 'export const b = "x"\n', good: 'export const b = "it\'s"\n' },
  { rule: 'house(format)', file: 'src/c.ts', bad: 'export const c = 1  \n', good: 'export const c = 1\n' },
  { rule: 'no-restricted-globals', file: 'src/features/theme.ts', bad: 'export const t = () => localStorage.getItem(\'t\')\n', good: 'import { loadTheme } from \'../storage/theme\'\nexport const t = loadTheme\n' },
  { rule: 'no-restricted-properties', file: 'src/features/brew.ts', bad: 'export const on = () => navigator.wakeLock.request(\'screen\')\n', good: 'import { keepAwake } from \'./session/keepAwake\'\nexport const on = keepAwake\n' },
  { rule: 'no-restricted-imports', file: 'src/domain/scale.ts', bad: 'import { useState } from \'react\'\nexport const s = useState\n', good: 'import { clamp } from \'./v60Flow\'\nexport const s = clamp\n' },
  { rule: 'no-restricted-imports', file: 'src/storage/theme.ts', bad: 'import { Sheet } from \'../ui/Sheet\'\nexport const s = Sheet\n', good: 'import { clamp } from \'../domain/v60Flow\'\nexport const s = clamp\n' },
  { rule: 'no-restricted-imports', file: 'src/ui/Card.ts', bad: 'import { Library } from \'../features/library/Library\'\nexport const s = Library\n', good: 'import { Sheet } from \'./Sheet\'\nexport const s = Sheet\n' },
  { rule: 'no-explicit-any', file: 'src/d.ts', bad: 'export const d = (x: any) => x\n', good: 'export const d = (x: unknown) => x\n' },
  { rule: 'no-default-export', file: 'src/e.ts', bad: 'export default 1\n', good: 'export const e = 1\n' },
  { rule: 'ban-ts-comment', file: 'src/f.ts', bad: '// @ts-ignore\nexport const f: string = 1\n', good: 'export const f = 1\n' },
  { rule: 'refs', file: 'src/g.tsx', bad: 'import { useRef } from \'react\'\nexport function G() {\n  const r = useRef(1)\n  return <p>{r.current}</p>\n}\n', good: 'export function G() {\n  return <p>1</p>\n}\n' },
]

const scratch = mkdtempSync(join(tmpdir(), 'brew-guide-lint-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

/** Lints one version of every example in a single run, and returns the rules reported for each file. */
function report(version) {
  const root = join(scratch, version)
  mkdirSync(join(root, 'lint'), { recursive: true })
  cpSync('.oxlintrc.json', join(root, '.oxlintrc.json'))
  cpSync('lint/house.js', join(root, 'lint/house.js'))
  for (const e of EXAMPLES) {
    mkdirSync(dirname(join(root, e.file)), { recursive: true })
    writeFileSync(join(root, e.file), e[version])
  }
  const run = spawnSync(process.execPath, [resolve('node_modules/oxlint/bin/oxlint'), '-f', 'json', 'src'], { cwd: root, encoding: 'utf8' })
  const found = {}
  for (const d of JSON.parse(run.stdout).diagnostics) (found[d.filename.replaceAll('\\', '/')] ??= []).push(`${d.code}: ${d.message} ${d.help ?? ''}`)
  return found
}

const bad = report('bad'), good = report('good')
for (const { rule, file } of EXAMPLES) {
  test(`${rule} in ${file}`, () => {
    assert.ok(bad[file]?.some((m) => m.includes(rule)), `the bad example was not reported; got ${bad[file] ?? 'nothing'}`)
    assert.deepEqual(good[file] ?? [], [], 'the good example was reported')
  })
}

test('no check is switched off in the code', () => {
  const off = /(ox|es)lint-disable/
  const files = ['src', 'scripts'].flatMap((dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(tsx?|mjs)$/.test(f.name)).map((f) => join(f.parentPath, f.name)))
  const found = files.filter((f) => off.test(readFileSync(f, 'utf8')))
  assert.deepEqual(found, [], 'These files switch a lint rule off, which hides the mistake it exists for. Fix the code the rule points at. If the rule is wrong, change it in .oxlintrc.json or lint/house.js, with the owner\'s agreement.')
})
