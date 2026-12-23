import { CHANGES, READS } from '../tool-annotations.js';
import { CATEGORIES_FIELD } from '../categories/field.js';

/**
 * The media plan of a campaign and its results, served by MediaPlanController. The specs are part of placementTools
 * (tools.js), which builds them for either role.
 *
 * The plan goes as JSON, by the same rules as the Excel template: a tool that reads an agency's own plan can fill it.
 */

export const MEDIA = [
  'TV', 'RADIO', 'STREAMING', 'CTV', 'BVOD', 'PODCAST', 'CINEMA', 'OUTDOOR', 'TRANSIT', 'PRINT', 'BROCHURE', 'FLYER', 'SAMPLING',
  'IN_STORE', 'PACKAGING', 'EVENT', 'ONLINE', 'SOCIAL', 'EMAIL', 'SMS', 'OTHER'
];

const text = (description, maxLength) => ({ type: 'string', description, ...(maxLength && { maxLength }) });
const number = (description) => ({ type: 'number', minimum: 0, description });
const date = (description) => ({ type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description });
const time = (description) => ({ type: 'string', pattern: '^\\d{2}:\\d{2}(:\\d{2})?$', description });
const oneOf = (values, description) => ({ type: 'string', enum: values, description });
const TYPE = oneOf(['PAID', 'BONUS', 'COMPENSATION'], 'Default PAID. BONUS and COMPENSATION cost nothing unless netCost says otherwise');

const BUY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    name: text('Name of the buy, unique in the campaign. Airings and activities refer to it, and a new version of the plan finds the buy by it', 100),
    seller: text('Who sells the space or time: broadcaster, publisher, outdoor company, platform', 100),
    medium: oneOf(MEDIA, 'What was bought'),
    country: { type: 'string', pattern: '^[A-Z]{2}$', description: 'ISO 3166-1 alpha-2 code of the country' },
    timeZone: text('IANA time zone of its dates and times, e.g. Europe/Berlin'),
    boughtBy: oneOf(['POINTS', 'IMPRESSIONS', 'PLAYS', 'CLICKS', 'VIEWS', 'RESULTS', 'SALES_SHARE', 'FIXED'],
      'What the price pays for: rating points (GRP or TRP), impressions, single airings or plays, clicks, views, results, a share of sales, or a fixed price for all of it'),
    nightAirings: oneOf(['CALENDAR', 'BROADCAST_DAY'],
      'How the plan dates airings from 00:00 to 05:59: CALENDAR, their real date, or BROADCAST_DAY, the date of the evening before. Required when the buy has airings. Ask when the plan does not say'),
    bookedQuantity: number('How many units were bought, in the unit of boughtBy, without bonus. Impressions one by one, not in thousands. Not for FIXED'),
    unitPrice: number('Net price of one unit: of 1,000 for IMPRESSIONS, a percentage for SALES_SHARE. Not for FIXED'),
    netBudget: number('Net total: after discounts, before agency commission and VAT'),
    currency: { type: 'string', pattern: '^[A-Z]{3}$', description: 'ISO 4217. Required with any price or cost' },
    guaranteed: { type: 'boolean', description: 'Whether the seller owes the booked quantity. Leave out when not stated' },
    chargedOn: oneOf(['BOOKED', 'DELIVERED'], 'Whether the price is for what was ordered (the default) or for what was delivered'),
    targetGroup: text('The audience of the points or impressions, as the seller names it, e.g. A18-49. Required for POINTS', 50),
    targetGroupSize: { type: 'integer', minimum: 1, description: 'People in the target group, in thousands' },
    pointsBasis: oneOf(['AS_AIRED', 'SEC30'], 'SEC30 when points are counted as if every ad were 30 seconds long. Default AS_AIRED'),
    audienceSource: text('Who measures the audience', 50),
    externalRef: text('Reference of the order or contract', 100)
  },
  required: ['name', 'seller', 'medium', 'country', 'timeZone', 'boughtBy']
};

