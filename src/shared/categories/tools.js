import { CHANGES, CREATES, READS } from '../tool-annotations.js';
import { defineTool, pick } from '../placements/tools.js';

/**
 * Categories: a merchant's own ways to group its products, shops, campaigns and placements, and their
 * values.
 *
 * Built once for either role, like the placement tools, and served by CategoryController. An ISV
 * acting for a merchant reads the categories and gives values to the products and placements of its
 * shops and to the campaigns it can see, never to the shops themselves; only
 * the merchant changes the categories themselves (403 ERR_CATEGORIES_MERCHANT_ONLY), so an ISV is not
 * offered the tools that would always be refused.
 */

const KINDS = ['PRODUCT', 'SHOP', 'CAMPAIGN', 'PLACEMENT'];

const CATEGORY_ID = {
  type: 'string',
  description: "The category's ID: ct + 8 letters or digits, e.g. ct7e4rCToG",
  pattern: '^ct[0-9A-Za-z]{8}$'
};
const VALUE_ID = {
  type: 'string',
  description: "The value's ID: cv + 8 letters or digits, e.g. cv7e4rCToG",
  pattern: '^cv[0-9A-Za-z]{8}$'
};
const NAME = { type: 'string', minLength: 1, maxLength: 50 };

const ISV_NOTE = "\n\n**Acting for a merchant:** you read all of the merchant's categories, without the number of items, and give values to the products and placements of your shops and to the campaigns you can see, never to the shops themselves (403 ERR_CATEGORIES_MERCHANT_ONLY). A value the category does not have yet is added, and an archived one restored, when you give it by name; creating, renaming, archiving and merging are the merchant's. The merchant's plan applies, not yours.";

const enc = encodeURIComponent;

