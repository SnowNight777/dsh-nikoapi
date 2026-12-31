import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startMockNiko, PAT_FULL, PAT_READONLY, MODEL_KEY, SECOND_MODEL_KEY, THIRD_MODEL_KEY } from './mock-niko.mjs'
import { requestJson, HttpError, requireUrl, sameOrigin } from '../lib/http.js'
import { createNikoClient, NikoPermissionError } from '../lib/niko.js'
import { normalizePricing } from '../lib/pricing.js'
import { normalizeGroups, groupSecondary } from '../lib/groups.js'
import { planBinding, planUnbind, planBalanceBinding, BALANCE_LABEL } from '../lib/costmeter.js'
import { planPriceBinding, planPriceUnbind } from '../lib/costmeter-prices.js'
import { readState, writeState, mergeState, emptyState } from '../lib/state.js'
import { buildProviderRoute, findProvidersNamespace, groupProtocolMap, isGptModel, modelCapabilities, modelProtocols, planRoutes, registrationStatus, routeEntries, keyRef, keyRoute } from '../lib/models.js'
import { isTrustedRequest, failureDiagnosticFields, formatFailureDiagnostic } from '../index.js'
import { startMockHost } from './mock-host.mjs'
import { makeMp4, makePng, makeWav } from './video-fixtures.mjs'
import './image-tool.mjs'
import './video-client.mjs'
import './video-models.mjs'
import './video-tool.mjs'
import './video-references.mjs'
import './video-happywan.mjs'

