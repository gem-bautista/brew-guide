/*
 * Everything that has to pass before work is done: `npm run check`. CI runs this same file.
 * The steps that don't need each other run side by side. All of them run even if one fails, so one
 * run shows every problem. The browser tests wait, because they need the build and an unhurried machine.
 */
import { spawn } from 'node:child_process'
import { delimiter, resolve } from 'node:path'

const env = { ...process.env, PATH: `${resolve('node_modules/.bin')}${delimiter}${process.env.PATH}` }

function run([name, command]) {
  const began = Date.now()
  return new Promise((done) => {
    const child = spawn(command, { shell: true, env })
    let output = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { output += d })
    child.on('close', (code) => {
      const seconds = ((Date.now() - began) / 1000).toFixed(1)
      console.log(`\n=== ${name}: ${command}\n${output.trim() || '(no problems)'}`)
      done({ name, ok: code === 0, seconds })
    })
  })
}

const results = await Promise.all([
  ['lint and format', 'oxlint --deny-warnings'],
  ['lint rules', 'node --test lint/rules.test.mjs'],
  ['types', 'tsc -b'],
  ['unit tests', 'vitest run'],
  ['build', 'vite build'],
].map(run))
if (results.find((r) => r.name === 'build').ok) results.push(await run(['browser tests', 'node scripts/browser-test.mjs']))
else results.push({ name: 'browser tests (not run: the build failed)', ok: false, seconds: '0.0' })

console.log('\n=== summary')
for (const { name, ok, seconds } of results) console.log(`${ok ? 'pass' : 'FAIL'}  ${name} (${seconds} s)`)
process.exit(results.every((r) => r.ok) ? 0 : 1)