const SPECS = [
  {
    name: 'payware_categories_list_categories',
    annotations: READS,
    title: 'Categories',
    description: 'List the merchant\'s categories with their values. A category, such as Season, is for one kind of item and holds values, such as Winter. Each item has at most one value in each category, so sales can be compared by value without counting a payment twice.\n\n**Endpoint:** GET /categories (every plan)',
    properties: {
      appliesTo: { type: 'string', enum: KINDS, description: 'Only the categories for this kind of item. Default: all' },
      archived: { type: 'boolean', description: 'true also lists archived categories and values. Default false' }
    },
    request: (a) => ({ method: 'GET', path: '/categories', query: { appliesTo: a.appliesTo, archived: a.archived } })
  },
  {
    name: 'payware_categories_create_category',
    merchantOnly: true,
    annotations: CREATES,
    title: 'Category created',
    description: 'Create a category for one kind of item. It has no values yet: add them with payware_categories_create_value, or by giving an item a new value. Up to 10 categories in use for each kind of item; archived ones do not count.\n\n**Endpoint:** POST /categories (PRM plan)',
    properties: {
      name: { ...NAME, description: 'The category\'s name, up to 50 characters, unique for the same kind of item, ignoring case. It must not name a person' },
      appliesTo: { type: 'string', enum: KINDS, description: 'What the category is for. It cannot be changed later' }
    },
    required: ['name', 'appliesTo'],
    request: (a) => ({ method: 'POST', path: '/categories', body: { name: a.name, appliesTo: a.appliesTo } })
  },
  {
    name: 'payware_categories_update_category',
    merchantOnly: true,
    annotations: CHANGES,
    title: 'Category updated',
    description: 'Rename, archive or restore a category. What is left out stays as it is. An archived category disappears with all its values from choice and analysis; its items keep their values, and restoring it brings them back.\n\n**Endpoint:** PUT /categories/{categoryId} (PRM plan)',
    properties: {
      categoryId: CATEGORY_ID,
      name: { ...NAME, description: 'A new name, up to 50 characters' },
      archived: { type: 'boolean', description: 'true archives the category, false restores it' }
    },
    required: ['categoryId'],
    request: (a) => ({ method: 'PUT', path: `/categories/${enc(a.categoryId)}`, body: pick(a, { name: 1, archived: 1 }) })
  },
  {
    name: 'payware_categories_create_value',
    merchantOnly: true,
    annotations: CREATES,
    title: 'Value added',
    description: 'Add a value to a category. Up to 50 values in use in a category; archived ones do not count. The answer is the whole category.\n\n**Endpoint:** POST /categories/{categoryId}/values (PRM plan)',
    properties: {
      categoryId: CATEGORY_ID,
      name: { ...NAME, description: 'The value\'s name, up to 50 characters, unique in the category, ignoring case. It must not name a person' }
    },
    required: ['categoryId', 'name'],
    request: (a) => ({ method: 'POST', path: `/categories/${enc(a.categoryId)}/values`, body: { name: a.name } })
  },
  {
    name: 'payware_categories_update_value',
    merchantOnly: true,
    annotations: CHANGES,
    title: 'Value updated',
    description: 'Rename, archive or restore a value. What is left out stays as it is. The items of an archived value count as having no value until it is restored. The answer is the whole category.\n\n**Endpoint:** PUT /categories/{categoryId}/values/{valueId} (PRM plan)',
    properties: {
      categoryId: CATEGORY_ID,
      valueId: VALUE_ID,
      name: { ...NAME, description: 'A new name, up to 50 characters' },
      archived: { type: 'boolean', description: 'true archives the value, false restores it' }
    },
    required: ['categoryId', 'valueId'],
    request: (a) => ({
      method: 'PUT',
      path: `/categories/${enc(a.categoryId)}/values/${enc(a.valueId)}`,
      body: pick(a, { name: 1, archived: 1 })
    })
  },
  {
    name: 'payware_categories_merge_value',
    merchantOnly: true,
    annotations: CHANGES,
    title: 'Values merged',
    description: 'Move every item of one value to another value of the same category, and archive the emptied one. For two values that mean the same, such as Winter and winter 26. **It cannot be undone.**\n\n**Endpoint:** POST /categories/{categoryId}/values/{valueId}/merge (PRM plan)',
    properties: {
      categoryId: CATEGORY_ID,
      valueId: { ...VALUE_ID, description: 'The value to empty and archive (cv + 8 characters)' },
      intoValueId: { ...VALUE_ID, description: 'The value that receives its items (cv + 8 characters)' }
    },
    required: ['categoryId', 'valueId', 'intoValueId'],
    request: (a) => ({
      method: 'POST',
      path: `/categories/${enc(a.categoryId)}/values/${enc(a.valueId)}/merge`,
      body: { intoValueId: a.intoValueId }
    })
  },
  {
    name: 'payware_categories_assign_value',
    annotations: CHANGES,
    title: 'Value given',
    description: 'Give up to 500 items one value of a category, or take its value off them, all or nothing. An item\'s previous value in that category is replaced. Name exactly one of valueId, value and remove. The answer says how many items changed.\n\n**Endpoint:** POST /categories/{categoryId}/assignments (PRM plan)',
    properties: {
      categoryId: CATEGORY_ID,
      items: {
        type: 'array',
        items: { type: 'string' },
        minItems: 1,
        maxItems: 500,
        description: 'The items, all of the category\'s kind: product IDs, shop codes, campaign IDs or placement IDs'
      },
      valueId: VALUE_ID,
      value: { ...NAME, description: 'The value by its name; a name the category does not have yet is added to it' },
      remove: { type: 'boolean', description: 'true takes the category\'s value off the items' }
    },
    required: ['categoryId', 'items'],
    request: (a) => ({
      method: 'POST',
      path: `/categories/${enc(a.categoryId)}/assignments`,
      body: pick(a, { items: 1, valueId: 1, value: 1, remove: 1 })
    })
  }
];

/**
 * The category tools for a role.
 * @param {'merchant'|'isv'} role
 * @returns {Array} tool definitions
 */
export function categoryTools(role) {
  return SPECS
    .filter(spec => role === 'merchant' || !spec.merchantOnly)
    .map(spec => defineTool(role, spec, { isv: ISV_NOTE }));
}
