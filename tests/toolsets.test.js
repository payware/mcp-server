import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { TOOLSETS, toolsetOf, filterToolsets } from '../src/config/toolsets.js';
import { getMerchantTools } from '../src/merchant/index.js';
import { getISVTools } from '../src/isv/index.js';
import { getPaymentInstitutionTools } from '../src/payment-institution/index.js';
import { getPayerTools } from '../src/payer/index.js';

/**
 * PAYWARE_MCP_TOOLSETS: which tools a client is offered.
 *
 * The default must stay "everything", so nobody who upgrades loses a tool they did not ask to lose;
 * and a mistake in the setting must be loud on stderr rather than quietly serving nothing.
 */

const merchant = getMerchantTools();
const ROLES = { merchant, isv: getISVTools(), payment_institution: getPaymentInstitutionTools(), payer: getPayerTools() };

describe('toolset membership', () => {
  test('every tool belongs to a toolset', () => {
    const orphans = Object.values(ROLES).flat().map(t => t.name).filter(n => toolsetOf(n) === null);
    assert.deepEqual([...new Set(orphans)], [], 'place these in src/config/toolsets.js');
  });

  test('every toolset has tools in some role', () => {
    const used = new Set(Object.values(ROLES).flat().map(t => toolsetOf(t.name)));
    const empty = Object.keys(TOOLSETS).filter(s => !used.has(s));
    assert.deepEqual(empty, [], 'a toolset nothing belongs to is a name that can only confuse');
  });

  test('placement and airing tools are placements, not products, despite their prefix', () => {
    assert.equal(toolsetOf('payware_products_create_placement'), 'placements');
    assert.equal(toolsetOf('payware_products_get_airing_calendar'), 'placements');
    assert.equal(toolsetOf('payware_campaigns_get_campaign_stats'), 'placements');
    assert.equal(toolsetOf('payware_categories_assign_value'), 'categories');
    assert.equal(toolsetOf('payware_products_create_schedule'), 'products');
  });

  test('the agentic commerce tools land in the toolsets they belong to', () => {
    assert.equal(toolsetOf('payware_shops_get_delivery'), 'shops');
    assert.equal(toolsetOf('payware_shops_set_delivery'), 'shops');
    assert.equal(toolsetOf('payware_products_get_delivery'), 'products');
    assert.equal(toolsetOf('payware_products_set_delivery'), 'products');
    assert.equal(toolsetOf('payware_fi_quote'), 'transactions');
    assert.equal(toolsetOf('payware_fi_create_purchase_session'), 'transactions');
    for (const name of ['read_link', 'check_price', 'create_session', 'watch']) assert.equal(toolsetOf(`payware_payer_${name}`), 'payer');
  });

  test("the institution's merchant introductions are onboarding, and only institutions have them", () => {
    const introductions = ROLES.payment_institution.filter(t => t.name.startsWith('payware_introductions_'));
    assert.equal(introductions.length, 12);
    assert.ok(introductions.every(t => toolsetOf(t.name) === 'onboarding'));
    for (const role of ['merchant', 'isv', 'payer']) {
      assert.deepEqual(ROLES[role].filter(t => t.name.startsWith('payware_introductions_')), [], role);
    }
  });

  test('only the payer role has payer tools, and every payer tool is in the payer toolset', () => {
    assert.ok(ROLES.payer.length > 0 && ROLES.payer.every(t => toolsetOf(t.name) === 'payer'));
    for (const role of ['merchant', 'isv', 'payment_institution']) {
      assert.deepEqual(ROLES[role].filter(t => toolsetOf(t.name) === 'payer'), [], role);
    }
  });
});

describe('filterToolsets', () => {
  test('unset, blank or all loads every tool', () => {
    for (const setting of [undefined, '', '  ', 'all', 'products,all']) {
      const { tools, selected, warnings } = filterToolsets(merchant, setting);
      assert.equal(tools.length, merchant.length, `setting ${JSON.stringify(setting)}`);
      assert.equal(selected, null);
      assert.deepEqual(warnings, []);
    }
  });

  test('named toolsets load only their tools', () => {
    const { tools, selected, warnings } = filterToolsets(merchant, 'products,placements');
    assert.deepEqual(selected, ['products', 'placements']);
    assert.deepEqual(warnings, []);
    assert.ok(tools.length > 0);
    assert.ok(tools.every(t => ['products', 'placements'].includes(toolsetOf(t.name))));
    assert.ok(!tools.some(t => t.name === 'payware_operations_create_transaction'));
  });

  test('names are forgiving about case and spaces', () => {
    const { selected, warnings } = filterToolsets(merchant, ' Products , PLACEMENTS ');
    assert.deepEqual(selected, ['products', 'placements']);
    assert.deepEqual(warnings, []);
  });

  test('an unknown name is ignored and named in a warning', () => {
    const { selected, warnings } = filterToolsets(merchant, 'products,placement');
    assert.deepEqual(selected, ['products']);
    assert.match(warnings[0], /unknown toolset placement ignored/);
    assert.match(warnings[0], /Known: auth, transactions/);
  });

  test('only unknown names loads every tool rather than none', () => {
    const { tools, selected, warnings } = filterToolsets(merchant, 'prodcts');
    assert.equal(tools.length, merchant.length);
    assert.equal(selected, null);
    assert.match(warnings.at(-1), /every tool is loaded/);
  });

  test('a toolset with no tools for the role is a warning', () => {
    // Onboarding (invitations, reference data and introductions) is for ISVs and institutions; a merchant asking for it gets
    // told so. (Points of interaction were the example until merchants got their own POI tools.)
    const { tools, warnings } = filterToolsets(merchant, 'onboarding,shops');
    assert.ok(tools.every(t => toolsetOf(t.name) === 'shops'));
    assert.match(warnings[0], /toolset onboarding has no tools for this partner type/);
  });
});

describe('toolset documentation', () => {
  test('every place that lists the toolsets names all of them', () => {
    // The list is repeated for readers in four files; a toolset added here and not there is one a
    // user cannot discover.
    // Short names such as auth or data occur in ordinary prose, so the check is for the form each
    // file lists them in: backticked in the Markdown, the whole list in order elsewhere.
    const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    for (const file of ['README.md', 'docs/MCP-SETUP.md']) {
      const text = read(file);
      const missing = Object.keys(TOOLSETS).filter(name => !text.includes(`\`${name}\``));
      assert.deepEqual(missing, [], `${file} does not list these toolsets`);
    }
    for (const file of ['.env.example', 'server.json']) {
      assert.ok(read(file).includes(Object.keys(TOOLSETS).join(', ')), `${file} does not list the toolsets in order`);
    }
  });
});
