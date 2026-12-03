import assert from 'node:assert/strict'
import { createImageToolDefinition, imageToolFailureDiagnostic, installImageTool } from '../lib/image-tool.js'

let options
let calls = 0
const execute = async args => { calls++; return { content: [{ type: 'text', text: args.prompt }] } }
const definition = createImageToolDefinition(value => {
  options = value
  if (!value.output || typeof value.output.render !== 'function') throw new TypeError('output required')
  return value
}, execute)

assert.equal(definition.name, 'nikoapi_image')
assert.equal(options.parameters.prompt.required, true)
assert.equal(options.parameters.size.type, 'string')
assert.match(options.parameters.size.description, /2048x1152/)
assert.match(options.parameters.size.description, /passed through to the upstream model/)
assert.equal(options.parameters.size.enum, undefined)
assert.equal(options.parameters.size.const, undefined)
assert.equal(options.parameters.prompt.type, 'string')
assert.equal(options.output.schema.type, 'object')
assert.equal(options.output.schema.properties.content.required, true)
assert.deepEqual(options.output.render({}, await execute({ prompt: 'draw' })), [
  { type: 'text', text: 'draw' },
])
await assert.rejects(definition.execute({ prompt: 'draw', unexpected: true }), /unsupported image tool parameter/)
assert.equal(calls, 1)

for (const [stage, loadDefineTool, createDefinition, register, errorName] of [
  ['module_import', async () => { throw Object.assign(new Error('token-secret'), { name: 'TypeError' }) }, () => definition, () => () => {}, 'TypeError'],
  ['definition', async () => () => {}, () => { throw Object.assign(new Error('token-secret'), { name: 'SyntaxError' }) }, () => () => {}, 'SyntaxError'],
  ['registration', async () => () => {}, () => definition, () => { throw Object.assign(new Error('token-secret'), { name: 'Error' }) }, 'Error'],
]) {
  const diagnostics = []
  const installation = installImageTool({
    loadDefineTool,
    createDefinition,
    register,
    onFailure: (failedStage, error) => diagnostics.push(imageToolFailureDiagnostic(failedStage, error)),
  })
  await installation.ready
  assert.deepEqual(diagnostics, [`nikoapi: image tool ${stage} failed (${errorName})`])
  assert.equal(diagnostics[0].includes('token-secret'), false)
  installation.dispose()
}

let unregistered = false
let registered = false
const installation = installImageTool({
  loadDefineTool: async () => () => {},
  createDefinition: () => definition,
  register: value => { assert.equal(value, definition); return () => { unregistered = true } },
  onRegistered: () => { registered = true },
})
await installation.ready
assert.equal(registered, true)
installation.dispose()
assert.equal(unregistered, true)
console.log('image tool definition and registration checks passed')