const WHERE = {
  buy: text('Name of the buy it belongs to', 100),
  productId: { type: 'string', pattern: '^pr[0-9A-Za-z]{8}$', description: 'The advertised product (pr + 8 characters). Not needed with placementId' },
  channel: text('Channel, station, website, publication, network or address. Not needed with placementId', 100),
  placementId: { type: 'string', pattern: '^pl[0-9A-Za-z]{8}$', description: 'An existing placement of the campaign. Without it the plan finds one by product, channel and medium, or creates it with the usual carrier of its medium: SOUNDBITE for media with sound, LINK for ONLINE, SOCIAL and EMAIL, SMS for SMS, QR for the rest. Change it with the placement update tool' }
};

const AIRING = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ...WHERE,
    airDate: date('YYYY-MM-DD, by the nightAirings rule of the buy'),
    startTime: time('HH:MM, 00:00 to 29:59. 24:00 or later is the night after airDate'),
    endTime: time('End of the programme or time band. Leave out when startTime is the exact time'),
    actualTime: time('When it really aired, from the seller\'s report. Payments are then credited by it'),
    programme: text('Programme it airs in or beside', 150),
    lengthSeconds: { type: 'number', minimum: 1, maximum: 3600, description: 'Length of the ad' },
    creative: text('Version of the ad, best the code the seller uses', 100),
    categories: CATEGORIES_FIELD,
    plannedRating: { type: 'number', minimum: 0, maximum: 100, description: 'Rating in the target group, not adjusted for length' },
    deliveredRating: { type: 'number', minimum: 0, maximum: 100, description: 'Rating measured after the airing' },
    plannedImpressions: { type: 'integer', minimum: 0, description: 'Impressions planned for this airing' },
    deliveredImpressions: { type: 'integer', minimum: 0, description: 'Impressions measured after the airing' },
    lengthIndex: number('Price index of the length, in percent of 30 seconds. Needed with pointsBasis SEC30'),
    netCost: number('Net cost of this airing. Leave out when only a unit price or a total is known'),
    type: TYPE,
    breakPosition: text('FIRST, SECOND, THIRD, BEFORE_LAST, LAST or a number'),
    status: oneOf(['PLANNED', 'AIRED', 'CANCELLED'], 'Left out: AIRED with an actualTime, PLANNED without'),
    flightId: text('The activity this airing fulfils: cost and booked quantity then come from there', 100),
    spotId: text('An ID that stays the same in every version of the plan. Without it an airing moved to another time is one cancelled and one added', 100)
  },
  required: ['buy', 'airDate', 'startTime']
};

const ACTIVITY = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ...WHERE,
    startDate: date('First day, YYYY-MM-DD'),
    endDate: date('Last day, YYYY-MM-DD, at most 366 days after the first'),
    medium: oneOf(MEDIA, 'When it differs from the medium of the buy'),
    format: text('e.g. billboard or banner', 50),
    creative: text('Version of the ad', 100),
    categories: CATEGORIES_FIELD,
    location: text('City, region or address', 100),
    daysAndHours: text('Days and hours as ordered. Shown, not calculated with', 100),
    bookedQuantity: number('In the unit of the buy. Not for FIXED'),
    deliveredQuantity: number('What was delivered until now, in the unit of the buy'),
    netCost: number('Net cost in the currency of the buy'),
    type: TYPE,
    flightId: text('An ID that stays the same in every version of the plan. Needed when airings refer to the activity', 100)
  },
  required: ['buy', 'startDate', 'endDate']
};

const PLAN_FIELDS = {
  buys: { type: 'array', minItems: 1, items: BUY, description: 'The media buys. Each replaces the buy of the same name completely; buys not named here stay as they are' },
  spots: { type: 'array', items: AIRING, description: 'Airings with a date and a time. Spots and flights together, at most 5,000' },
  flights: { type: 'array', items: ACTIVITY, description: 'Activities over a period: posters, digital, print, or airtime the seller schedules' }
};