let passed = 0
const failures = []
async function test(name, fn) {
  try { await fn(); passed++; console.log(`PASS  ${name}`) }
  catch (error) { failures.push({ name, error }); console.error(`FAIL  ${name}\n      ${error?.stack ?? error}`) }
}
const mock = await startMockNiko()
try {
  const client = createNikoClient({ baseUrl: mock.origin })
  await test('DSH host and store declare the same range with explicit 0.3.0 and 0.4.0 prerelease support', async () => {
    const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
    // Default SemVer matching needs a comparator on 0.3.0/0.4.0 itself to admit their RCs.
    assert.equal(manifest.engines.dsh, '>=0.2.2-rc.1 <0.3.0-0 || >=0.3.0-0 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0')
    assert.equal(manifest.dsh.compatibility.dsh, manifest.engines.dsh)
  })
  await test('failure diagnostics expose only safe operation and error metadata', async () => {
    const error = Object.assign(new TypeError('management-token-secret'), { code: 'EACCES' })
    const fields = failureDiagnosticFields('selectKeys', error, 'operation_failed')
    assert.deepEqual(fields, { operation: 'selectKeys', failureCode: 'operation_failed', errorName: 'TypeError', causeCode: 'EACCES', errorCode: 'EACCES' })
    const line = formatFailureDiagnostic('selectKeys', error, 'operation_failed')
    assert.equal(line, 'nikoapi: operation_failed method=selectKeys error=TypeError cause=EACCES')
    assert.equal(JSON.stringify(fields).includes('management-token-secret'), false)
    const secretCode = Object.assign(new Error('private'), { code: 'sk123456789012345678901234567890123456' })
    assert.deepEqual(failureDiagnosticFields('token=secret', secretCode, 'x'.repeat(36)),
      { operation: 'unknown', failureCode: 'operation_failed', errorName: 'Error', causeCode: 'none', errorCode: 'operation_failed' })
  })
  await test('host API returns only safe failure metadata for client diagnostics', async () => {
    const host = await startMockHost(mock.origin)
    try {
      const result = await host.call('connect', { managementToken: '' })
      assert.equal(result.body.ok, false)
      assert.deepEqual(result.body.error.diagnostic, { method: 'connect', errorType: 'Error', errorCode: 'bad_input' })
      assert.equal(JSON.stringify(result.body.error.diagnostic).includes('management token is empty'), false)
      const selection = await host.call('selectKeys', { keys: [{ id: 11 }] })
      assert.deepEqual(selection.body.error.diagnostic,
        { method: 'selectKeys', errorType: 'Error', errorCode: 'pat_missing' })
    } finally { await host.close() }
  })
  await test('exact origin fence includes scheme, host and port', async () => {
    assert.equal(sameOrigin(new URL(mock.origin), new URL(mock.origin)), true)
    assert.equal(sameOrigin(new URL(mock.trapOrigin), new URL(mock.origin)), false)
    assert.throws(() => requireUrl(`${mock.trapOrigin}/x`, mock.origin), error => error instanceof HttpError && error.code === 'CROSS_ORIGIN')
    assert.throws(() => requireUrl('http://remote.example/x', 'http://remote.example'), error => error.code === 'BAD_SCHEME')
    assert.throws(() => requireUrl('https://user:pw@nikoapi.xyz/x', 'https://nikoapi.xyz'), error => error.code === 'BAD_URL')
  })
  await test('redirect is refused without sending bearer to the decoy', async () => {
    await assert.rejects(requestJson({ url: `${mock.origin}/redirect`, origin: mock.origin, headers: { authorization: `Bearer ${PAT_FULL}` } }), error => error.code === 'REDIRECT')
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.deepEqual(mock.seenByTrap, [])
  })
  await test('site facts and pagination are complete', async () => {
    const site = await client.status()
    assert.equal(site.version, '2026.11.06-78a1a249')
    const result = await client.allKeys(PAT_FULL)
    assert.equal(result.complete, true)
    assert.deepEqual(result.items.map(row => row.id), [11, 12, 13])
  })
  await test('key metadata never exposes upstream key field', async () => {
    const keys = await client.listKeys(PAT_FULL, { size: 100 })
    assert.equal(keys.total, 3)
    assert.ok(keys.items.every(key => key.maskedKey === '••••'))
    assert.deepEqual(keys.items[1].autoGroups, ['default', 'vip'])
  })
  await test('bad management credentials and read-only scopes are explicit', async () => {
    await assert.rejects(client.listKeys('nap_wrong'), error => error.code === 'UNAUTHORIZED')
    await assert.rejects(client.revealKey(PAT_READONLY, 11), error => error instanceof NikoPermissionError && error.scope === 'api_key:reveal')
    await assert.rejects(client.updateGroup(PAT_READONLY, 11, { group: 'vip' }), error => error instanceof NikoPermissionError && error.scope === 'api_key:write')
  })
  await test('different Keys reveal different credentials and catalogs', async () => {
    assert.equal(await client.revealKey(PAT_FULL, 11), MODEL_KEY)
    assert.equal(await client.revealKey(PAT_FULL, 12), SECOND_MODEL_KEY)
    assert.equal(await client.revealKey(PAT_FULL, 13), THIRD_MODEL_KEY)
    assert.deepEqual((await client.listModels(MODEL_KEY)).map(row => row.id), ['gpt-test', 'claude-test'])
    assert.deepEqual((await client.listModels(SECOND_MODEL_KEY)).map(row => row.id), ['gpt-test', 'gemini-test'])
    assert.deepEqual((await client.listModels(THIRD_MODEL_KEY)).map(row => row.id), [])
  })
  await test('account prices require dashboard identity instead of accepting an anonymous model-key response', async () => {
    await assert.rejects(client.pricing(MODEL_KEY, { requireIdentity: true }), error => error.code === 'UNAUTHORIZED')
    assert.equal((await client.pricing(PAT_FULL, { requireIdentity: true })).groupRatio.default, 0.5)
  })
  await test('group picker data keeps id, exact description and ratio separate', async () => {
    const rows = normalizeGroups({ usableGroup: { default: '默认分组说明', vip: '开发组说明' }, groupRatio: { default: 0.5, vip: 0.2 } })
    assert.deepEqual(rows.map(({ id, name, desc, ratio }) => ({ id, name, desc, ratio })), [
      { id: 'default', name: 'default', desc: '默认分组说明', ratio: 0.5 },
      { id: 'vip', name: 'vip', desc: '开发组说明', ratio: 0.2 },
    ])
    assert.equal(groupSecondary(rows[0]), '默认分组说明')
  })
  await test('group update mutates remote metadata only after scope check', async () => {
    const updated = await client.updateGroup(PAT_FULL, 11, { group: 'vip' })
    assert.equal(updated.group, 'vip')
    assert.equal(mock.groupUpdates.at(-1).id, 11)
    const restored = await client.updateGroup(PAT_FULL, 11, { group: 'default' })
    assert.equal(restored.group, 'default')
  })
  await test('fixed, automatic and unknown group prices are not fabricated', async () => {
    const table = await client.pricing(PAT_FULL)
    const fixed = normalizePricing(table.rows, { groupRatio: table.groupRatio, quotaPerUnit: 500_000, currency: 'CNY', candidateGroups: ['default'] })
    assert.equal(fixed.get('gpt-test').input, 1)
    assert.equal(fixed.get('gpt-test').output, 2)
    assert.equal(fixed.get('gpt-test').cacheHit, 0.1)
    const auto = normalizePricing(table.rows, { groupRatio: table.groupRatio, quotaPerUnit: 500_000, currency: 'CNY', candidateGroups: ['default', 'vip'], reference: true })
    assert.equal(auto.get('gpt-test').reference, true)
    assert.equal(auto.get('gpt-test').input, 0.4)
    const unknown = normalizePricing(table.rows, { groupRatio: table.groupRatio, quotaPerUnit: 500_000, currency: 'CNY', unknownGroup: true })
    assert.equal(unknown.get('gpt-test').kind, 'unknown')
    assert.equal(fixed.get('per-call-test').kind, 'perCall')
    assert.equal(fixed.get('tiered-test').kind, 'nikoExpression')
    assert.equal(fixed.get('tiered-test').groupRatio, 0.5)
    const svip = normalizePricing(table.rows, { groupRatio: table.groupRatio, quotaPerUnit: 500_000, currency: 'CNY', candidateGroups: ['GPT官key'] }).get('o4-mini')
    assert.equal(svip.input, 0.165); assert.equal(svip.output, 0.165); assert.equal(svip.cacheHit, 0.165); assert.equal(svip.cacheWrite, 0.165)
    assert.equal(normalizePricing([{ model_name: 'missing' }], { groupRatio: { default: 1 }, quotaPerUnit: 1, currency: 'CNY', candidateGroups: ['default'] }).get('missing').kind, 'unknown')
  })
  await test('one provider preserves one credential per Key and selects one shared protocol', async () => {
    const routeA = buildProviderRoute({ origin: mock.origin, apiKeyEnv: keyRef(11), modelIds: ['gpt-test'], label: 'dev' })
    const routeB = buildProviderRoute({ origin: mock.origin, apiKeyEnv: keyRef(12), modelIds: ['gpt-test'], label: 'general' })
    const response = buildProviderRoute({ origin: mock.origin, apiKeyEnv: keyRef(11), modelIds: ['gpt-test'], label: 'dev', protocol: 'openai-responses' })
    assert.equal(routeA.apiKeyEnv, 'NIKOAPI_API_KEY_11')
    assert.notEqual(routeA.apiKeyEnv, routeB.apiKeyEnv)
    assert.notEqual(routeA.displayName, routeB.displayName)
    assert.equal(routeA.baseURL, `${mock.origin}/v1`)
    assert.equal(response.api, 'openai-responses')
    assert.equal(keyRoute(11), 'nikoapi-11')
  })
  await test('Anthropic route defaults disable reasoning with false and preserve explicit capabilities', () => {
    const legacy = mergeState({ version: 4, selectedKeys: [{ id: 11 }], confirmed: [{
      keyId: 11, modelId: 'claude-test', protocols: ['anthropic-messages'],
      protocolIdentity: '["default",[],false]', ...modelCapabilities(),
    }] })
    const row = legacy.confirmed[0]
    const entries = [{ keyId: 11, modelIds: [row.modelId], models: [{ ...row, id: row.modelId }] }]
    const route = planRoutes([], entries, mock.origin).routes['nikoapi-11']
    assert.equal(route.api, 'anthropic-messages')
    assert.equal(route.baseURL, mock.origin, 'Anthropic SDK appends /v1 itself')
    assert.equal(route.models[0].reasoningEfforts, false, 'off-only maps are invalid in DSH; use false')
    assert.equal(row.reasoningEffortsDeclared, false, 'legacy normalized defaults are not server declarations')
    const explicit = buildProviderRoute({ origin: mock.origin, apiKeyEnv: keyRef(11),
      modelIds: ['claude-test'], protocol: 'anthropic-messages', models: [{
        id: 'claude-test', reasoningEffortsDeclared: true, reasoningEfforts: { off: null, high: 'vendor-high' },
      }] })
    assert.deepEqual(explicit.models[0].reasoningEfforts, { off: null, high: 'vendor-high' })
    explicit.models[0].reasoningEfforts = { off: null, low: 'user-low' }
    assert.equal(registrationStatus({ providers: { 'nikoapi-11': explicit } }, entries, mock.origin).registered, true,
      'user-adjusted capabilities do not trigger route rewrites')
    const disabled = buildProviderRoute({ origin: mock.origin, apiKeyEnv: keyRef(11),
      modelIds: ['claude-test'], protocol: 'anthropic-messages', models: [{
        id: 'claude-test', reasoningEffortsDeclared: true, reasoningEfforts: false,
      }] })
    assert.equal(disabled.models[0].reasoningEfforts, false)
  })
  await test('group protocol sets are shared across models and auto groups use their intersection', () => {
    const rows = [
      { model_name: 'gpt-x', enable_groups: ['mixed'], supported_endpoint_types: ['openai', 'openai-response'] },
      { model_name: 'claude-x', enable_groups: ['mixed'], supported_endpoint_types: ['anthropic', 'openai-response'] },
      { model_name: 'image', enable_groups: ['mixed'], supported_endpoint_types: ['image-generation'] },
      { model_name: 'ignored', enable_groups: ['unknown'], supported_endpoint_types: ['not-a-dsh-protocol'] },
      { model_name: 'a', enable_groups: ['a', 'mixed'], supported_endpoint_types: ['openai', 'openai-response'] },
      { model_name: 'b', enable_groups: ['b'], supported_endpoint_types: ['openai', 'anthropic'] },
    ]
    const groups = groupProtocolMap(rows, ['mixed', 'a', 'b', 'unknown'])
    assert.deepEqual(groups.get('mixed'), ['openai-completions', 'openai-responses', 'anthropic-messages'])
    const separateGroups = groupProtocolMap([
      { enable_groups: ['default', 'vip'], supported_endpoint_types: ['openai', 'openai-response'] },
      { enable_groups: ['default'], supported_endpoint_types: ['anthropic'] },
      { enable_groups: ['vip'], supported_endpoint_types: ['gemini'] },
    ], ['default', 'vip'])
    assert.deepEqual(separateGroups.get('default'), ['openai-completions', 'openai-responses', 'anthropic-messages'])
    assert.deepEqual(separateGroups.get('vip'), ['openai-completions', 'openai-responses', 'google-generative-ai'])
    assert.equal(groups.has('unknown'), false, 'unknown endpoint strings do not establish group support')
    const key = { group: 'mixed' }
    assert.deepEqual(modelProtocols({ supportedEndpoints: ['anthropic'] }, key, groups), groups.get('mixed'), 'same-group models share the group capability set')
    assert.deepEqual(modelProtocols({ supportedEndpoints: ['image-generation'] }, key, groups), ['openai-completions'], 'image-only models stay on the legacy route')
    assert.deepEqual(modelProtocols({ supportedEndpoints: ['openai'] }, { group: 'auto', autoGroups: ['a', 'b'] }, groups), ['openai-completions'], 'auto group protocols are intersected')
    const routes = routeEntries([{ keyId: 11, modelIds: ['gpt-x', 'claude-x'], models: [
      { id: 'gpt-x', protocols: groups.get('mixed') }, { id: 'claude-x', protocols: groups.get('mixed') },
    ] }])
    assert.deepEqual(routes.map(route => [route.providerId, route.protocol, ...route.modelIds]), [
      ['nikoapi-11', 'openai-responses', 'gpt-x', 'claude-x'],
    ])
    const gptOverride = routeEntries([{ keyId: 13, modelIds: ['gpt-6.2-astra'], models: [
      { id: 'gpt-6.2-astra', protocols: ['openai-completions'] },
    ] }])
    assert.equal(gptOverride[0].protocol, 'openai-responses', 'GPT uses Responses even when the site advertises only Chat')
    assert.equal(isGptModel({ id: 'openai/gpt-6.2-astra' }), true, 'provider-prefixed GPT IDs use the explicit GPT rule')
    assert.equal(isGptModel({ id: 'gpt-image-1', supportedEndpoints: ['image-generation'] }), false, 'image generation is not forced onto Responses')
    const nonGptRoute = routeEntries([{ keyId: 14, modelIds: ['claude-x'], models: [
      { id: 'claude-x', protocols: ['openai-completions'] },
    ] }])
    assert.equal(nonGptRoute[0].protocol, 'openai-completions', 'non-GPT models continue to follow advertised protocols')
    const singleProtocol = routeEntries([{ keyId: 12, modelIds: ['gpt-x', 'claude-x'], models: [
      { id: 'gpt-x', protocols: ['openai-responses'] }, { id: 'claude-x', protocols: ['anthropic-messages'] },
    ] }])
    assert.equal(singleProtocol[0].protocol, 'openai-responses', 'a confirmed GPT selects Responses on its Key’s single Provider')
    const plan = planRoutes([], [{ keyId: 11, modelIds: ['gpt-x', 'claude-x'], models: [
      { id: 'gpt-x', protocols: groups.get('mixed') }, { id: 'claude-x', protocols: groups.get('mixed') },
    ] }], mock.origin)
    assert.deepEqual(Object.keys(plan.routes), ['nikoapi-11'])
  })
  await test('route plans remove only previously owned ids, never prefix lookalikes', async () => {
    const plan = planRoutes(['nikoapi-11', 'nikoapi-12'], [{ keyId: 11, name: 'dev', modelIds: ['gpt-test'] }], mock.origin)
    assert.deepEqual(plan.removed, ['nikoapi-12'])
    assert.deepEqual(Object.keys(plan.routes), ['nikoapi-11'])
    assert.deepEqual(plan.routes['nikoapi-11'].models, [{ id: 'gpt-test', ...modelCapabilities() }])
    assert.deepEqual(planRoutes([], [], mock.origin).removed, [])
  })
  await test('settings namespace selection rejects ambiguity without guessing', async () => {
    assert.equal(findProvidersNamespace([{ settingsNs: 'llm', settingsPath: ['providers', 'x'] }]), 'llm')
    assert.equal(findProvidersNamespace([{ settingsNs: 'llm', settingsPath: ['models'] }]), null)
    assert.equal(findProvidersNamespace([{ settingsNs: 'a', settingsPath: ['providers'] }, { settingsNs: 'b', settingsPath: ['providers'] }]), null)
    assert.equal(findProvidersNamespace([{ settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'x'] }, { settingsNs: 'other', settingsPath: ['providers', 'x'] }]), 'llm-pi-ai')
  })
  await test('route readback checks key, protocol, endpoint and exact model set', async () => {
    const entries = [{ keyId: 11, modelIds: ['gpt-test'] }]
    const section = { providers: { [keyRoute(11)]: buildProviderRoute({ origin: mock.origin, apiKeyEnv: keyRef(11), modelIds: ['gpt-test'], protocol: 'openai-responses' }) } }
    assert.equal(registrationStatus(section, entries, mock.origin).registered, true)
    assert.equal(registrationStatus({ providers: { ...section.providers, 'nikoapi-11': { ...section.providers['nikoapi-11'], apiKeyEnv: keyRef(12) } } }, entries, mock.origin).registered, false)
    assert.equal(registrationStatus({ providers: {} }, entries, mock.origin).missing[0], keyRoute(11))
  })
  await test('legacy balance cleanup treats zero matches as already removed', async () => {
    const result = planUnbind({ customBalances: [{ label: 'Other' }], priceOverrides: {}, prices: { custom: {} } }, { legacyBalance: true, ownedPriceKeys: [] })
    assert.equal(result.legacyBalanceAmbiguous, false)
    assert.deepEqual(result.patch.customBalances, [{ label: 'Other' }])
  })
  await test('cost meter preserves foreign entries and exact ownership', async () => {
    const current = { customBalances: [{ label: 'NikoAPI', request: { url: `${mock.origin}/api/usage/token/`, headers: { Authorization: 'Bearer {{OTHER}}' } } }, { label: 'Other' }],
      priceOverrides: { 'openai:gpt-x': '__custom__' }, prices: { custom: { 'openai:gpt-x': { currency: 'USD', cacheHit: 0, cacheMiss: 1, output: 2 } } } }
    const model = { provider: 'nikoapi-11', id: 'gpt-test', price: { kind: 'perMillion', currency: 'CNY', input: 1, output: 2, cacheHit: 0.1 } }
    const first = planBinding(current, { origin: mock.origin, currency: 'CNY', quotaPerUnit: 500000, refreshMinutes: 15, credentialVar: keyRef(11), models: [model] })
    assert.equal(first.ok, true)
    assert.equal(first.patch.customBalances.length, 3, 'a same-label foreign balance is not claimed or replaced')
    assert.equal(first.patch.priceOverrides['openai:gpt-x'], '__custom__')
    assert.equal(first.patch.priceOverrides['nikoapi-11:gpt-test'], '__custom__')
    const unbound = planUnbind(first.patch, { ownedPriceKeys: ['nikoapi-11:gpt-test'], balance: first.summary.balance })
    assert.equal(unbound.patch.customBalances.length, 2)
    assert.ok(Object.hasOwn(unbound.patch.priceOverrides, 'openai:gpt-x'))
    const full = planBinding({ customBalances: Array.from({ length: 8 }, (_, i) => ({ label: `L${i}` })) }, { origin: mock.origin, currency: 'CNY', quotaPerUnit: 1, refreshMinutes: 15, models: [] })
    assert.equal(full.ok, false)
  })
  await test('dynamic Niko expression snapshots stay in cost-meter provider prices and unbind by ownership', async () => {
    const expression = 'len < 272000 ? tier("short", p * 5 + c * 30 + cr * 0.5 + cc * 6.25) : tier("long", p * 10 + c * 45 + cr * 1 + cc * 12.5)'
    const current = { customBalances: [], priceOverrides: {}, prices: {
      custom: {}, providers: { openai: { displayName: 'OpenAI', models: { 'gpt-x': { cacheHit: 0, cacheMiss: 1, output: 2 } } } },
    } }
    const plan = planPriceBinding(current, { origin: mock.origin, currency: 'CNY', quotaPerUnit: 500000, refreshMinutes: 15,
      models: [{ provider: 'nikoapi-11', id: 'gpt-test', price: { kind: 'nikoExpression', expression, groupRatio: 0.5, adapterSupported: true } }] })
    const saved = plan.patch.prices.providers['nikoapi-11'].models['gpt-test']
    assert.equal(saved.calculator.adapter, 'nikoapi-expression-v1')
    const rate = JSON.parse(saved.calculator.snapshot)
    assert.equal(rate.billingExpr, expression)
    assert.equal(rate.billingQuotaPerUnit, 500000)
    assert.equal(rate.billingGroupRatio, 0.5)
    assert.equal(Object.hasOwn(plan.patch, 'customBalances'), false)
    assert.equal(plan.summary.dynamic.length, 1)
    assert.equal(plan.patch.prices.providers.openai, undefined, 'unmodified provider tables are not replaced by the patch')
    const merged = { ...plan.patch, prices: { ...current.prices, ...plan.patch.prices,
      providers: { ...current.prices.providers, ...plan.patch.prices.providers } } }
    const unbound = planPriceUnbind(merged, { ownedPriceKeys: ['nikoapi-11:gpt-test'], ownedPriceSnapshots: plan.summary.ownedPriceSnapshots })
    assert.equal(unbound.patch.prices.providers['nikoapi-11'].models['gpt-test'], undefined)
    assert.equal(unbound.patch.prices.providers.openai, undefined, 'unbinding leaves other provider tables untouched')
  })
  await test('unsupported Niko expression remains explicitly unpriced instead of matching the official catalog', async () => {
    const plan = planPriceBinding({ customBalances: [], priceOverrides: {}, prices: { custom: {} } }, { origin: mock.origin, currency: 'CNY', quotaPerUnit: 500000,
      models: [{ provider: 'nikoapi-11', id: 'video', price: { kind: 'unknown', note: 'usage field unavailable' } }] })
    assert.equal(plan.patch.prices.providers['nikoapi-11'].models.video.unpriced, true)
    assert.equal(plan.patch.priceOverrides['nikoapi-11:video'], undefined)
    assert.equal(plan.summary.unpriced.length, 1)
  })
  await test('legacy state migrates one credential owner and exact route id', async () => {
    const migrated = mergeState({ version: 1, selectedKeyId: 11, selectedKeyName: 'dev', confirmedModels: [{ id: 'gpt-test' }], registration: { lastStatus: 'registered' } })
    assert.equal(migrated.legacyKeyId, 11)
    assert.deepEqual(migrated.selectedKeys.map(row => row.id), [11])
    assert.deepEqual(migrated.confirmed.map(row => [row.keyId, row.modelId]), [[11, 'gpt-test']])
    assert.deepEqual(migrated.registration.routes, ['nikoapi'])
    assert.deepEqual(mergeState({ version: 2, selectedKeys: [{ id: 11 }, { id: 12 }], legacyKeyId: 11 }).selectedKeys.map(row => row.id), [11, 12])
    const v3 = mergeState({ version: 3, selectedKeys: [{ id: 11 }], confirmed: [{ keyId: 11, modelId: 'gpt-test', protocols: ['anthropic-messages'], supportedEndpoints: ['anthropic'] }], registration: { routes: ['nikoapi-11'] } })
    assert.deepEqual(v3.confirmed[0].protocols, ['openai-completions'], 'legacy state keeps its established completions route')
    assert.deepEqual(v3.registration.routes, ['nikoapi-11'])
    const v4 = mergeState({ version: 4, selectedKeys: [{ id: 11 }], confirmed: [{ keyId: 11, modelId: 'claude', protocols: ['anthropic-messages'], supportedEndpoints: ['anthropic'], protocolIdentity: '["default",[],false]' }], protocolGroups: { default: ['anthropic-messages'], ignored: ['bogus'] }, registration: { routes: ['nikoapi-11', 'nikoapi-11-anthropic'] } })
    assert.deepEqual(v4.confirmed[0].protocols, ['anthropic-messages'])
    assert.deepEqual(v4.protocolGroups, { default: ['anthropic-messages'] })
    assert.deepEqual(v4.registration.routes, ['nikoapi-11', 'nikoapi-11-anthropic'], 'saved split route IDs remain owned so migration can clean them')
    const migratedRoutes = planRoutes(v4.registration.routes, [{ keyId: 11, modelIds: ['claude'], models: [{ id: 'claude', protocols: ['anthropic-messages'] }] }], mock.origin)
    assert.deepEqual(Object.keys(migratedRoutes.routes), ['nikoapi-11'])
    assert.deepEqual(migratedRoutes.removed, ['nikoapi-11-anthropic'])
  })
  await test('state migration retains site-scoped image and video catalogues without persisting secrets or reference bytes', async () => {
    const safe = mergeState({ version: 5, baseUrl: 'https://nikoapi.xyz', image: { keyId: 11, model: 'image-a', catalogues: [
      { site: 'https://nikoapi.xyz', keyId: 11, model: 'image-a', at: '2026-12-02T00:00:00Z', models: [{ id: 'image-a', name: 'Image A', billing: 'per-call', perCall: 0.02 }] },
    ] }, video: { keyId: 12, model: 'veo-a', catalogues: [
      { site: 'https://nikoapi.xyz', keyId: 12, model: 'veo-a', at: '2026-12-02T00:00:01Z', models: [{ id: 'veo-a', name: 'Veo A', price: null, priceLabel: '¥0.60/次', priceDetail: '720p：¥0.60/次' }] },
    ], tasks: [{ id: 'local-task', upstreamId: 'upstream-task', site: 'https://nikoapi.xyz', keyId: 12, model: 'veo-a', prompt: 'safe prompt', status: 'queued', submittedAt: '2026-12-02T00:00:00Z', completedAt: null, elapsedMs: null, nextPollAt: '2026-12-02T00:00:15Z', monitorAttempts: 2, estimatedCost: { known: true, label: '约 ¥0.60', detail: '¥0.60/次 × 1 次' }, actualCost: null, apiKey: 'secret', referenceImages: ['data:image/jpeg;base64,secret'], params: { aspect: 'landscape', seconds: 8, resolution: '720p', referencesCount: 1, referenceMode: 'references' } }] } })
    assert.equal(safe.baseUrl, 'https://nikoapi.xyz')
    assert.equal(safe.image.catalogues[0].models[0].perCall, 0.02)
    assert.equal(safe.video.catalogues[0].models[0].id, 'veo-a')
    assert.equal(safe.video.catalogues[0].models[0].priceLabel, '¥0.60/次')
    assert.equal(safe.video.catalogues[0].models[0].priceDetail, '720p：¥0.60/次')
    assert.equal(safe.video.tasks[0].upstreamId, 'upstream-task')
    assert.equal(safe.video.tasks[0].params.referenceMode, 'references')
    assert.equal(safe.video.tasks[0].estimatedCost.label, '约 ¥0.60')
    assert.equal(safe.video.tasks[0].nextPollAt, '2026-12-02T00:00:15Z')
    assert.equal(safe.video.tasks[0].monitorAttempts, 2)
    assert.equal(Object.hasOwn(safe.video.tasks[0], 'apiKey'), false)
    assert.equal(Object.hasOwn(safe.video.tasks[0], 'referenceImages'), false)
    assert.equal(JSON.stringify(safe).includes('data:image/jpeg'), false)
    assert.equal(JSON.stringify(safe).includes('secret'), false)
  })
  await test('state roundtrip serializes concurrent writes without losing latest state', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'nikoapi-state-'))
    const file = join(dir, 'state.json')
    try {
      await Promise.all(Array.from({ length: 20 }, (_, index) => writeState({ ...emptyState(), lastSyncedAt: String(index) }, file)))
      const stored = JSON.parse(await readFile(file, 'utf8'))
      assert.equal(stored.lastSyncedAt, '19')
      assert.equal((await readState(file)).version, 5)
      await writeState({ selectedKeys: [{ id: 11, name: 'dev', group: 'auto', autoGroups: ['default'], crossGroupRetry: true }] }, file)
      const restored = await readState(file)
      assert.deepEqual(restored.selectedKeys[0].autoGroups, ['default'])
      assert.equal(restored.selectedKeys[0].crossGroupRetry, true)
      await import('node:fs/promises').then(fs => fs.writeFile(file, '{broken', 'utf8'))
      await assert.rejects(readState(file), /not valid JSON/)
      assert.equal(await readFile(file, 'utf8'), '{broken')
    } finally { await rm(dir, { recursive: true, force: true }) }
  })
  await test('host flow keeps selected Keys isolated and safely clears all registered routes', async () => {
    const host = await startMockHost(mock.origin)
    try {
      let result = await host.call('connect', { managementToken: PAT_FULL })
      assert.equal(result.body.ok, true, JSON.stringify(result.body))
      const metadata = await host.call('listKeys')
      assert.deepEqual(metadata.body.data.keys.map(key => key.id), [11, 12, 13])
      result = await host.call('selectKeys', { keys: [{ id: 11 }, { id: 12 }, { id: 13 }] })
      assert.equal(result.body.ok, true, JSON.stringify(result.body))
      assert.equal(result.body.data.connection.keys.length, 3)
      assert.equal(host.secrets.get('NIKOAPI_API_KEY_11'), MODEL_KEY)
      assert.equal(host.secrets.get('NIKOAPI_API_KEY_12'), SECOND_MODEL_KEY)
      assert.notEqual(host.secrets.get('NIKOAPI_API_KEY_11'), host.secrets.get('NIKOAPI_API_KEY_12'))
      const preview = await host.call('previewModels', { force: true })
      assert.equal(preview.body.data.keys.find(key => key.id === 12).models.some(model => model.modelId === 'gemini-test'), true)
      const confirmed = await host.call('confirmModels', { selections: [
        { keyId: 11, modelIds: ['gpt-test', 'claude-test'] }, { keyId: 12, modelIds: ['gpt-test', 'gemini-test'] }, { keyId: 13, modelIds: [] },
      ] })
      assert.equal(confirmed.body.ok, true)
      assert.equal(confirmed.body.data.registration.registered, true, JSON.stringify(confirmed.body.data.registration))
      const confirmedForKey11 = [{ id: 'gpt-test', ...modelCapabilities() }, { id: 'claude-test', ...modelCapabilities() }]
      assert.deepEqual(host.providers['nikoapi-11'].models, confirmedForKey11)
      assert.equal(host.providers['nikoapi-11'].api, 'openai-responses', 'one Key selects one common protocol')
      assert.equal(host.providers['nikoapi-11-responses'], undefined)
      assert.equal(host.providers['nikoapi-11-anthropic'], undefined)
      assert(host.calculators.has('nikoapi-11:gpt-test'), 'gpt calculator follows the single Key route')
      assert(host.calculators.has('nikoapi-11:claude-test'), 'Claude calculator follows the single Key route')
      assert.equal(host.quote('nikoapi-11', 'gpt-test', { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 })?.currency, 'CNY')
      assert.equal(host.quote('nikoapi-11', 'claude-test', { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 })?.currency, 'CNY')
      const automatic = [{ id: 'gpt-test', ...modelCapabilities() }, { id: 'gemini-test', ...modelCapabilities() }]
      assert.deepEqual(host.providers['nikoapi-12'].models, automatic)
      assert.equal(host.providers['nikoapi-12'].api, 'openai-responses')
      assert.equal(host.providers['nikoapi-12-responses'], undefined)
      assert.equal(host.providers['nikoapi-12-gemini'], undefined, 'automatic groups still produce one common route')
      assert.equal(host.providers['nikoapi-11'].apiKeyEnv, 'NIKOAPI_API_KEY_11')
      assert.equal(host.providers['nikoapi-12'].apiKeyEnv, 'NIKOAPI_API_KEY_12')
      await host.call('setGroup', { keyId: 12, group: 'vip' })
      await host.call('previewModels') // wait behind the scheduled group-specific refresh
      assert.deepEqual(host.providers['nikoapi-12'].models.map(row => row.id), ['gpt-test', 'gemini-test'], 'group changes preserve explicit choices')
      assert.equal(host.providers['nikoapi-12'].api, 'openai-responses', 'the group still has one selected protocol')
      assert.equal(host.providers['nikoapi-12-gemini'], undefined)
      assert(host.calculators.has('nikoapi-12:gemini-test'), 'Gemini calculator follows the single Key route')
      assert.equal(host.quote('nikoapi-12', 'gemini-test', { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0, reasoning: 0 })?.currency, 'CNY')
      assert.equal(host.providers.openai.displayName, 'OpenAI', 'foreign providers stay intact')
      const cleared = await host.call('selectKeys', { keys: [] })
      assert.equal(cleared.body.ok, true)
      assert.equal(host.providers['nikoapi-11'], undefined)
      assert.equal(host.providers['nikoapi-13'], undefined)
      assert.equal(host.providers['nikoapi-11-responses'], undefined)
      assert.equal(host.providers['nikoapi-11-anthropic'], undefined)
      assert.equal(host.providers['nikoapi-12-responses'], undefined)
      assert.equal(host.providers['nikoapi-12-gemini'], undefined)
      assert.equal(host.providers.openai.displayName, 'OpenAI', 'foreign providers stay intact')
      assert.equal(await host.secrets.has('NIKOAPI_API_KEY_11'), true, 'clearing selection retains the cached Key credential')
      assert.equal([...host.calculators.keys()].some(route => route.startsWith('nikoapi-11:')), false)
      assert.equal([...host.calculators.keys()].some(route => route.startsWith('nikoapi-12:')), false)
    } finally { await host.close() }
  })

  await test('activation consolidates only recorded protocol-suffix routes per Key', async () => {
    const selectedKey = { id: 11, name: 'dev', group: 'default', autoGroups: null, crossGroupRetry: false, status: 'enabled' }
    const previousRoutes = ['nikoapi-11', 'nikoapi-11-responses', 'nikoapi-11-anthropic', 'nikoapi-11-gemini']
    const oldRoute = (id, api) => ({ displayName: id, apiKeyEnv: keyRef(11), api, baseURL: `${mock.origin}/v1`, models: [{ id: 'gpt-test', ...modelCapabilities() }] })
    const providers = {
      openai: { displayName: 'OpenAI', apiKeyEnv: 'OPENAI_API_KEY', api: 'openai-completions', baseURL: 'https://api.openai.com/v1', models: [{ id: 'gpt-x' }] },
      'nikoapi-11': oldRoute('nikoapi-11', 'openai-completions'),
      'nikoapi-11-responses': oldRoute('nikoapi-11-responses', 'openai-responses'),
      'nikoapi-11-anthropic': oldRoute('nikoapi-11-anthropic', 'anthropic-messages'),
      'nikoapi-11-gemini': oldRoute('nikoapi-11-gemini', 'google-generative-ai'),
      'nikoapi-99-anthropic': oldRoute('nikoapi-99-anthropic', 'anthropic-messages'),
    }
    const host = await startMockHost(mock.origin, {
      ...emptyState(),
      selectedKeys: [selectedKey],
      confirmed: [{ keyId: 11, modelId: 'gpt-test', name: 'gpt-test', supportedEndpoints: ['openai', 'openai-response', 'anthropic'],
        protocols: ['openai-completions', 'openai-responses', 'anthropic-messages'], protocolIdentity: '["default",[],false]' }],
      registration: { routes: previousRoutes, ns: 'llm-pi-ai', lastStatus: 'registered' },
    }, { providers, secrets: [[keyRef(11), MODEL_KEY]] })
    try {
      const result = await host.call('registerModels')
      assert.equal(result.body.ok, true, JSON.stringify(result.body))
      assert.deepEqual(Object.keys(host.providers).filter(id => id.startsWith('nikoapi-')).sort(), ['nikoapi-11', 'nikoapi-99-anthropic'])
      assert.equal(host.providers['nikoapi-11'].api, 'openai-responses', 'one Key takes the preferred supported group protocol')
      assert.equal(host.providers['nikoapi-99-anthropic'].api, 'anthropic-messages', 'a prefix lookalike not in ownership state is preserved')
      const stored = await host.readState()
      assert.deepEqual(stored.registration.routes, ['nikoapi-11'], 'only the one current route remains owned')
    } finally { await host.close() }
  })

  const confirmedGpt = () => ({ keyId: 11, modelId: 'gpt-test', name: 'gpt-test',
    supportedEndpoints: ['openai'], protocols: ['openai-completions'], protocolIdentity: '["default",[],false]' })
  const boundKey = { id: 11, name: 'dev', group: 'default', autoGroups: null, crossGroupRetry: false, status: 'enabled' }

  await test('a fresh cost-meter receives the NikoAPI account balance query once', async () => {
    const host = await startMockHost(mock.origin, { ...emptyState(), selectedKeys: [boundKey], confirmed: [confirmedGpt()] }, {
      meterConfig: { billionContextEnabled: false, customBalances: [{ label: 'Other wallet', request: { url: 'https://other.example/balance' } }],
        priceOverrides: {}, prices: { custom: {}, providers: {} } },
    })
    try {
      await host.call('describe')
      assert.equal(await host.waitFor(() => host.meterConfig.customBalances.some(row => row.label === BALANCE_LABEL)), true, 'the balance entry was never created')
      const entry = host.meterConfig.customBalances.find(row => row.label === BALANCE_LABEL)
      assert.equal(entry.request.url, `${mock.origin}/api/user/self`)
      const credentialVar = host.meterConfig.customBalances.find(row => row.label === BALANCE_LABEL).request.headers.Authorization.match(/^Bearer \{\{([A-Za-z0-9_]+)\}\}$/)?.[1]
      assert.equal(credentialVar, 'NIKOAPI_MANAGEMENT_TOKEN')
      assert.equal(entry.request.headers.Authorization, `Bearer {{${credentialVar}}}`)
      assert.equal(entry.unit, 'CNY')
      assert.equal(entry.convertToDisplayCurrency, false)
      assert.deepEqual(entry.extract.remaining, { op: 'divide', path: 'data.quota', by: 500_000 })
      assert.equal(host.meterConfig.customBalances[0].label, 'Other wallet', 'foreign balances are neither removed nor reordered')
      await host.flush()
      assert.equal(host.stats.configUpdates, 1, 'the entry is written once, not on every refresh')
      const stored = await host.readState()
      assert.deepEqual(stored.costBinding.balance, { url: `${mock.origin}/api/user/self`, credentialVar })
    } finally { await host.close() }
  })

  await test('an existing NikoAPI balance entry is reused instead of duplicated', async () => {
    const legacy = [{ label: BALANCE_LABEL, request: { url: `${mock.origin}/api/usage/token/`, method: 'GET', headers: { Authorization: 'Bearer {{OLD_TOKEN}}' } } }]
    const host = await startMockHost(mock.origin, { ...emptyState(), selectedKeys: [boundKey], confirmed: [confirmedGpt()] }, { customBalances: legacy })
    try {
      await host.call('describe')
      assert.equal(await host.waitFor(() => host.stats.localStateReads > 0), true, 'cost-meter state was never read')
      await host.flush()
      assert.deepEqual(host.meterConfig.customBalances, legacy, 'a user-entry is never rewritten')
      assert.equal(host.stats.configUpdates, 0)
      const stored = await host.readState()
      assert.equal(stored.costBinding.balance, null, 'a reused entry is not claimed as ours')
    } finally { await host.close() }
  })

  await test('a user-made account balance template is reused without ownership', async () => {
    const template = [{ label: BALANCE_LABEL, enabled: true, display: 'both', refreshMinutes: 30, unit: 'CNY', convertToDisplayCurrency: false,
      request: { url: `${mock.origin}/api/user/self`, method: 'GET', headers: { Authorization: 'Bearer {{MY_TOKEN}}' } },
      extract: { remaining: { op: 'divide', path: 'data.quota', by: 500_000 }, maxBudget: 200, spend: 'info.spend' } }]
    const host = await startMockHost(mock.origin, { ...emptyState(), selectedKeys: [boundKey], confirmed: [confirmedGpt()] }, { customBalances: template })
    try {
      await host.call('describe')
      assert.equal(await host.waitFor(() => host.stats.localStateReads > 0), true)
      await host.flush()
      assert.deepEqual(host.meterConfig.customBalances, template, 'the working template keeps its own interval and credential')
      assert.equal(host.stats.configUpdates, 0)
    } finally { await host.close() }
  })

  await test('balance binding updates only its owned credential reference and preserves user settings', async () => {
    const first = planBalanceBinding({ customBalances: [], priceOverrides: {}, prices: { custom: {} } },
      { origin: mock.origin, refreshMinutes: 15, credentialVar: 'NIKOAPI_MANAGEMENT_TOKEN' })
    const original = { ...first.patch.customBalances[0], refreshMinutes: 37, display: 'remaining', customMarker: 'keep' }
    const second = planBalanceBinding({ customBalances: [original] },
      { origin: mock.origin, ownedBalance: first.balance, credentialVar: 'NIKOAPI_MANAGEMENT_TOKEN_NEW' })
    assert.equal(second.changed, true)
    assert.equal(second.patch.customBalances[0].request.headers.Authorization, 'Bearer {{NIKOAPI_MANAGEMENT_TOKEN_NEW}}')
    assert.equal(second.patch.customBalances[0].refreshMinutes, 37)
    assert.equal(second.patch.customBalances[0].display, 'remaining')
    assert.equal(second.patch.customBalances[0].customMarker, 'keep')
    const unchanged = planBalanceBinding({ customBalances: second.patch.customBalances },
      { origin: mock.origin, ownedBalance: second.balance, credentialVar: 'NIKOAPI_MANAGEMENT_TOKEN_NEW' })
    assert.equal(unchanged.changed, false)
  })

  await test('balance planning never touches prices', async () => {
    const plan = planBalanceBinding({ customBalances: [], priceOverrides: {}, prices: { custom: {} } }, { origin: mock.origin, refreshMinutes: 15 })
    assert.equal(plan.ok, true)
    assert.deepEqual(Object.keys(plan.patch), ['customBalances'])
    assert.equal(plan.created, true)
    assert.equal(plan.patch.customBalances[0].label, BALANCE_LABEL)
    const reused = planBalanceBinding({ customBalances: plan.patch.customBalances }, { origin: mock.origin, ownedBalance: plan.balance })
    assert.equal(reused.changed, false, 'our own entry is reused when the origin is unchanged')
    const full = planBalanceBinding({ customBalances: Array.from({ length: 8 }, (_, i) => ({ label: `L${i}` })) }, { origin: mock.origin })
    assert.equal(full.ok, false)
    assert.equal(planBalanceBinding({ customBalances: [] }, { origin: 'not a url' }).ok, false)
  })

  await test('billion-context assistance is switched off once cost-meter is detected', async () => {
    const selectedKey = { id: 11, name: 'dev', group: 'default', autoGroups: null, crossGroupRetry: false, status: 'enabled' }
    const host = await startMockHost(mock.origin, { ...emptyState(), selectedKeys: [selectedKey], confirmed: [{ keyId: 11, modelId: 'gpt-test', name: 'gpt-test',
      supportedEndpoints: ['openai'], protocols: ['openai-completions'], protocolIdentity: '["default",[],false]' }] }, {
      meterConfig: { billionContextEnabled: true, customBalances: [], priceOverrides: {}, prices: { custom: {}, providers: {} } },
    })
    try {
      await host.call('describe')
      assert.equal(await host.waitFor(() => host.stats.configUpdates > 0), true, 'cost-meter config was never updated')
      assert.deepEqual(host.stats.configPatches[0], { billionContextEnabled: false })
      assert.equal(host.meterConfig.billionContextEnabled, false)
      await host.flush()
      assert.equal(host.stats.configUpdates, 2, 'the switch and the balance entry are each written once per activation')
      assert.deepEqual(host.stats.configPatches.map(patch => Object.keys(patch)), [['billionContextEnabled'], ['customBalances']])
    } finally { await host.close() }
  })

  await test('billion-context already disabled is left untouched', async () => {
    const selectedKey = { id: 11, name: 'dev', group: 'default', autoGroups: null, crossGroupRetry: false, status: 'enabled' }
    const host = await startMockHost(mock.origin, { ...emptyState(), selectedKeys: [selectedKey], confirmed: [{ keyId: 11, modelId: 'gpt-test', name: 'gpt-test',
      supportedEndpoints: ['openai'], protocols: ['openai-completions'], protocolIdentity: '["default",[],false]' }] }, {
      meterConfig: { billionContextEnabled: false, customBalances: [], priceOverrides: {}, prices: { custom: {}, providers: {} } },
    })
    try {
      await host.call('describe')
      assert.equal(await host.waitFor(() => host.stats.localStateReads > 0), true, 'cost-meter state was never read')
      await host.flush()
      assert.equal(host.meterConfig.billionContextEnabled, false)
      assert.equal(host.stats.configPatches.some(patch => Object.hasOwn(patch, 'billionContextEnabled')), false, 'an already disabled switch is never rewritten')
      assert.equal(host.stats.configUpdates, 1, 'only the balance entry is written once')
    } finally { await host.close() }
  })

  await test('stale legacy balance link does not block Key listing', async () => {
    const legacy = {
      version: 2,
      selectedKeyId: 11,
      selectedKeyName: 'legacy dev',
      confirmedModels: [{ id: 'gpt-test', name: 'gpt-test' }],
      costBinding: { enabled: true, refreshMinutes: 15, ownedPriceKeys: [], boundAt: '2026-11-17T00:00:00.000Z', lastStatus: 'bound', lastMessage: '' },
      registration: { routes: [], ns: '', at: null, lastStatus: 'unregistered', lastMessage: '' },
    }
    const host = await startMockHost(mock.origin, legacy)
    try {
      const response = await host.call('connect', { managementToken: PAT_FULL })
      assert.equal(response.body.ok, true, JSON.stringify(response.body))
      assert.deepEqual(response.body.data.keys.map(key => key.id), [11, 12, 13])
      const status = await host.call('describe')
      assert.equal(status.body.data.cost.enabled, true)
      assert.equal(status.body.data.cost.automatic, true)
      assert.equal(status.body.data.cost.registeredCount, 0, 'missing legacy credentials cannot create a calculator')
      assert.deepEqual(host.meterConfig.customBalances.map(entry => entry.label), ['Another plugin', BALANCE_LABEL], 'the foreign entry is kept and only the missing account query is added')
    } finally { await host.close() }
  })

  await test('duplicate legacy balance candidates do not block Key listing or get deleted', async () => {
    const legacy = {
      version: 2, selectedKeyId: 11, selectedKeyName: 'legacy dev', confirmedModels: [],
      costBinding: { enabled: true, refreshMinutes: 15, ownedPriceKeys: [], boundAt: null, lastStatus: 'bound', lastMessage: '' },
      registration: { routes: [], ns: '', at: null, lastStatus: 'unregistered', lastMessage: '' },
    }
    const balances = [
      { label: 'NikoAPI', request: { url: `${mock.origin}/api/usage/token/`, headers: { Authorization: 'Bearer {{OLD}}' } } },
      { label: 'NikoAPI', request: { url: `${mock.origin}/api/usage/token/`, headers: { Authorization: 'Bearer {{OLDER}}' } } },
    ]
    const host = await startMockHost(mock.origin, legacy, { customBalances: balances })
    try {
      const response = await host.call('connect', { managementToken: PAT_FULL })
      assert.equal(response.body.ok, true, JSON.stringify(response.body))
      assert.deepEqual(response.body.data.keys.map(key => key.id), [11, 12, 13])
      assert.equal((await host.call('describe')).body.data.cost.automatic, true)
      assert.deepEqual(host.meterConfig.customBalances, balances)
    } finally { await host.close() }
  })

  const directoryKeys = [
    { id: 11, name: 'dev', group: 'default', status: 'enabled' },
    { id: 12, name: 'prod', group: 'vip', status: 'enabled' },
  ]
  const keyDirectory = { keys: directoryKeys, total: 2, complete: true, autoGroups: [], autoGroupLimit: null, groups: [], groupDescriptions: false,
    at: '2026-11-30T00:00:00.000Z' }

  await test('pricing and per-Key model lists are reused briefly and force refresh bypasses both caches', async () => {
    const originalModels = structuredClone(mock.models.get(MODEL_KEY))
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY]] })
    try {
      const pricingBefore = mock.requests.get('/api/pricing') ?? 0
      const directoryBefore = mock.requests.get('/api/token/') ?? 0
      const statusBefore = mock.requests.get('/api/status') ?? 0
      await host.call('listKeys')
      await host.call('listKeys')
      assert.equal((mock.requests.get('/api/pricing') ?? 0) - pricingBefore, 1, 'the same site/PAT price table is reused')
      assert.equal((mock.requests.get('/api/token/') ?? 0) - directoryBefore, 1, 'the Key directory is reused inside its TTL')
      assert.equal((mock.requests.get('/api/status') ?? 0) - statusBefore, 1, 'site status is reused inside its TTL')
      await host.call('listKeys', { force: true })
      assert.equal((mock.requests.get('/api/token/') ?? 0) - directoryBefore, 2, 'force refresh bypasses the directory cache')
      assert.equal((mock.requests.get('/api/status') ?? 0) - statusBefore, 1, 'directory refresh does not need to refetch stable site status')

      const modelsBefore = mock.requests.get('/v1/models') ?? 0
      const first = await host.call('previewModels', { force: true })
      assert.equal(first.body.ok, true, JSON.stringify(first.body))
      assert.equal((mock.requests.get('/v1/models') ?? 0) - modelsBefore, 1)
      await host.call('unregisterModels')
      const reused = await host.call('previewModels')
      assert.equal(reused.body.ok, true, JSON.stringify(reused.body))
      assert.equal((mock.requests.get('/v1/models') ?? 0) - modelsBefore, 1, 'a recent Key model list is reused after preview invalidation')

      mock.setModels(MODEL_KEY, [originalModels[0]])
      const forced = await host.call('previewModels', { force: true })
      assert.equal(forced.body.ok, true, JSON.stringify(forced.body))
      assert.equal((mock.requests.get('/v1/models') ?? 0) - modelsBefore, 2, 'force refresh bypasses the model cache')
      assert.deepEqual(forced.body.data.keys[0].models.map(row => row.modelId), ['gpt-test'])
      assert.ok((mock.requests.get('/api/pricing') ?? 0) - pricingBefore >= 2, 'force refresh also bypasses the account pricing cache')
    } finally {
      await host.close()
      mock.setModels(MODEL_KEY, originalModels)
    }
  })

  const testKeyClock = () => {
    let at = 0
    const waits = []
    return { now: () => at, waits, wait: async ms => { waits.push(ms); at += ms } }
  }

  await test('light model preview loads only models and a later full preview still loads pricing and usage', async () => {
    const site = await startMockNiko()
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory }
    const host = await startMockHost(site.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY]], costMeterAvailable: false })
    try {
      const light = await host.call('previewModels', { modelsOnly: true })
      assert.equal(light.body.ok, true, JSON.stringify(light.body))
      assert.deepEqual([...site.requests], [['/v1/models', 1]], 'a cold light preview makes only the model request')
      assert.equal(light.body.data.keys[0].usage, null)

      const full = await host.call('previewModels')
      assert.equal(full.body.ok, true, JSON.stringify(full.body))
      assert.equal(site.requests.get('/v1/models'), 1, 'the full preview reuses the fresh model list')
      assert.equal(site.requests.get('/api/pricing'), 1, 'the full preview still loads account pricing')
      assert.equal(site.requests.get('/api/usage/token/'), 1, 'the full preview still loads Key usage')
      assert.ok(full.body.data.keys[0].usage)
    } finally { await Promise.all([host.close(), site.close()]) }
  })

  await test('Key confirmation reuses the fresh directory and unchanged per-Key models', async () => {
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY], ['NIKOAPI_API_KEY_12', SECOND_MODEL_KEY]] })
    try {
      await host.call('listKeys', { force: true })
      const listBefore = mock.requests.get('/api/token/') ?? 0
      const groupsBefore = mock.requests.get('/api/token/auto-groups') ?? 0
      const modelsBefore = mock.requests.get('/v1/models') ?? 0
      const usageBefore = mock.requests.get('/api/usage/token/') ?? 0
      await host.call('previewModels', { force: true })
      const modelsWarm = mock.requests.get('/v1/models') ?? 0
      const usageWarm = mock.requests.get('/api/usage/token/') ?? 0
      const pricingWarm = mock.requests.get('/api/pricing') ?? 0
      const statusWarm = mock.requests.get('/api/status') ?? 0
      assert.equal(modelsWarm - modelsBefore, 1, 'initial preview loads the already selected Key')
      assert.equal(usageWarm - usageBefore, 1, 'initial preview loads its usage once')

      const savedRevealBefore = mock.requests.get('/api/token/11/key') ?? 0
      const saved = await host.call('selectKeys', { keys: [{ id: 11 }] })
      assert.equal(saved.body.ok, true, JSON.stringify(saved.body))
      assert.equal((mock.requests.get('/api/token/') ?? 0) - listBefore, 0, 'confirming a saved Key reuses the fresh directory')
      assert.equal((mock.requests.get('/api/token/11/key') ?? 0) - savedRevealBefore, 0, 'a saved Key secret is not read again')

      const revealBefore = mock.requests.get('/api/token/12/key') ?? 0
      const selected = await host.call('selectKeys', { keys: [{ id: 11 }, { id: 12 }] })
      assert.equal(selected.body.ok, true, JSON.stringify(selected.body))
      assert.equal((mock.requests.get('/api/token/') ?? 0) - listBefore, 0, 'adding a new Key reuses the directory refreshed seconds ago')
      assert.equal((mock.requests.get('/api/token/auto-groups') ?? 0) - groupsBefore, 0, 'confirmation does not load auto groups')
      assert.equal((mock.requests.get('/api/token/12/key') ?? 0) - revealBefore, 0, 'a Key with an already-cached secret is reused without revealing again')
      const preview = await host.call('previewModels')
      assert.equal(preview.body.ok, true, JSON.stringify(preview.body))
      assert.equal((mock.requests.get('/api/token/') ?? 0) - listBefore, 0, 'normal preview does not refresh the Key directory again')
      assert.equal((mock.requests.get('/api/token/auto-groups') ?? 0) - groupsBefore, 0, 'normal preview does not refresh group metadata')
      assert.equal((mock.requests.get('/api/pricing') ?? 0) - pricingWarm, 0, 'normal preview reuses the authenticated pricing table')
      assert.equal((mock.requests.get('/api/status') ?? 0) - statusWarm, 0, 'normal preview reuses site status')
      assert.equal((mock.requests.get('/v1/models') ?? 0) - modelsWarm, 1, 'preview fetches only the newly selected Key model list')
      assert.equal((mock.requests.get('/api/usage/token/') ?? 0) - usageWarm, 1, 'preview fetches only the newly selected Key usage')
    } finally { await host.close() }
  })

  await test('Key confirmation with a cold cache lists Keys then reveals once, without loading auto groups', async () => {
    const site = await startMockNiko()
    const initial = { ...emptyState(), keyDirectory: { ...keyDirectory, autoGroups: ['default'], autoGroupLimit: 1 } }
    const host = await startMockHost(site.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL]] })
    try {
      const selected = await host.call('selectKeys', { keys: [{ id: 11 }] })
      assert.equal(selected.body.ok, true, JSON.stringify(selected.body))
      assert.deepEqual([...site.requests], [['/api/token/', 1], ['/api/token/11/key', 1]])
      assert.deepEqual(selected.body.data.keyDirectory.autoGroups, ['default'], 'confirmation preserves the saved group options')
      assert.equal(selected.body.data.keyDirectory.autoGroupLimit, 1)

      const refreshed = await host.call('listKeys', { force: true })
      assert.equal(refreshed.body.ok, true, JSON.stringify(refreshed.body))
      assert.equal(site.requests.get('/api/token/auto-groups'), 1, 'explicit list refresh still loads the group picker options')
      assert.deepEqual(refreshed.body.data.autoGroups, ['default', 'vip'])
      assert.equal(refreshed.body.data.autoGroupLimit, 2)
    } finally { await Promise.all([host.close(), site.close()]) }
  })

  await test('one Key confirmation recovers from a transient directory NETWORK failure', async () => {
    const clock = testKeyClock(), calls = []
    const site = await startMockNiko({ onRequest: (method, path) => calls.push({ method, path, at: clock.now() }) })
    site.failNetwork('/api/token/', 1)
    const host = await startMockHost(site.origin, emptyState(), { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL]], costMeterAvailable: false,
      keyRequestTiming: { now: clock.now, wait: clock.wait } })
    try {
      const selected = await host.call('selectKeys', { keys: [{ id: 12 }] })
      assert.equal(selected.body.ok, true, JSON.stringify(selected.body))
      assert.equal(site.requests.get('/api/token/'), 2, 'the failed directory page is retried within the same click')
      assert.equal(site.requests.get('/api/token/12/key'), 1, 'successful directory recovery proceeds to exactly one reveal')
      assert.deepEqual(selected.body.data.connection.keys.map(key => key.id), [12])
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_12'), true, 'the recovered click stores the revealed Key')
      assert.deepEqual(calls.filter(row => row.path === '/api/token/').map(row => row.method), ['GET', 'GET'])
    } finally { await Promise.all([host.close(), site.close()]) }
  })

  await test('one Key confirmation honors Retry-After: 14 and does not reread saved or staged Keys', async () => {
    const clock = testKeyClock(), calls = [], endpoint = '/api/token/13/key'
    let site, reveal13 = 0
    site = await startMockNiko({ retryAfter: '14', onRequest: (method, path) => {
      calls.push({ method, path, at: clock.now() })
      if (path === endpoint) {
        reveal13++
        if (reveal13 === 1) site.rateLimited.add(endpoint)
        else site.rateLimited.delete(endpoint)
      }
    } })
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory }
    const host = await startMockHost(site.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY]], costMeterAvailable: false,
      keyRequestTiming: { now: clock.now, wait: clock.wait } })
    try {
      const selected = await host.call('selectKeys', { keys: [{ id: 11 }, { id: 12 }, { id: 13 }] })
      assert.equal(selected.body.ok, true, JSON.stringify(selected.body))
      assert.deepEqual(selected.body.data.connection.keys.map(key => key.id), [11, 12, 13])
      assert.equal(site.requests.get('/api/token/11/key') ?? 0, 0, 'the already-saved Key is never revealed again')
      assert.equal(site.requests.get('/api/token/12/key') ?? 0, 1, 'a successful staged Key is not reread')
      assert.equal(site.requests.get(endpoint) ?? 0, 2, 'the 429 reveal is retried once and then succeeds')
      const retries = calls.filter(row => row.path === endpoint)
      assert.ok(retries[1].at - retries[0].at >= 14_000, 'the retry waits for the server Retry-After interval')
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_12'), true)
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_13'), true)
    } finally { await Promise.all([host.close(), site.close()]) }
  })

  await test('persistent Key reveal HTTP 429 is bounded, explicit, and leaves selection unchanged', async () => {
    const clock = testKeyClock(), site = await startMockNiko({ retryAfter: '14', onRequest: () => {} })
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory }
    const host = await startMockHost(site.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY]], costMeterAvailable: false,
      keyRequestTiming: { now: clock.now, wait: clock.wait } })
    const endpoint = '/api/token/12/key'
    try {
      assert.equal((await host.call('listKeys', { force: true })).body.ok, true)
      const previousState = await host.readState()
      site.requests.clear()
      site.rateLimited.add(endpoint)
      const result = await host.call('selectKeys', { keys: [{ id: 11 }, { id: 12 }] })
      assert.equal(result.body.ok, false)
      assert.equal(result.body.error.code, 'rate_limited')
      assert.match(result.body.error.message, /HTTP 429/)
      assert.match(result.body.error.message, /Key #12/)
      assert.ok(Number.isSafeInteger(result.body.error.retryAfterSeconds) && result.body.error.retryAfterSeconds > 0,
        'the wire error includes a positive retryAfterSeconds value')
      assert.equal(result.body.error.keyId, 12, 'the wire error identifies the limited Key')
      const attempts = site.requests.get(endpoint) ?? 0
      assert.ok(attempts >= 1 && attempts <= 3, `persistent 429 should stop after at most three attempts (got ${attempts})`)
      assert.deepEqual(await host.readState(), previousState, 'failed reveals do not commit directory or selection state')
      assert.deepEqual((await host.call('describe')).body.data.connection.keys.map(key => key.id), [11])
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_11'), true)
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_12'), false)
    } finally { await Promise.all([host.close(), site.close()]) }
  })

  await test('long Retry-After does not wait unboundedly or probe early on the next click', async () => {
    const clock = testKeyClock(), site = await startMockNiko({ retryAfter: '3600', onRequest: () => {} })
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory }
    const host = await startMockHost(site.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY]], costMeterAvailable: false,
      keyRequestTiming: { now: clock.now, wait: clock.wait } })
    const endpoint = '/api/token/12/key'
    try {
      assert.equal((await host.call('listKeys', { force: true })).body.ok, true)
      site.requests.clear()
      site.rateLimited.add(endpoint)
      const first = await host.call('selectKeys', { keys: [{ id: 11 }, { id: 12 }] })
      assert.equal(first.body.error.code, 'rate_limited')
      assert.ok(Number.isSafeInteger(first.body.error.retryAfterSeconds) && first.body.error.retryAfterSeconds > 3_000,
        'the original long cooldown is exposed instead of being shortened')
      const waited = clock.waits.reduce((sum, ms) => sum + ms, 0)
      assert.ok(waited <= 65_000, `long Retry-After must stop within the recovery wait budget (waited ${waited}ms)`)
      const firstAttempts = site.requests.get(endpoint) ?? 0
      assert.ok(firstAttempts >= 1 && firstAttempts <= 3)

      const second = await host.call('selectKeys', { keys: [{ id: 11 }, { id: 12 }] })
      assert.equal(second.body.error.code, 'rate_limited')
      assert.equal(site.requests.get(endpoint) ?? 0, firstAttempts, 'the next click is blocked locally until Retry-After expires')
    } finally { await Promise.all([host.close(), site.close()]) }
  })

  await test('refresh reconciles deleted and disabled Keys without leaving stale routes', async () => {
    const site = await startMockNiko()
    const initial = {
      ...emptyState(),
      image: { ...emptyState().image, keyId: 11, model: 'image-cached', catalogues: [{ site: site.origin, keyId: 11, model: 'image-cached', at: '2026-12-09T00:00:00.000Z', models: [] }] },
      video: { ...emptyState().video, keyId: 11, model: 'video-cached', catalogueKeyId: 11, catalogueSite: site.origin,
        catalogues: [{ site: site.origin, keyId: 11, model: 'video-cached', at: '2026-12-09T00:00:00.000Z', models: [] }] },
    }
    const host = await startMockHost(site.origin, initial, { secrets: [
      ['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY], ['NIKOAPI_API_KEY_12', SECOND_MODEL_KEY],
      ['NIKOAPI_IMAGE_KEY_11', MODEL_KEY], ['NIKOAPI_VIDEO_KEY_11', MODEL_KEY],
    ] })
    try {
      assert.equal((await host.call('connect', { managementToken: PAT_FULL })).body.ok, true)
      assert.equal((await host.call('selectKeys', { keys: [{ id: 11 }, { id: 12 }] })).body.ok, true)
      const preview = await host.call('previewModels', { force: true })
      assert.equal(preview.body.ok, true, JSON.stringify(preview.body))
      const confirmed = await host.call('confirmModels', { selections: [
        { keyId: 11, modelIds: ['gpt-test'] }, { keyId: 12, modelIds: ['gpt-test'] },
      ] })
      assert.equal(confirmed.body.ok, true, JSON.stringify(confirmed.body))
      assert.ok(host.providers['nikoapi-11'])
      assert.ok(host.providers['nikoapi-12'])

      site.deleteKey(11)
      const refreshed = await host.call('listKeys', { force: true })
      assert.equal(refreshed.body.ok, true, JSON.stringify(refreshed.body))
      assert.deepEqual(refreshed.body.data.removedKeys.map(key => key.id), [11])
      assert.deepEqual(refreshed.body.data.keys.map(key => key.id), [12, 13])
      assert.deepEqual(refreshed.body.data.selectedKeys.map(key => key.id), [12])
      const afterDelete = await host.call('describe')
      assert.deepEqual(afterDelete.body.data.connection.keys.map(key => key.id), [12])
      assert.deepEqual(afterDelete.body.data.confirmed.map(row => row.keyId), [12])
      assert.equal(host.providers['nikoapi-11'], undefined, 'deleted Key route is removed')
      assert.ok(host.providers['nikoapi-12'], 'unaffected Key route remains')
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_11'), false)
      assert.equal(host.secrets.has('NIKOAPI_IMAGE_KEY_11'), false)
      assert.equal(host.secrets.has('NIKOAPI_VIDEO_KEY_11'), false)
      let stored = await host.readState()
      assert.equal(stored.image.keyId, null)
      assert.equal(stored.video.keyId, null)
      assert.equal(stored.image.catalogues.some(row => row.keyId === 11), false)
      assert.equal(stored.video.catalogues.some(row => row.keyId === 11), false)

      site.setKeyStatus(12, 2)
      const disabled = await host.call('listKeys', { force: true })
      assert.equal(disabled.body.ok, true, JSON.stringify(disabled.body))
      assert.deepEqual(disabled.body.data.removedKeys.map(key => key.id), [12])
      assert.deepEqual(disabled.body.data.selectedKeys, [])
      const afterDisable = await host.call('describe')
      assert.deepEqual(afterDisable.body.data.connection.keys, [])
      assert.equal(disabled.body.data.keys.find(key => key.id === 12).status, 'disabled')
      assert.equal(host.providers['nikoapi-12'], undefined)
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_12'), true, 'disabled Key credential is retained')

      site.setKeyStatus(12, 1)
      assert.equal((await host.call('listKeys', { force: true })).body.ok, true)
      const revealsBefore = site.requests.get('/api/token/12/key') ?? 0
      const reenabled = await host.call('selectKeys', { keys: [{ id: 12 }] })
      assert.equal(reenabled.body.ok, true, JSON.stringify(reenabled.body))
      assert.equal((site.requests.get('/api/token/12/key') ?? 0) - revealsBefore, 0, 'reenabled Key reuses its retained credential')
    } finally { await Promise.all([host.close(), site.close()]) }
  })

  await test('confirmation force-refreshes only when a requested Key is absent from cached directory', async () => {
    const site = await startMockNiko()
    site.deleteKey(11)
    const host = await startMockHost(site.origin, emptyState(), { secrets: [
      ['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY], ['NIKOAPI_API_KEY_12', SECOND_MODEL_KEY],
    ] })
    try {
      await host.call('listKeys', { force: true })
      const listsBefore = site.requests.get('/api/token/') ?? 0
      const selected = await host.call('selectKeys', { keys: [{ id: 11 }, { id: 12 }] })
      assert.equal(selected.body.ok, true, JSON.stringify(selected.body))
      assert.deepEqual(selected.body.data.removedKeys.map(key => key.id), [11])
      assert.deepEqual(selected.body.data.connection.keys.map(key => key.id), [12])
      assert.equal((site.requests.get('/api/token/') ?? 0) - listsBefore, 1, 'stale selection triggers one authoritative directory refresh')
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_11'), false)
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_12'), true)
    } finally { await Promise.all([host.close(), site.close()]) }
  })

  await test('changing a Key group refreshes only that Key model preview', async () => {
    const otherKey = { id: 12, name: 'prod', group: 'vip', autoGroups: null, crossGroupRetry: false, status: 'enabled' }
    const initial = { ...emptyState(), selectedKeys: [boundKey, otherKey], keyDirectory }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL],
      ['NIKOAPI_API_KEY_11', MODEL_KEY], ['NIKOAPI_API_KEY_12', SECOND_MODEL_KEY]] })
    try {
      const before = mock.requests.get('/v1/models') ?? 0
      const preview = await host.call('previewModels', { force: true })
      assert.equal(preview.body.ok, true, JSON.stringify(preview.body))
      assert.equal((mock.requests.get('/v1/models') ?? 0) - before, 2, 'initial preview fetches both selected Keys')
      const gate = mock.blockNext('/v1/models')
      try {
        const result = await Promise.race([
          host.call('setGroup', { keyId: 11, group: 'vip' }),
          new Promise(resolve => setTimeout(() => resolve(null), 2_000)),
        ])
        assert.ok(result, 'group update must return without waiting for the model endpoint')
        assert.equal(result.body.ok, true, JSON.stringify(result.body))
        assert.equal(result.body.data.previewRefreshPending, true)
        assert.equal(result.body.data.key.group, 'vip')
        await Promise.race([gate.started, new Promise(resolve => setTimeout(resolve, 2_000))])
      } finally { gate.release() }
      const refreshed = await host.call('previewModels')
      assert.equal(refreshed.body.ok, true, JSON.stringify(refreshed.body))
      assert.equal((mock.requests.get('/v1/models') ?? 0) - before, 3, 'group update refreshes only Key #11, reusing Key #12 data')
    } finally { await host.close() }
  })

  await test('image settings accept any directory Key and persist the default model and directory', async () => {
    const host = await startMockHost(mock.origin, { ...emptyState(), selectedKeys: [boundKey], keyDirectory })
    try {
      const rejected = await host.call('imageSave', { keyId: 99 })
      assert.equal(rejected.body.ok, false)
      assert.equal(rejected.body.error.code, 'bad_input')
      const saved = await host.call('imageSave', { keyId: 11, model: 'gpt-image-1', dir: 'D:\\out' })
      assert.equal(saved.body.ok, true, JSON.stringify(saved.body))
      assert.equal(saved.body.data.keyId, 11)
      assert.equal(saved.body.data.model, 'gpt-image-1')
      assert.equal(saved.body.data.dir, 'D:\\out')
      assert.deepEqual(saved.body.data.keys.map(key => [key.id, key.selected]), [[11, true], [12, false]])
      const described = await host.call('describe')
      assert.equal(described.body.data.image.keyId, 11)
      assert.equal(described.body.data.image.model, 'gpt-image-1')
      assert.equal(described.body.data.image.keyName, 'dev')
      await host.flush()
      const stored = await host.readState()
      assert.equal(stored.image.keyId, 11)
      assert.equal(stored.image.model, 'gpt-image-1')
      assert.equal(stored.image.dir, 'D:\\out')
      assert.deepEqual(stored.image.catalogues, [])
    } finally { await host.close() }
  })

  await test('scoped credentials from the earlier build remain usable after upgrading without deleting them', async () => {
    const hash = createHash('sha256').update(mock.origin).digest('hex').slice(0, 16)
    const oldPat = `NIKOAPI_MANAGEMENT_TOKEN_${hash}`
    const oldImage = `NIKOAPI_IMAGE_KEY_12_${hash}`
    const oldVideo = `NIKOAPI_VIDEO_KEY_12_${hash}`
    const host = await startMockHost(mock.origin,
      { ...emptyState(), selectedKeys: [boundKey], keyDirectory, image: { keyId: 12, model: '', dir: '' }, video: { ...emptyState().video, keyId: 12 } },
      { secrets: [[oldPat, PAT_FULL], [oldImage, SECOND_MODEL_KEY], [oldVideo, SECOND_MODEL_KEY], ['NIKOAPI_API_KEY_11', MODEL_KEY]] })
    try {
      assert.equal((await host.call('listKeys')).body.ok, true)
      assert.equal(host.secrets.get('NIKOAPI_MANAGEMENT_TOKEN'), PAT_FULL)
      assert.equal(host.secrets.get(oldPat), PAT_FULL, 'legacy credential remains intact')
      assert.equal((await host.call('imageModels')).body.ok, true)
      assert.equal((await host.call('videoModels')).body.ok, true)
      assert.equal(host.secrets.get(oldImage), SECOND_MODEL_KEY)
      assert.equal(host.secrets.get(oldVideo), SECOND_MODEL_KEY)
      assert.equal(host.secrets.get('NIKOAPI_IMAGE_KEY_12'), undefined)
      assert.equal(host.secrets.get('NIKOAPI_VIDEO_KEY_12'), undefined)
    } finally { await host.close() }
  })

  await test('an unselected directory Key is revealed once instead of demanding a model selection', async () => {
    const patRef = 'NIKOAPI_MANAGEMENT_TOKEN'
    const host = await startMockHost(mock.origin,
      { ...emptyState(), selectedKeys: [boundKey], keyDirectory, image: { keyId: 12, model: '', dir: '' } },
      { secrets: [[patRef, PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY]] })
    try {
      const listed = await host.call('imageModels')
      assert.equal(listed.body.ok, true, JSON.stringify(listed.body))
      assert.equal(listed.body.data.keyId, 12)
      assert.ok([...host.secrets].some(([ref, value]) => ref === 'NIKOAPI_IMAGE_KEY_12' && value === SECOND_MODEL_KEY))
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_12'), false, 'the image Key must not join the model routes')
      const described = await host.call('describe')
      assert.equal(described.body.data.image.keyConfigured, true)
    } finally { await host.close() }
  })

  await test('the image catalogue stays empty until a Key is chosen', async () => {
    const host = await startMockHost(mock.origin, emptyState())
    try {
      const result = await host.call('imageModels')
      assert.equal(result.body.ok, true, JSON.stringify(result.body))
      assert.deepEqual(result.body.data, { keyId: null, group: '', rows: [], at: null, model: null })
    } finally { await host.close() }
  })

  await test('video Key list is separate from chat Keys and its catalogue survives host restart', async () => {
    const patRef = 'NIKOAPI_MANAGEMENT_TOKEN'
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory, video: { ...emptyState().video } }
    const host = await startMockHost(mock.origin, initial, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY]] })
    let restored
    try {
      const configured = await host.call('videoSave', { keyId: 12 })
      assert.equal(configured.body.ok, true, JSON.stringify(configured.body))
      assert.equal(configured.body.data.keyId, 12)
      assert.deepEqual(configured.body.data.models.map(row => row.id), ['gpt-test', 'gemini-test', 'veo-3.1-fast'])
      assert.equal(configured.body.data.models.find(row => row.id === 'veo-3.1-fast')?.priceLabel, '720p ¥0.12/次 · 1080p ¥0.12/次 · 4K ¥0.24/次')
      assert.ok([...host.secrets].some(([ref, value]) => ref === 'NIKOAPI_VIDEO_KEY_12' && value === SECOND_MODEL_KEY))
      assert.equal(host.secrets.has('NIKOAPI_API_KEY_12'), false, 'video Key must not become an LLM provider credential')
      assert.deepEqual((await host.call('describe')).body.data.connection.keys.map(row => row.id), [11])
      assert.equal(mock.requests.get('/v1/videos') ?? 0, 0, 'configuration must not make a paid video request')
      await host.flush()
      restored = await host.readState()
    } finally { await host.close() }
    const modelCalls = mock.requests.get('/v1/models') ?? 0
    const restarted = await startMockHost(mock.origin, restored, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    try {
      const cached = await restarted.call('videoModels')
      assert.equal(cached.body.ok, true, JSON.stringify(cached.body))
      assert.deepEqual(cached.body.data.rows.map(row => row.id), ['gpt-test', 'gemini-test', 'veo-3.1-fast'])
      assert.equal(cached.body.data.rows.find(row => row.id === 'veo-3.1-fast')?.priceLabel, '720p ¥0.12/次 · 1080p ¥0.12/次 · 4K ¥0.24/次')
      assert.equal(mock.requests.get('/v1/models') ?? 0, modelCalls, 're-entry should restore cache without another API request')
    } finally { await restarted.close() }
  })

  await test('video catalogue prices billing_plugin_variants rows and re-prices cached unknown rows once', async () => {
    const patRef = 'NIKOAPI_MANAGEMENT_TOKEN'
    const originalVideoModels = structuredClone(mock.models.get(SECOND_MODEL_KEY))
    mock.setModels(SECOND_MODEL_KEY, [...originalVideoModels, { id: 'happywan' }])
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory, video: { ...emptyState().video } }
    const host = await startMockHost(mock.origin, initial, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    try {
      const configured = await host.call('videoSave', { keyId: 12 })
      assert.equal(configured.body.ok, true, JSON.stringify(configured.body))
      const happy = configured.body.data.models.find(row => row.id === 'happywan')
      // Key #12's group is `vip` (ratio 0.2 in the mock), so the published 0.5/0.6/0.7 become 0.10/0.12/0.14.
      assert.equal(happy?.priceLabel, '480p ¥0.10/秒 · 720p ¥0.12/秒 · 1080p ¥0.14/秒')
      assert.match(happy?.priceDetail ?? '', /视频生成单价 ¥0.10\/秒 \+ 参考视频单价 ¥0.10\/秒/)
      const args = { model: 'happywan', prompt: 'A quote only, never submitted', resolution: '720p', seconds: 4, aspect: 'landscape' }
      const quote = await host.call('videoEstimate', args)
      assert.equal(quote.body.ok, true, JSON.stringify(quote.body))
      // HappyWan bills short clips at five seconds even when four were requested.
      assert.equal(quote.body.data.estimate.label, '约 ¥0.60')
      assert.match(quote.body.data.estimate.detail, /视频生成单价 ¥0.12\/秒 × 5 秒 \+ 参考视频单价 ¥0.12\/秒 × 0 秒/)
      assert.match(quote.body.data.estimate.detail, /最低 5 秒计费/)
      assert.equal(quote.body.data.params.seconds, 4)
      assert.equal(quote.body.data.params.billedSeconds, 5)
      assert.equal(mock.requests.get('/v1/videos') ?? 0, 0, 'an estimate must not submit generation')
      // A catalogue persisted by a previous version holds "价格未知"; the next normal read re-prices it
      // from the cached Key model list, without re-listing Key models and without a paid request.
      await host.flush()
      const stored = await host.readState()
      await host.stopPlugin()
      for (const entry of stored.video.catalogues) for (const row of entry.models) if (row.id === 'happywan') row.priceLabel = '价格未知'
      const restarted = await startMockHost(mock.origin, stored, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
      try {
        const modelsBefore = mock.requests.get('/v1/models') ?? 0
        const models = await restarted.call('videoModels')
        assert.equal(models.body.ok, true, JSON.stringify(models.body))
        assert.equal(models.body.data.rows.find(row => row.id === 'happywan')?.priceLabel, '480p ¥0.10/秒 · 720p ¥0.12/秒 · 1080p ¥0.14/秒')
        assert.equal(mock.requests.get('/v1/models') ?? 0, modelsBefore, 're-pricing cached rows must not re-list Key models')
        assert.equal((await restarted.readState()).video.models.find(row => row.id === 'happywan')?.priceLabel, '480p ¥0.10/秒 · 720p ¥0.12/秒 · 1080p ¥0.14/秒', 'the re-priced catalogue is persisted')
        const pricingAfterReprice = mock.requests.get('/api/pricing') ?? 0
        const cached = await restarted.call('videoModels')
        assert.equal(cached.body.ok, true)
        assert.equal(cached.body.data.rows.find(row => row.id === 'happywan')?.priceLabel, '480p ¥0.10/秒 · 720p ¥0.12/秒 · 1080p ¥0.14/秒')
        assert.equal(mock.requests.get('/api/pricing') ?? 0, pricingAfterReprice, 'a priced catalogue is served from cache again')
      } finally { await restarted.close() }
      // A temporary price-table outage must not blank the cached labels.
      const offlineState = structuredClone(stored)
      for (const entry of offlineState.video.catalogues) for (const row of entry.models) if (row.id === 'happywan') row.priceLabel = '价格未知'
      mock.failures.add('/api/pricing')
      const offline = await startMockHost(mock.origin, offlineState, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
      try {
        const kept = await offline.call('videoModels')
        assert.equal(kept.body.ok, true, JSON.stringify(kept.body))
        assert.equal(kept.body.data.rows.find(row => row.id === 'happywan')?.priceLabel, '价格未知', 'cached rows are returned unchanged while the price table is unavailable')
      } finally { mock.failures.delete('/api/pricing'); await offline.close() }
      // A label cached by the previous build with the "起" floor marker is re-priced to the exact rate.
      const legacyState = structuredClone(stored)
      for (const entry of legacyState.video.catalogues) if (entry.keyId === 12) for (const row of entry.models) if (row.id === 'happywan') row.priceLabel = '480p ¥0.10/秒起 · 720p ¥0.12/秒起 · 1080p ¥0.14/秒起'
      const migrated = await startMockHost(mock.origin, legacyState, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
      try {
        const rows = await migrated.call('videoModels')
        assert.equal(rows.body.ok, true, JSON.stringify(rows.body))
        assert.equal(rows.body.data.rows.find(row => row.id === 'happywan')?.priceLabel, '480p ¥0.10/秒 · 720p ¥0.12/秒 · 1080p ¥0.14/秒')
        assert.equal(rows.body.data.rows.find(row => row.id === 'happywan')?.priceLabel.includes('起'), false)
      } finally { await migrated.close() }
    } finally { await host.close(); mock.setModels(SECOND_MODEL_KEY, originalVideoModels) }
  })

  await test('a restart re-prices a cached unknown video row in the background without opening Settings', async () => {
    const patRef = 'NIKOAPI_MANAGEMENT_TOKEN'
    const originalVideoModels = structuredClone(mock.models.get(SECOND_MODEL_KEY))
    mock.setModels(SECOND_MODEL_KEY, [...originalVideoModels, { id: 'happywan' }])
    const at = '2026-12-16T06:50:50.058Z'
    const cachedRow = { id: 'happywan', name: 'happywan', price: null, priceLabel: '价格未知', priceDetail: '' }
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory, video: { ...emptyState().video, keyId: 12, model: 'happywan', catalogueKeyId: 12, catalogueSite: mock.origin, at,
      models: [cachedRow], catalogues: [{ site: mock.origin, keyId: 12, model: 'happywan', at, models: [cachedRow] }] } }
    const submittedBefore = mock.requests.get('/v1/videos') ?? 0
    const host = await startMockHost(mock.origin, initial, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    try {
      let repaired
      for (let attempt = 0; attempt < 300; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 10))
        const label = (await host.readState()).video.models.find(row => row.id === 'happywan')?.priceLabel
        if (label && label !== '价格未知') { repaired = label; break }
      }
      assert.equal(repaired, '480p ¥0.10/秒 · 720p ¥0.12/秒 · 1080p ¥0.14/秒')
      assert.equal(mock.requests.get('/v1/videos') ?? 0, submittedBefore, 'startup repricing never submits a generation')
    } finally { await host.close(); mock.setModels(SECOND_MODEL_KEY, originalVideoModels) }
  })

  await test('HappyWan estimates and uploads original multipart references only after order and cost confirmation', async () => {
    const originalVideoModels = structuredClone(mock.models.get(SECOND_MODEL_KEY))
    mock.setModels(SECOND_MODEL_KEY, [...originalVideoModels, { id: 'happywan' }])
    mock.setUploadCapabilities({ max_files: 32, max_file_mb: 64, max_body_mb: 128 })
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory, video: { ...emptyState().video } }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    try {
      await host.call('videoSave', { keyId: 12 })
      const media = join(host.home, 'happywan-media')
      await mkdir(media, { recursive: true })
      const first = join(media, 'first.png'), second = join(media, 'second.png'), clip = join(media, 'clip.mp4'), sound = join(media, 'sound.wav')
      const firstBytes = makePng(8, 6, 1), secondBytes = makePng(7, 5, 2), clipBytes = makeMp4({ duration: 3.2 }), soundBytes = makeWav(4)
      await Promise.all([writeFile(first, firstBytes), writeFile(second, secondBytes), writeFile(clip, clipBytes), writeFile(sound, soundBytes)])
      const postsBefore = mock.requests.get('/v1/videos') ?? 0
      const uploadsBefore = mock.submittedVideoUploads.length
      const args = {
        model: 'happywan', prompt: 'Combine all references', referenceMode: 'references',
        referenceImagePaths: [first, second], referenceVideos: [clip], referenceAudioPaths: [sound],
        seconds: 6, ratio: '21:9', resolution: '720p', generateAudio: false,
      }
      const quote = await host.call('videoEstimate', args)
      assert.equal(quote.body.ok, true, JSON.stringify(quote.body))
      const data = quote.body.data
      // vip group ratio 0.2 turns the mock's 0.6/s into ¥0.12/s; 6 output + 3.2 reference seconds.
      assert.equal(data.estimate.label, '约 ¥1.10')
      assert.match(data.estimate.detail, /视频生成单价 ¥0.12\/秒 × 6 秒 \+ 参考视频单价 ¥0.12\/秒 × 3\.2 秒/)
      assert.equal(data.params.ratio, '21:9')
      assert.equal(data.params.duration, 6)
      assert.equal(data.params.billedSeconds, 6)
      assert.equal(data.params.generateAudio, false)
      assert.equal(data.params.multipart, true)
      assert.equal(data.capabilities.upload.signed, true)
      assert.deepEqual(data.params.referenceOrder.map(row => row.label), ['图1', '图2', '视频1', '音频1'])
      assert.deepEqual(data.params.referenceOrder.map(row => row.role), ['reference_image', 'reference_image', 'reference_video', 'reference_audio'])
      assert.equal(data.requiresOrderConfirmation, true)
      assert.equal(mock.requests.get('/v1/videos') ?? 0, postsBefore, 'quoting HappyWan must not submit a generation')
      assert.equal(mock.submittedVideoUploads.length, uploadsBefore)

      const refused = await host.call('videoSubmit', { ...args, quoteId: data.quoteId, confirmed: true })
      assert.equal(refused.body.ok, false)
      assert.match(refused.body.error.message, /confirm the displayed image\/video\/audio reference order/)
      assert.equal(mock.requests.get('/v1/videos') ?? 0, postsBefore)
      const reordered = await host.call('videoSubmit', { ...args, referenceImagePaths: [second, first], referenceOrderConfirmed: true, quoteId: data.quoteId, confirmed: true })
      assert.equal(reordered.body.ok, false)
      assert.match(reordered.body.error.message, /no longer matches/)
      assert.equal(mock.requests.get('/v1/videos') ?? 0, postsBefore, 'changed media order must not submit')
      await writeFile(first, makePng(8, 6, 9))
      const changed = await host.call('videoSubmit', { ...args, referenceOrderConfirmed: true, quoteId: data.quoteId, confirmed: true })
      assert.equal(changed.body.ok, false)
      assert.match(changed.body.error.message, /no longer matches/)
      assert.equal(mock.requests.get('/v1/videos') ?? 0, postsBefore, 'changed media bytes must not submit')
      await writeFile(first, firstBytes)

      const submitted = await host.call('videoSubmit', { ...args, referenceOrderConfirmed: true, quoteId: data.quoteId, confirmed: true })
      assert.equal(submitted.body.ok, true, JSON.stringify(submitted.body))
      assert.equal(submitted.body.data.task.status, 'queued')
      assert.equal(mock.requests.get('/v1/videos') ?? 0, postsBefore + 1)
      const upload = mock.submittedVideoUploads.at(-1)
      assert.deepEqual(upload.fields, {
        model: 'happywan', prompt: args.prompt, ratio: '21:9', resolution: '720p', duration: '6',
        generate_audio: 'false', watermark: 'false', omni_reference_task_type: 'reference',
      })
      assert.deepEqual(upload.files.map(file => file.field), ['reference_image', 'reference_image', 'reference_video', 'reference_audio'])
      assert.deepEqual(upload.files.map(file => file.filename), [
        'happywan-reference_image-1.png', 'happywan-reference_image-2.png', 'happywan-reference_video-1.mp4', 'happywan-reference_audio-1.wav',
      ])
      assert.deepEqual(upload.files.map(file => file.mimeType), ['image/png', 'image/png', 'video/mp4', 'audio/wav'])
      assert.ok(upload.files[0].bytes.equals(firstBytes) && upload.files[1].bytes.equals(secondBytes) && upload.files[2].bytes.equals(clipBytes) && upload.files[3].bytes.equals(soundBytes))
      assert.equal(upload.fields.reference_videos, undefined, 'HappyWan never sends the rejected JSON reference_videos field')
      await host.flush()
      const saved = (await host.readState()).video.tasks[0]
      assert.equal(saved.model, 'happywan')
      assert.equal(saved.params.ratio, '21:9')
      assert.equal(saved.params.referenceMode, 'references')
      assert.equal(saved.params.referenceVideoSeconds, 3.2)
      assert.equal(saved.params.referenceVideoCount, 1)
      assert.equal(saved.params.referenceAudioCount, 1)
      assert.equal(saved.params.generateAudio, false)

      // Smart duration is quoted as the reservation the gateway will make, not as a fixed final price.
      const smart = await host.call('videoEstimate', { model: 'happywan', prompt: 'Smart duration', seconds: -1, resolution: '720p' })
      assert.equal(smart.body.ok, true, JSON.stringify(smart.body))
      assert.equal(smart.body.data.estimate.label, '预扣约 ¥5.40')
      assert.match(smart.body.data.estimate.detail, /按 45 秒预扣估算，完成后按实际时长结算/)
      assert.equal(smart.body.data.params.seconds, -1)
      assert.equal(smart.body.data.params.billedSeconds, 45)
      assert.equal(smart.body.data.capabilities.duration.smartReserveSeconds, 45)

      // The gateway's published upload limits are honoured before any file body is sent.
      mock.setUploadCapabilities({ max_files: 2, max_file_mb: 64, max_body_mb: 128 })
      const limited = await host.call('videoEstimate', { model: 'happywan', prompt: 'Too many files', referenceMode: 'references', referenceImagePaths: [first, second, first] })
      assert.equal(limited.body.ok, false)
      assert.match(limited.body.error.message, /at most 2 files/)
      assert.equal(mock.requests.get('/v1/videos') ?? 0, postsBefore + 1)

      // Older gateways lack the capabilities route: use the supplied client's legacy inline limits (one video, 30s reserve).
      mock.setUploadCapabilities(null)
      const legacy = await host.call('videoEstimate', { model: 'happywan', prompt: 'Legacy smart', referenceMode: 'references', referenceVideos: [clip], seconds: -1, resolution: '720p' })
      assert.equal(legacy.body.ok, true, JSON.stringify(legacy.body))
      assert.equal(legacy.body.data.estimate.label, '预扣约 ¥3.98')
      assert.match(legacy.body.data.estimate.detail, /按 30 秒预扣估算/)
      assert.equal(legacy.body.data.params.billedSeconds, 30)
      assert.equal(legacy.body.data.capabilities.upload.signed, false)
      const legacyTwo = await host.call('videoEstimate', { model: 'happywan', prompt: 'Legacy two videos', referenceMode: 'references', referenceVideos: [clip, clip] })
      assert.equal(legacyTwo.body.ok, false)
      assert.match(legacyTwo.body.error.message, /at most 1 reference videos/)
    } finally {
      mock.setUploadCapabilities({ max_files: 32, max_file_mb: 64, max_body_mb: 128 })
      mock.setModels(SECOND_MODEL_KEY, originalVideoModels)
      await host.close()
      mock.resetVideoActivity()
    }
  })

  await test('changed video tariffs invalidate a quote before any paid request', async () => {
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory, video: { ...emptyState().video } }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    try {
      await host.call('videoSave', { keyId: 12 })
      const args = { model: 'veo-3.1-fast', prompt: 'A quote only', resolution: '720p', seconds: 4, aspect: 'landscape' }
      const quote = await host.call('videoEstimate', args)
      assert.equal(quote.body.ok, true, JSON.stringify(quote.body))
      assert.equal(quote.body.data.estimate.label, '约 ¥0.12')
      mock.setVideoRate(0.8)
      const stale = await host.call('videoSubmit', { ...args, quoteId: quote.body.data.quoteId, confirmed: true })
      assert.equal(stale.body.ok, true, JSON.stringify(stale.body))
      assert.equal(stale.body.data.pricingChanged, true)
      assert.equal(stale.body.data.requiresConfirmation, true)
      assert.equal(stale.body.data.estimate.label, '约 ¥0.16')
      assert.equal(mock.requests.get('/v1/videos') ?? 0, 0, 'stale estimate must not submit generation')
    } finally { await host.close(); mock.setVideoRate(0.6) }
  })

  await test('video submit shows a quote before any paid request and startup monitoring downloads/reports completion', async () => {
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory, video: { ...emptyState().video } }
    const patRef = 'NIKOAPI_MANAGEMENT_TOKEN'
    let saved
    let host = await startMockHost(mock.origin, initial, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    try {
      await host.call('imageSave', { dir: host.home })
      const configured = await host.call('videoSave', { keyId: 12 })
      assert.equal(configured.body.ok, true, JSON.stringify(configured.body))
      const args = { model: 'veo-3.1-fast', prompt: 'A test clip', resolution: '720p', seconds: 4, aspect: 'landscape' }
      const quote = await host.call('videoSubmit', args)
      assert.equal(quote.body.ok, true, JSON.stringify(quote.body))
      assert.equal(quote.body.data.requiresConfirmation, true)
      assert.equal(quote.body.data.estimate.label, '约 ¥0.12')
      assert.equal(mock.requests.get('/v1/videos') ?? 0, 0, 'quote phase must never submit a paid generation request')
      const submitted = await host.call('videoSubmit', { ...args, quoteId: quote.body.data.quoteId, confirmed: true })
      assert.equal(submitted.body.ok, true, JSON.stringify(submitted.body))
      assert.equal(submitted.body.data.task.status, 'queued')
      assert.equal(submitted.body.data.task.estimatedCost.label, '约 ¥0.12')
      assert.equal(mock.requests.get('/v1/videos') ?? 0, 1, 'only the confirmed mock request is submitted')
      await host.flush()
      saved = await host.readState()
    } finally { await host.close() }
    const restarted = await startMockHost(mock.origin, saved, { secrets: [[patRef, PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    try {
      await new Promise(resolve => setTimeout(resolve, 16_000))
      const persisted = await restarted.readState()
      const task = persisted.video.tasks[0]
      assert.equal(task.status, 'completed')
      assert.ok(task.localPath.endsWith('.mp4'))
      assert.ok(task.localPath.includes('视频'))
      assert.equal(task.actualCost.amount, 0.12)
      assert.equal(task.estimatedCost.label, '约 ¥0.12')
      assert.ok(Number.isFinite(task.elapsedMs) && task.elapsedMs >= 0)
      assert.ok(task.downloadedAt)
      assert.equal(mock.requests.get('/v1/videos/mock-video-1') ?? 0, 1)
      assert.equal(mock.requests.get('/v1/videos/mock-video-1/content') ?? 0, 1)
    } finally { await restarted.close() }
  })

  await test('video tool uploads ordered local image files only after order and price confirmation', async () => {
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory, video: { ...emptyState().video } }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    try {
      const submittedBefore = mock.requests.get('/v1/videos') ?? 0
      await host.call('videoSave', { keyId: 12 })
      const objects = join(host.home, 'ai-generated-output')
      await mkdir(objects, { recursive: true })
      const png = (width, height, marker) => { const bytes = Buffer.alloc(25); Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes); bytes.writeUInt32BE(width,16); bytes.writeUInt32BE(height,20); bytes[24] = marker; return bytes }
      const first = join(objects, 'first.png'), second = join(objects, 'second.png')
      await writeFile(first, png(20, 30, 1)); await writeFile(second, png(40, 50, 2))
      const args = { model: 'veo-3.1-fast', prompt: 'Use the confirmed frames', resolution: '720p', seconds: 4, aspect: 'landscape',
        referenceMode: 'start_end', referenceImagePaths: [first, second] }
      const quote = await host.call('videoEstimate', args)
      assert.equal(quote.body.ok, true, JSON.stringify(quote.body))
      assert.equal(quote.body.data.requiresOrderConfirmation, true)
      assert.deepEqual(quote.body.data.params.referenceOrder.map(row => row.filename), ['first.png', 'second.png'])
      assert.equal(mock.requests.get('/v1/videos') ?? 0, submittedBefore, 'quote phase must not submit generation')
      const refused = await host.call('videoSubmit', { ...args, quoteId: quote.body.data.quoteId, confirmed: true })
      assert.equal(refused.body.ok, false, 'multi-image order must be separately confirmed')
      assert.equal(mock.requests.get('/v1/videos') ?? 0, submittedBefore)
      const reordered = await host.call('videoSubmit', { ...args, referenceImagePaths: [second, first], referenceOrderConfirmed: true,
        quoteId: quote.body.data.quoteId, confirmed: true })
      assert.equal(reordered.body.ok, false, 'quote must bind to exact image content and order')
      const submitted = await host.call('videoSubmit', { ...args, referenceOrderConfirmed: true, quoteId: quote.body.data.quoteId, confirmed: true })
      assert.equal(submitted.body.ok, true, JSON.stringify(submitted.body))
      assert.equal(mock.requests.get('/v1/videos'), submittedBefore + 1)
      const payload = mock.submittedVideoPayloads.at(-1)
      assert.deepEqual(payload.input_reference.map(value => Buffer.from(value.split(',')[1], 'base64').at(-1)), [1, 2])
      assert.equal(payload.reference_images, undefined)
    } finally { await host.close() }
  })

  await test('video task cleanup removes completed and failed records but preserves active and unknown tasks', async () => {
    const tasks = [
      { id: 'done-1', status: 'completed', model: 'm1', createdAt: new Date().toISOString() },
      { id: 'failed-1', status: 'failed', model: 'm1', error: 'rejected', createdAt: new Date().toISOString() },
      { id: 'pending-1', status: 'queued', upstreamId: 'u1', model: 'm1', createdAt: new Date().toISOString() },
      { id: 'unknown-1', status: 'unknown', model: 'm1', createdAt: new Date().toISOString() },
    ]
    const host = await startMockHost(mock.origin, { ...emptyState(), video: { ...emptyState().video, tasks } })
    try {
      const result = await host.call('videoClearCompleted')
      assert.equal(result.body.ok, true, JSON.stringify(result.body))
      assert.equal(result.body.data.removed, 2)
      assert.deepEqual(result.body.data.tasks.map(task => task.id), ['pending-1', 'unknown-1'])
      assert.equal((await host.readState()).video.tasks.length, 2)
    } finally { await host.close() }
  })

  await test('upstream tasks recorded with unknown status remain pollable when their ID is known', async () => {
    const now = new Date().toISOString()
    const upstreamId = 'upstream-status-unknown'
    const initial = { ...emptyState(), video: { ...emptyState().video, tasks: [{ id: 'local-unknown', upstreamId, site: mock.origin, keyId: 12,
      model: 'veo-3.1-fast', prompt: 'saved task', status: 'unknown', progress: null, createdAt: now, submittedAt: now, params: { aspect: 'landscape', seconds: 4, resolution: '720p', referencesCount: 0, referenceMode: 'none' } }] } }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    mock.registerVideoTask(upstreamId)
    try {
      const result = await host.call('videoStatus', { id: 'local-unknown' })
      assert.equal(result.body.ok, true, JSON.stringify(result.body))
      assert.equal(result.body.data.task.status, 'completed')
      assert.equal(mock.requests.get(`/v1/videos/${upstreamId}`), 1)
    } finally { await host.close() }
  })

  await test('upstream task failures become terminal failed records with the upstream reason', async () => {
    const now = new Date().toISOString()
    const upstreamId = 'upstream-task-failed'
    const initial = { ...emptyState(), video: { ...emptyState().video, tasks: [{ id: 'local-failed', upstreamId, site: mock.origin, keyId: 12,
      model: 'veo-3.1-fast', prompt: 'bad frame', status: 'in_progress', progress: 42, createdAt: now, submittedAt: now, params: { aspect: 'landscape', seconds: 4, resolution: '720p', referencesCount: 0, referenceMode: 'none' } }] } }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY]] })
    mock.failVideoTask(upstreamId, 'reference frame rejected by provider')
    try {
      const result = await host.call('videoStatus', { id: 'local-failed' })
      assert.equal(result.body.ok, true, JSON.stringify(result.body))
      assert.equal(result.body.data.task.status, 'failed')
      assert.match(result.body.data.task.error, /reference frame rejected by provider/)
    } finally { await host.close() }
  })

  await test('confirmed media line changes preserve management origin, credentials, selected Keys and task history', async () => {
    const initial = { ...emptyState(), selectedKeys: [boundKey], image: { ...emptyState().image, keyId: 11, model: 'img-a' },
      video: { ...emptyState().video, keyId: 12, model: 'video-a', catalogues: [{ site: mock.origin, keyId: 12, model: 'video-a', at: '2026-12-02T00:00:00.000Z', models: [{ id: 'video-a', name: 'video-a', price: null }] }],
        tasks: [{ id: 'task-1', upstreamId: 'upstream-1', site: mock.origin, keyId: 12, model: 'video-a', prompt: 'keep history', status: 'queued', progress: 0, createdAt: '2026-12-02T00:00:00.000Z', params: { aspect: 'landscape', seconds: 8, resolution: '720p', referencesCount: 0, referenceMode: 'none' } }] } }
    const secrets = [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_IMAGE_KEY_11', MODEL_KEY], ['NIKOAPI_VIDEO_KEY_12', SECOND_MODEL_KEY], ['NIKOAPI_API_KEY_11', MODEL_KEY]]
    const host = await startMockHost(mock.origin, initial, { secrets })
    try {
      const video = 'https://new-video-site.example'
      const plan = { chat: mock.origin, image: mock.origin, video, custom: [{url: video}] }
      assert.equal((await host.call('saveLines', plan)).body.ok, false)
      const switched = await host.call('saveLines', { ...plan, confirm: {video} })
      assert.equal(switched.body.ok, true, JSON.stringify(switched.body))
      assert.equal(switched.body.data.site.origin, mock.origin)
      assert.equal(switched.body.data.lines.video, video)
      assert.deepEqual(switched.body.data.connection.keys.map(row => row.id), [11])
      assert.deepEqual([...host.secrets], secrets, 'site changes do not move, rename, or delete credentials')
      const persisted = await host.readState()
      assert.equal(persisted.selectedKeys[0].id, 11)
      assert.equal(persisted.image.keyId, 11)
      assert.equal(persisted.video.keyId, 12)
      assert.equal(persisted.lines.video, video)
      assert.equal(persisted.video.catalogues.length, 0)
      assert.equal(persisted.video.tasks[0].upstreamId, 'upstream-1')
      assert.equal(persisted.video.tasks[0].site, mock.origin)
    } finally { await host.close() }
  })

  await test('image model refresh reuses a legacy site-scoped Key after site change instead of revealing again', async () => {
    const nextSite = await startMockNiko()
    const legacyRef = `NIKOAPI_IMAGE_KEY_11_${createHash('sha256').update(mock.origin).digest('hex').slice(0, 16)}`
    const initial = { ...emptyState(), selectedKeys: [boundKey], keyDirectory,
      image: { ...emptyState().image, keyId: 11, catalogues: [{ site: mock.origin, keyId: 11, model: '', at: null, models: [] }] } }
    const host = await startMockHost(mock.origin, initial, { secrets: [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], [legacyRef, MODEL_KEY]] })
    try {
      const switched = await host.call('saveLines', { chat: mock.origin, video: mock.origin, image: nextSite.origin, custom: [{url: nextSite.origin}], confirm: {image: nextSite.origin} })
      assert.equal(switched.body.ok, true, JSON.stringify(switched.body))
      const catalogue = await host.call('imageModels')
      assert.equal(catalogue.body.ok, true, JSON.stringify(catalogue.body))
      assert.ok(catalogue.body.data.rows.length > 0)
      assert.equal(nextSite.requests.get('/api/token/11/key') ?? 0, 0, 'legacy local Key should be reused without upstream reveal')
      assert.deepEqual([...host.secrets], [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], [legacyRef, MODEL_KEY]], 'credential references remain unchanged')
    } finally { await host.close(); await nextSite.close() }
  })

  await test('a custom origin never receives a saved management credential', async () => {
    const nextSite = await startMockNiko()
    const secrets = [['NIKOAPI_MANAGEMENT_TOKEN', PAT_FULL], ['NIKOAPI_API_KEY_11', MODEL_KEY], ['NIKOAPI_IMAGE_KEY_11', MODEL_KEY]]
    const host = await startMockHost(mock.origin, { ...emptyState(), selectedKeys: [boundKey] }, { secrets })
    try {
      const result = await host.call('connect', { url: nextSite.origin })
      assert.equal(result.body.ok, false)
      assert.equal((await host.call('siteSave',{url:nextSite.origin})).body.ok, false)
      assert.equal((await host.call('describe')).body.data.site.origin, mock.origin)
      assert.deepEqual([...host.secrets], secrets)
      assert.equal(nextSite.requests.size, 0)
    } finally { await host.close(); await nextSite.close() }
  })

  await test('browser fence compares transport protocol, origin and host', async () => {
    const request = (headers, encrypted = false) => ({ headers, socket: { encrypted } })
    assert.equal(isTrustedRequest(request({ host: '127.0.0.1:51882', origin: 'http://127.0.0.1:51882' })), true)
    assert.equal(isTrustedRequest(request({ host: '127.0.0.1:51882', origin: 'https://127.0.0.1:51882' })), false)
    assert.equal(isTrustedRequest(request({ host: '127.0.0.1:51882', origin: 'http://127.0.0.1:9999' })), false)
    assert.equal(isTrustedRequest(request({ host: '127.0.0.1:51882', 'sec-fetch-site': 'cross-site' })), false)
    assert.equal(isTrustedRequest(request({ host: 'evil.example', origin: 'https://evil.example' }, true)), false)
    assert.equal(isTrustedRequest(request({ host: 'desk.example', origin: 'https://desk.example' }, true), ['desk.example']), true)
  })
} finally { await mock.close() }
console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) process.exitCode = 1
else {
  await import('./model-capabilities.mjs')
  await import('./cost-link.mjs')
}
