/*
 * This repo's own lint rules, loaded by .oxlintrc.json. Each one exists because its mistake shipped once.
 * A message says what is wrong, why it matters and how to fix it: whoever reads it may not know the story.
 * Every rule has a bad and a good example in rules.test.mjs, which `npm run check` runs.
 */
const isEffect = (call) => /^use(Layout)?Effect$/.test(call.callee.property?.name ?? call.callee.name ?? '')
const isSetter = (call) => call.callee.type === 'Identifier' && /^set[A-Z]/.test(call.callee.name) && !/^set(Timeout|Interval)$/.test(call.callee.name)

/** The variable a name refers to, looked up from where it is used. */
function variable(context, node) {
  for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper) {
    const found = scope.set.get(node.name)
    if (found) return found
  }
}

const rule = (message, create, fixable) => ({
  meta: { type: 'problem', messages: { found: message }, ...(fixable && { fixable: 'code' }) },
  create,
})

export default {
  meta: { name: 'house' },
  rules: {
    'no-callback-prop-in-effect-deps': rule(
      '`{{name}}` is a callback prop in an effect\'s dependencies. Callers pass a new function on every render, so the effect is torn down and run again each time (this once threw focus to the Close button on every tap in a sheet). Fix: `const latest = useEffectEvent({{name}})`, call `latest()` inside the effect, and drop `{{name}}` from the dependencies.',
      (context) => ({
        CallExpression(node) {
          if (!isEffect(node) || node.arguments[1]?.type !== 'ArrayExpression') return
          for (const dep of node.arguments[1].elements) {
            const name = dep?.type === 'MemberExpression' ? dep.property.name : dep?.name
            if (!/^on[A-Z]/.test(name ?? '')) continue
            // `props.onClose`, or a destructured `onClose`. A local such as `onScreen` is left alone.
            if (dep.type === 'MemberExpression' || variable(context, dep)?.defs.some((d) => d.type === 'Parameter'))
              context.report({ node: dep, messageId: 'found', data: { name } })
          }
        },
      }),
    ),
    'no-ignored-save': rule(
      'The result of `{{name}}` is ignored. It returns false when the browser\'s storage is full, so the user would lose this change without being told. Fix: keep the value with `useSaved(load, save)` in App.tsx, which shows the storage warning, or handle `false` here.',
      (context) => ({
        ExpressionStatement({ expression }) {
          const call = expression.type === 'UnaryExpression' ? expression.argument : expression
          if (call.type !== 'CallExpression' || !/^save[A-Z]/.test(call.callee.name ?? '')) return
          const source = variable(context, call.callee)?.defs.find((d) => d.type === 'ImportBinding')?.parent?.source.value
          if (/storage\/(library|photos)$/.test(source ?? '')) context.report({ node: call, messageId: 'found', data: { name: call.callee.name } })
        },
      }),
    ),
    'pure-state-updater': rule(
      '`{{name}}` is called inside a state updater. React may run an updater twice or later than you expect, so it must only compute the next state. Fix: do this before the `set…` call and use the result inside the updater.',
      (context) => {
        const updaters = []
        const enter = (node) => { if (node.parent.type === 'CallExpression' && isSetter(node.parent) && node.parent.arguments[0] === node) updaters.push(node) }
        const leave = (node) => { if (updaters.at(-1) === node) updaters.pop() }
        return {
          ArrowFunctionExpression: enter, FunctionExpression: enter,
          'ArrowFunctionExpression:exit': leave, 'FunctionExpression:exit': leave,
          CallExpression(node) {
            if (!updaters.length) return
            const name = context.sourceCode.getText(node.callee)
            if (isSetter(node) || /^(Date\.now|Math\.random|navigate|save[A-Z]\w*|clear[A-Z]\w*)$/.test(name)) context.report({ node, messageId: 'found', data: { name } })
          },
        }
      },
    ),
    format: rule(
      '{{what}} This repo is written without semicolons, with single quotes and no stray spaces. Fix: run `npm run format`.',
      (context) => {
        const text = context.sourceCode.text
        const semicolon = (node) => {
          if (text[node.range[1] - 1] !== ';' || !/^[ \t]*(\r?\n|$|\/\/)/.test(text.slice(node.range[1]))) return
          // A line that starts with one of these would join the line before it.
          if (/^\s*[([`+\-/]/.test(text.slice(node.range[1]).replace(/^(\s|\/\/.*)*/, ''))) return
          context.report({ node, messageId: 'found', data: { what: 'Semicolon at the end of a line.' }, fix: (f) => f.removeRange([node.range[1] - 1, node.range[1]]) })
        }
        return {
          ...Object.fromEntries(['ExpressionStatement', 'VariableDeclaration', 'ReturnStatement', 'ThrowStatement', 'ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'TSTypeAliasDeclaration', 'TSPropertySignature', 'PropertyDefinition'].map((type) => [type, semicolon])),
          Literal(node) {
            if (typeof node.value !== 'string' || text[node.range[0]] !== '"' || node.parent.type === 'JSXAttribute' || node.value.includes('\'')) return
            context.report({ node, messageId: 'found', data: { what: 'Double quotes.' }, fix: (f) => f.replaceTextRange(node.range, `'${text.slice(node.range[0] + 1, node.range[1] - 1).replaceAll('\\"', '"')}'`) })
          },
          Program(node) {
            for (const m of text.matchAll(/[ \t]+(?=\r?\n|$)/g))
              context.report({ node, loc: context.sourceCode.getLocFromIndex(m.index), messageId: 'found', data: { what: 'Spaces at the end of a line.' }, fix: (f) => f.removeRange([m.index, m.index + m[0].length]) })
          },
        }
      },
      true,
    ),
  },
}