const enc = encodeURIComponent;
const plan = (a) => `/campaigns/${enc(a.campaignId)}/media-plan`;
const body = (a) => Object.fromEntries(Object.keys(PLAN_FIELDS).filter(k => a[k] !== undefined).map(k => [k, a[k]]));

/** The specs, given the campaign's ID parameter. */
export const mediaPlanSpecs = (CAMPAIGN_ID) => [
  {
    name: 'payware_campaigns_list_campaign_placements',
    annotations: READS,
    title: 'Placements of the campaign',
    description: 'The placements of a campaign, across products, by name.\n\n**Endpoint:** GET /campaigns/{campaignId}/placements',
    properties: { campaignId: CAMPAIGN_ID },
    required: ['campaignId'],
    request: (a) => ({ method: 'GET', path: `/campaigns/${enc(a.campaignId)}/placements` })
  },
  {
    name: 'payware_campaigns_get_media_plan',
    annotations: READS,
    title: 'Media plan',
    description: 'The media plan of a campaign: its version (0 when there is none), the media buys with what they cost and deliver, totals by buy and channel, activities over a period, and one page of airings.\n\n**Endpoint:** GET /campaigns/{campaignId}/media-plan',
    properties: {
      campaignId: CAMPAIGN_ID,
      buy: text('Only this media buy, by name'),
      channel: text('Only this channel or site'),
      status: oneOf(['PLANNED', 'AIRED', 'CANCELLED'], 'Default: all but the cancelled ones'),
      placementId: { ...WHERE.placementId, description: 'Only this placement (pl + 8 characters)' },
      from: date('First air date, YYYY-MM-DD'),
      to: date('Last air date, YYYY-MM-DD, included'),
      page: { type: 'integer', minimum: 0, description: 'Page of airings, from 0' },
      size: { type: 'integer', minimum: 1, maximum: 500, description: 'Airings per page. Default 100' }
    },
    required: ['campaignId'],
    request: (a) => ({
      method: 'GET', path: plan(a),
      query: { buy: a.buy, channel: a.channel, status: a.status, placementId: a.placementId, from: a.from, to: a.to, page: a.page, size: a.size }
    })
  },
  {
    name: 'payware_campaigns_check_media_plan',
    annotations: READS,
    title: 'What the media plan would change (nothing is saved)',
    description: 'Check a media plan before applying it. Answers wrong values one by one, net totals and figures per buy to compare with the agency\'s own plan, how airings after midnight were understood, what would be added, changed and cancelled, new placements and category values, warnings, and `version`, which payware_campaigns_apply_media_plan needs. Saves nothing. Leave out what the plan does not state rather than guess it.\n\n**Endpoint:** PUT /campaigns/{campaignId}/media-plan?dryRun=true (PRM plan)',
    properties: { campaignId: CAMPAIGN_ID, ...PLAN_FIELDS },
    required: ['campaignId', 'buys'],
    request: (a) => ({ method: 'PUT', path: plan(a), query: { dryRun: true }, body: body(a) })
  },
  {
    name: 'payware_campaigns_apply_media_plan',
    annotations: CHANGES,
    title: 'Media plan applied',
    description: 'Apply a media plan, all or nothing. **Each buy it names is replaced completely**: an airing or activity of that buy which is no longer listed is cancelled. Check it first with payware_campaigns_check_media_plan, show the person the net total and what changes, and pass the version of that answer. 409 ERR_MEDIA_PLAN_CHANGED: someone changed the plan since, so check again. 409 ERR_MEDIA_PLAN_REPLACES_RULES: a placement has airing rules, which only replaceRules true removes.\n\n**Endpoint:** PUT /campaigns/{campaignId}/media-plan (PRM plan)',
    properties: {
      campaignId: CAMPAIGN_ID,
      expectedVersion: { type: 'integer', minimum: 0, description: 'The version the check answered; 0 when the campaign has no plan' },
      replaceRules: { type: 'boolean', description: 'true deletes the airing rules of the placements the plan covers. Default false' },
      ...PLAN_FIELDS
    },
    required: ['campaignId', 'expectedVersion', 'buys'],
    request: (a) => ({
      method: 'PUT', path: plan(a), query: { expectedVersion: a.expectedVersion, replaceRules: a.replaceRules }, body: body(a)
    })
  },
  {
    name: 'payware_campaigns_cancel_airing',
    annotations: CHANGES,
    title: 'Airing cancelled',
    description: 'Cancel one airing of the media plan. It stays in the plan with status CANCELLED, as a new version, and payments are no longer credited to it. An ISV cannot cancel one whose buy also pays for a product outside its shops (404).\n\n**Endpoint:** DELETE /campaigns/{campaignId}/media-plan/spots/{spotId} (PRM plan)',
    properties: {
      campaignId: CAMPAIGN_ID,
      airingId: { type: 'integer', minimum: 1, description: 'The id of the airing in payware_campaigns_get_media_plan, not its spotId' }
    },
    required: ['campaignId', 'airingId'],
    request: (a) => ({ method: 'DELETE', path: `${plan(a)}/spots/${enc(a.airingId)}` })
  },
  {
    name: 'payware_campaigns_list_media_plan_versions',
    annotations: READS,
    title: 'Versions of the media plan',
    description: 'Every version of a campaign\'s media plan, the latest first: when and by whom it was applied, and how many airings and activities it added, changed and cancelled. An ISV is told only the number, source and time of a version it did not apply.\n\n**Endpoint:** GET /campaigns/{campaignId}/media-plan/imports',
    properties: { campaignId: CAMPAIGN_ID },
    required: ['campaignId'],
    request: (a) => ({ method: 'GET', path: `${plan(a)}/imports` })
  },
  {
    name: 'payware_campaigns_get_media_plan_version',
    annotations: READS,
    title: 'Version of the media plan',
    description: 'One version of a campaign\'s media plan with each change it made, old and new values side by side. An ISV reads only the versions it applied (403 ERR_SHOP_NOT_IN_SCOPE).\n\n**Endpoint:** GET /campaigns/{campaignId}/media-plan/imports/{version}',
    properties: { campaignId: CAMPAIGN_ID, version: { type: 'integer', minimum: 1, description: 'The version' } },
    required: ['campaignId', 'version'],
    request: (a) => ({ method: 'GET', path: `${plan(a)}/imports/${enc(a.version)}` })
  },
  {
    name: 'payware_campaigns_get_campaign_results',
    annotations: READS,
    title: 'Results of the campaign against its cost',
    description: 'What a campaign brought against what its media plan cost: offers shown, payments and sales made through payware, net cost, cost per payment and sales per unit of cost, in total, per media buy and by one breakdown. A cost that is not known is left out and named in buysWithoutCost, never counted as zero. A payment that came while several channels of the campaign were on air counts for the campaign and for no single channel (severalChannels). Sales paid in another way are not included, so this is not the campaign\'s whole effect. recalculating true means the figures can still change.\n\n**Endpoint:** GET /campaigns/{campaignId}/results (PRM plan)',
    properties: {
      campaignId: CAMPAIGN_ID,
      from: text('Start: YYYY-MM-DD, the start of that day in the time zone of the campaign, or an ISO-8601 instant. Default: the first day of the campaign or its plan'),
      to: text('End, exclusive, in the same forms. Default: now'),
      breakdown: oneOf(['PRODUCT', 'BUY', 'CHANNEL', 'PLACEMENT', 'PROGRAMME', 'CREATIVE', 'DAY', 'WEEKDAY', 'HOUR', 'WEEKDAY_HOUR', 'AIRING', 'CATEGORY'],
        'Adds rows by this. Days and hours are of the payment and show no cost'),
      categoryId: { type: 'string', pattern: '^ct[0-9A-Za-z]{8}$', description: 'With breakdown CATEGORY: a category of placements, products or campaigns (ct + 8 characters)' }
    },
    required: ['campaignId'],
    request: (a) => ({
      method: 'GET', path: `/campaigns/${enc(a.campaignId)}/results`,
      query: { from: a.from, to: a.to, breakdown: a.breakdown, category: a.categoryId }
    })
  }
];
