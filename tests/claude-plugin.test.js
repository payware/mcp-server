import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { withEnv } from './helpers/fake-payware.js';
import { generateTestKeyPair } from './helpers/keys.js';
import { stdioExchange, session } from './helpers/stdio-client.js';
import { dropUnsetPaywareVariables, getAllowedPartnerTypes, getPartnerType } from '../src/config/env.js';

/**
 * The Claude Code plugin in claude-plugin/, listed in the Claude directory.
 *
 * The plugin holds no server code: its .mcp.json starts the npm package at an exact version, with the
 * environment filled from the settings the user gives when enabling it. So what can go wrong is the
 * glue: a version pin left behind at a release (the plugin would keep starting the old server), a
 * setting the launch config does not pass on or passes under a name the server does not read, the
 * payment institution role reachable through the plugin, or an optional setting the user left empty
 * reaching the server as text instead of as unset.
 */

const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'));

const pkg = readJson('package.json');
const shrinkwrap = readJson('npm-shrinkwrap.json');
const serverJson = readJson('server.json');
const plugin = readJson('claude-plugin/.claude-plugin/plugin.json');
const marketplace = readJson('.claude-plugin/marketplace.json');
const launch = readJson('claude-plugin/.mcp.json').mcpServers.payware;

describe('plugin version', () => {
  test('every place that names the version names the same one', () => {
    // A release bumps package.json; the plugin must start the server it was released with.
    const version = pkg.version;
    assert.equal(shrinkwrap.version, version, 'npm-shrinkwrap.json root version');
    assert.equal(shrinkwrap.packages[''].version, version, 'npm-shrinkwrap.json packages[""] version');
    assert.equal(serverJson.version, version, 'server.json version');
    assert.equal(serverJson.packages[0].version, version, 'server.json package version');
    assert.equal(plugin.version, version, 'claude-plugin plugin.json version');
    assert.deepEqual(launch.args, [`${pkg.name}@${version}`], 'claude-plugin .mcp.json must run the package at exactly this version');
  });

  test('the shrinkwrap is published with the package', () => {
    assert.ok(pkg.files.includes('npm-shrinkwrap.json'), 'package.json files must list npm-shrinkwrap.json');
  });

  test('the marketplace lists the plugin folder', () => {
    assert.deepEqual(marketplace.plugins.map((p) => [p.name, p.source]), [[plugin.name, './claude-plugin']]);
  });
});

