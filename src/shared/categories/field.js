/**
 * The `categories` field of a product, a campaign and a placement: category name to value name.
 * One definition, because the server reads it by one rule wherever it stands (CategoryService.apply).
 */
export const CATEGORIES_FIELD = {
  type: 'object',
  additionalProperties: { type: ['string', 'null'], maxLength: 50 },
  description: 'The merchant\'s own categories for this kind of item, category name to value name, e.g. {"Season": "Winter"}. A category left out keeps its value, null takes its value off, a value the category does not have yet is added to it, and an unknown category is refused (404 ERR_MISSING_CATEGORY). Changing them needs the merchant\'s PRM plan (403 ERR_CAPABILITY_NOT_ALLOWED below it). payware_categories_list_categories shows them'
};