describe('plugin settings', () => {
  const placeholders = Object.entries(launch.env)
    .map(([name, value]) => [name, /^\$\{user_config\.([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(value)?.[1]])
    .filter(([, key]) => key);

  test('every setting is passed to the server, and every passed setting is declared', () => {
    const declared = Object.keys(plugin.userConfig).sort();
    const used = placeholders.map(([, key]) => key).sort();
    assert.deepEqual(used, declared);
  });

  test('every variable the plugin sets is one the server documents', () => {
    const documented = new Set(serverJson.packages[0].environmentVariables.map((v) => v.name));
    for (const name of Object.keys(launch.env)) {
      assert.ok(documented.has(name), `${name} is set by the plugin but not documented in server.json`);
    }
  });

  test('the secret is stored as a secret', () => {
    assert.equal(plugin.userConfig.oauth_client_secret.sensitive, true);
  });

  test('the plugin offers merchant, isv and payer, and the server allows exactly those', () => {
    const offered = plugin.userConfig.partner_type.options;
    assert.deepEqual([...offered].sort(), ['isv', 'merchant', 'payer']);
    assert.deepEqual(launch.env.PAYWARE_ALLOWED_PARTNER_TYPES.split(',').sort(), [...offered].sort());
    assert.ok(!offered.includes('payment_institution'));
  });
});

describe('PAYWARE_ALLOWED_PARTNER_TYPES', () => {
  test('unset allows every partner type', async () => {
    await withEnv({ PAYWARE_ALLOWED_PARTNER_TYPES: undefined, PAYWARE_PARTNER_TYPE: 'payment_institution' }, () => {
      assert.equal(getAllowedPartnerTypes(), null);
      assert.equal(getPartnerType(), 'payment_institution');
    });
  });

  test('a partner type outside the list is refused', async () => {
    await withEnv({ PAYWARE_ALLOWED_PARTNER_TYPES: 'merchant,isv,payer', PAYWARE_PARTNER_TYPE: 'payment_institution' }, () => {
      assert.throws(() => getPartnerType(), /payment_institution is not available in this installation/);
    });
  });

  test('a partner type in the list starts', async () => {
    await withEnv({ PAYWARE_ALLOWED_PARTNER_TYPES: ' merchant , isv,payer', PAYWARE_PARTNER_TYPE: 'isv' }, () => {
      assert.equal(getPartnerType(), 'isv');
    });
  });

  test('a typo in the list never widens it', async () => {
    await withEnv({ PAYWARE_ALLOWED_PARTNER_TYPES: 'merchnat', PAYWARE_PARTNER_TYPE: 'merchant' }, () => {
      assert.deepEqual(getAllowedPartnerTypes(), []);
      assert.throws(() => getPartnerType(), /not available in this installation/);
    });
  });
});

describe('empty and unexpanded settings', () => {
  test('are dropped, and only PAYWARE_ variables are touched', () => {
    const env = {
      PAYWARE_PARTNER_ID: 'TESTPRTN',
      PAYWARE_PRODUCTION_PRIVATE_KEY_PATH: '${user_config.production_private_key}',
      PAYWARE_PRODUCTION_KEY_ID: '',
      PAYWARE_SANDBOX_KEY_ID: '   ',
      OTHER: '${user_config.x}'
    };
    const dropped = dropUnsetPaywareVariables(env).sort();
    assert.deepEqual(dropped, ['PAYWARE_PRODUCTION_KEY_ID', 'PAYWARE_PRODUCTION_PRIVATE_KEY_PATH', 'PAYWARE_SANDBOX_KEY_ID']);
    assert.deepEqual(env, { PAYWARE_PARTNER_ID: 'TESTPRTN', OTHER: '${user_config.x}' });
  });

  test('a value that merely contains a placeholder is kept', () => {
    const env = { PAYWARE_SANDBOX_PRIVATE_KEY_PATH: '/keys/${HOME}/sandbox.pem' };
    assert.deepEqual(dropUnsetPaywareVariables(env), []);
  });
});

describe('the server started the way the plugin starts it', () => {
  let dir;
  let keyPath;

  /** The plugin's environment with `values` for some settings and the rest left as Claude Code may pass them: unexpanded. */
  const pluginEnv = (values) => Object.fromEntries(Object.entries(launch.env).map(([name, value]) => {
    const key = /^\$\{user_config\.(\w+)\}$/.exec(value)?.[1];
    return [name, key && key in values ? values[key] : value];
  }));

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'payware-plugin-'));
    keyPath = join(dir, 'sandbox.pem');
    await writeFile(keyPath, generateTestKeyPair().privateKey, 'utf8');
  });

  after(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test('payer with every other setting unexpanded serves the four payer tools', async () => {
    const responses = await stdioExchange({
      cwd: dir,
      env: pluginEnv({ partner_type: 'payer' }),
      messages: session({ jsonrpc: '2.0', id: 'list', method: 'tools/list' })
    });
    const names = responses.get('list').result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, ['payware_payer_check_price', 'payware_payer_create_session', 'payware_payer_read_link', 'payware_payer_watch']);
  });

  test('merchant with a sandbox key and no production key or toolsets serves every merchant tool', async () => {
    const responses = await stdioExchange({
      cwd: dir,
      env: pluginEnv({ partner_type: 'merchant', partner_id: 'TESTPRTN', sandbox_private_key: keyPath, sandbox_key_id: '', toolsets: '' }),
      messages: session({ jsonrpc: '2.0', id: 'list', method: 'tools/list' })
    });
    const names = responses.get('list').result.tools.map((t) => t.name);
    assert.ok(names.includes('payware_operations_create_transaction'));
    assert.ok(names.includes('payware_products_list_products'), 'an empty toolsets setting must load every tool');
  });

  test('payment_institution does not start', async () => {
    await assert.rejects(
      stdioExchange({
        cwd: dir,
        env: pluginEnv({ partner_type: 'payment_institution', partner_id: 'TESTPRTN', sandbox_private_key: keyPath }),
        messages: session({ jsonrpc: '2.0', id: 'list', method: 'tools/list' })
      }),
      /payment_institution is not available in this installation/
    );
  });
});
