import axios from 'axios';
import { createJWTToken } from '../../core/auth/jwt-token.js';
import { createJWTForPartner } from '../../core/auth/jwt-factory.js';
import { createMinimizedJSON } from '../../core/utils/json-serializer.js';
import { getSandboxUrl, getProductionUrl } from '../../config/env.js';
import { describeApiError } from '../api-errors.js';
import { pathSegment } from '../path-segment.js';

/**
 * Product types
 */
export const PRODUCT_TYPES = {
  ITEM: 'ITEM',
  SERVICE: 'SERVICE'
};

/**
 * Price correction types for schedules
 */
export const PRICE_CORRECTION_TYPES = {
  DISCOUNT: 'DISCOUNT',
  INCREMENT: 'INCREMENT'
};

/**
 * Correction methods for schedules
 */
export const CORRECTION_TYPES = {
  PERCENTAGE: 'PERCENTAGE',
  VALUE: 'VALUE'
};

/**
 * Overlap priority options
 */
export const OVERLAP_PRIORITY = {
  LOWEST: 'LOWEST',
  HIGHEST: 'HIGHEST'
};

/**
 * QR code error correction levels
 */
export const QR_ERROR_CORRECTION = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  QUARTILE: 'QUARTILE',
  HIGH: 'HIGH'
};

/**
 * Image formats
 */
export const IMAGE_FORMATS = {
  PNG: 'PNG',
  SVG: 'SVG',
  JPG: 'JPG'
};

/**
 * Image types
 */
export const IMAGE_TYPES = {
  QR: 'QR',
  BARCODE: 'BARCODE'
};

/**
 * Barcode human readable locations
 */
export const BARCODE_LOCATIONS = {
  NONE: 'NONE',
  BOTTOM: 'BOTTOM',
  TOP: 'TOP'
};

/**
 * Create authentication headers based on partner type
 * @param {string} partnerType - merchant, isv, or payment_institution
 * @param {Object} authParams - Authentication parameters
 * @returns {Object} Headers for API request
 */
async function createAuthHeaders(partnerType, authParams) {
  const baseHeaders = {
    'Content-Type': 'application/json',
    'Api-Version': '1'
  };

  let tokenData;

  switch (partnerType) {
    case 'merchant':
    case 'payment_institution':
      // Standard JWT authentication
      tokenData = createJWTToken(
        authParams.partnerId,
        authParams.privateKey,
        authParams.requestBody
      );
      break;

    case 'isv':
      // ISV JWT with OAuth2
      tokenData = await createJWTForPartner({
        partnerId: authParams.isvPartnerId,
        privateKey: authParams.privateKey,
        merchantId: authParams.merchantPartnerId,
        oauth2Token: authParams.oauth2Token,
        requestBody: authParams.requestBody
      });
      break;

    default:
      throw new Error(`Unknown partner type: ${partnerType}`);
  }

  return {
    ...baseHeaders,
    'Authorization': `Bearer ${tokenData.token}`
  };
}

/**
 * Create authentication headers for multipart/form-data requests
 */
async function createMultipartAuthHeaders(partnerType, authParams) {
  const headers = await createAuthHeaders(partnerType, authParams);
  // Remove Content-Type to let axios set it with boundary for multipart
  delete headers['Content-Type'];
  return headers;
}

// ====================
// PRODUCT MANAGEMENT
// ====================

/**
 * Create a new product
 */
export async function createProduct({
  name,
  shortDescription,
  longDescription,
  sku,
  upc,
  shippable = 'FALSE',
  active = 'FALSE',
  shop,
  prData = {},
  prOptions = {},
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!name) {
    throw new Error('Product name is required');
  }

  const requestBody = {
    name,
    shippable,
    active
  };

  // Optional fields
  if (shop) requestBody.shop = shop;
  if (shortDescription) requestBody.shortDescription = shortDescription;
  if (longDescription) requestBody.longDescription = longDescription;
  if (sku) requestBody.sku = sku;
  if (upc) requestBody.upc = upc;
  if (Object.keys(prData).length > 0) requestBody.prData = prData;
  if (Object.keys(prOptions).length > 0) requestBody.prOptions = prOptions;

  const minimizedBody = createMinimizedJSON(requestBody);
  const headers = await createAuthHeaders(partnerType, { ...authParams, requestBody: minimizedBody });
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.post(
      `${baseUrl}/products`,
      minimizedBody,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products`,
        method: 'POST',
        requestBody: minimizedBody,
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'create product');
  }
}

/**
 * Get list of products
 */
export async function getProducts({
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.get(
      `${baseUrl}/products`,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products`,
        method: 'GET',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'get products');
  }
}

/**
 * Get product information by ID
 */
export async function getProduct({
  productId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }

  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.get(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}`,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}`,
        method: 'GET',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'get product');
  }
}

const present = value => value !== undefined && value !== null;
const compact = obj => Object.fromEntries(Object.entries(obj).filter(([, value]) => present(value)));
/** compact, and null when nothing is left, so an empty nested object is not sent. */
const compactOrNothing = obj => {
  const kept = compact(obj || {});
  return Object.keys(kept).length > 0 ? kept : undefined;
};

/**
 * Update product: a PATCH carrying only what the caller gave.
 *
 * payware keeps every stored value the request leaves out (server ProductService.update since
 * 2026-11-11, d3ee6ae3): the flags, type, price, currency, time zone, time to live, overlap priority
 * and options. The active period follows the request's dates: with neither date it stays as stored;
 * with one or both it is worked out from them as on create, so a start before today is refused
 * (ERR_INVALID_ACTIVE_FROM_DATE).
 *
 * Until 2.2.0 this read the product and sent it whole, because the server reset what a request left
 * out. That echoed the stored start date, which the server refuses once it is in the past, so the
 * update failed for every product that had already started. Nothing is read now.
 */
export async function updateProduct({
  productId,
  name,
  shortDescription,
  longDescription,
  sku,
  upc,
  shippable,
  quickPay,
  active,
  shop,
  prData = {},
  prOptions = {},
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }

  const requestBody = compact({
    name, shop, shortDescription, longDescription, sku, upc, shippable, quickPay, active,
    prData: compactOrNothing(prData),
    prOptions: compactOrNothing(prOptions)
  });

  const minimizedBody = createMinimizedJSON(requestBody);
  const headers = await createAuthHeaders(partnerType, { ...authParams, requestBody: minimizedBody });
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.patch(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}`,
      minimizedBody,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}`,
        method: 'PATCH',
        requestBody: minimizedBody,
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'update product');
  }
}

/**
 * Delete product
 */
export async function deleteProduct({
  productId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }

  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.delete(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}`,
      { headers }
    );

    return {
      success: true,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}`,
        method: 'DELETE',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'delete product');
  }
}

/**
 * Generate product image (QR code or barcode)
 */
export async function getProductImage({
  productId,
  type = IMAGE_TYPES.QR,
  qrOptions = {},
  barOptions = {},
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }

  const requestBody = {
    type
  };

  if (type === IMAGE_TYPES.QR && Object.keys(qrOptions).length > 0) {
    requestBody.qrOptions = qrOptions;
  }
  if (type === IMAGE_TYPES.BARCODE && Object.keys(barOptions).length > 0) {
    requestBody.barOptions = barOptions;
  }

  const minimizedBody = createMinimizedJSON(requestBody);
  const headers = await createAuthHeaders(partnerType, { ...authParams, requestBody: minimizedBody });
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.post(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/image`,
      minimizedBody,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/image`,
        method: 'POST',
        requestBody: minimizedBody,
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'get product image');
  }
}

// ====================
// PRICE SCHEDULES
// ====================

/**
 * Create price schedule for a product
 */
export async function createPriceSchedule({
  productId,
  description,
  priceCorrection = PRICE_CORRECTION_TYPES.DISCOUNT,
  correctionType = CORRECTION_TYPES.PERCENTAGE,
  correctionValue = '0.00',
  dateFrom,
  dateTo,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }

  const requestBody = {
    priceCorrection,
    correctionType,
    correctionValue
  };

  if (description) requestBody.description = description;
  if (dateFrom) requestBody.dateFrom = dateFrom;
  if (dateTo) requestBody.dateTo = dateTo;

  const minimizedBody = createMinimizedJSON(requestBody);
  const headers = await createAuthHeaders(partnerType, { ...authParams, requestBody: minimizedBody });
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.post(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules`,
      minimizedBody,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules`,
        method: 'POST',
        requestBody: minimizedBody,
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'create price schedule');
  }
}

/**
 * Get product schedules
 */
export async function getProductSchedules({
  productId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }

  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.get(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules`,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules`,
        method: 'GET',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'get product schedules');
  }
}

/**
 * Get schedule information
 */
export async function getSchedule({
  productId,
  scheduleId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }
  if (!scheduleId) {
    throw new Error('scheduleId is required');
  }

  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.get(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules/${pathSegment(scheduleId, 'scheduleId')}`,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules/${pathSegment(scheduleId, 'scheduleId')}`,
        method: 'GET',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'get schedule');
  }
}

/**
 * Update price schedule
 */
export async function updatePriceSchedule({
  productId,
  scheduleId,
  description,
  priceCorrection,
  correctionType,
  correctionValue,
  dateFrom,
  dateTo,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }
  if (!scheduleId) {
    throw new Error('scheduleId is required');
  }

  // Only what the caller gave: payware keeps every stored value the request leaves out (server
  // ScheduleService since 2026-11-11, d3ee6ae3). With neither date the period stays as stored; with one
  // or both it is worked out as on create. Until 2.2.0 this read the product and the schedule and sent
  // the schedule whole, echoing a start date the server refuses once it is in the past.
  const requestBody = compact({ description, priceCorrection, correctionType, correctionValue, dateFrom, dateTo });

  const minimizedBody = createMinimizedJSON(requestBody);
  const headers = await createAuthHeaders(partnerType, { ...authParams, requestBody: minimizedBody });
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.patch(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules/${pathSegment(scheduleId, 'scheduleId')}`,
      minimizedBody,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules/${pathSegment(scheduleId, 'scheduleId')}`,
        method: 'PATCH',
        requestBody: minimizedBody,
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'update schedule');
  }
}

/**
 * Delete price schedule
 */
export async function deletePriceSchedule({
  productId,
  scheduleId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }
  if (!scheduleId) {
    throw new Error('scheduleId is required');
  }

  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.delete(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules/${pathSegment(scheduleId, 'scheduleId')}`,
      { headers }
    );

    return {
      success: true,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/schedules/${pathSegment(scheduleId, 'scheduleId')}`,
        method: 'DELETE',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'delete schedule');
  }
}

// ====================
// AUDIO/SOUNDBITE MANAGEMENT
// ====================

/**
 * Register audio file for a product
 */
export async function registerAudio({
  productId,
  audioFile,
  audioPath,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }
  if (!audioFile && !audioPath) {
    throw new Error('Either audioFile buffer or audioPath is required');
  }

  // Node 18's own FormData and Blob: the form-data package this used was never a declared dependency.
  const formData = new FormData();

  if (audioFile) {
    formData.append('file', new Blob([audioFile]), 'audio');
  } else if (audioPath) {
    const { readFileSync } = await import('fs');
    const { basename } = await import('path');
    formData.append('file', new Blob([readFileSync(audioPath)]), basename(audioPath));
  }

  const headers = await createMultipartAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.post(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios/upload`,
      formData,
      {
        // axios sets the multipart Content-Type with its boundary for a native FormData
        headers
      }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios/upload`,
        method: 'POST',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'register audio');
  }
}

/**
 * Get product audios
 */
export async function getProductAudios({
  productId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }

  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.get(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios`,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios`,
        method: 'GET',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'get product audios');
  }
}

/**
 * Get audio information
 */
export async function getAudio({
  productId,
  audioId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }
  if (!audioId) {
    throw new Error('audioId is required');
  }

  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.get(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios/${pathSegment(audioId, 'audioId')}`,
      { headers }
    );

    return {
      success: true,
      data: response.data,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios/${pathSegment(audioId, 'audioId')}`,
        method: 'GET',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'get audio');
  }
}

/**
 * Update audio information
 */
export async function updateAudio({
  productId,
  audioId,
  title,
  newProductId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }
  if (!audioId) {
    throw new Error('audioId is required');
  }

  // PATCH is metadata only. The server refuses a different productId there with
  // ERR_AUDIO_REASSIGN_FORBIDDEN and moves an audio through POST .../{id}/transfer instead
  // (AudioService.update), so a rename and a move are two calls. The rename goes first: if the move
  // is then refused, the title the caller asked for is still applied.
  const move = newProductId !== undefined && newProductId !== productId;
  if (title === undefined && !move) {
    throw new Error('Nothing to update: provide a title, or a newProductId different from productId');
  }

  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();
  const audioUrl = `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios/${pathSegment(audioId, 'audioId')}`;

  const send = async (method, url, requestBody, operation) => {
    const minimizedBody = createMinimizedJSON(requestBody);
    const headers = await createAuthHeaders(partnerType, { ...authParams, requestBody: minimizedBody });
    try {
      const response = await axios[method](url, minimizedBody, { headers });
      return {
        success: true,
        data: response.data,
        requestInfo: {
          url,
          method: method.toUpperCase(),
          requestBody: minimizedBody,
          statusCode: response.status
        }
      };
    } catch (error) {
      throw describeApiError(error, operation);
    }
  };

  let result;
  if (title !== undefined) {
    result = await send('patch', audioUrl, { title }, 'update audio');
  }
  if (move) {
    result = await send('post', `${audioUrl}/transfer`, { targetProductId: newProductId }, 'transfer audio');
  }
  return result;
}

/**
 * Delete audio
 */
export async function deleteAudio({
  productId,
  audioId,
  partnerType,
  useSandbox = true,
  ...authParams
}) {
  if (!productId) {
    throw new Error('productId is required');
  }
  if (!audioId) {
    throw new Error('audioId is required');
  }

  const headers = await createAuthHeaders(partnerType, authParams);
  const baseUrl = useSandbox ? getSandboxUrl() : getProductionUrl();

  try {
    const response = await axios.delete(
      `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios/${pathSegment(audioId, 'audioId')}`,
      { headers }
    );

    return {
      success: true,
      requestInfo: {
        url: `${baseUrl}/products/${pathSegment(productId, 'productId')}/audios/${pathSegment(audioId, 'audioId')}`,
        method: 'DELETE',
        statusCode: response.status
      }
    };
  } catch (error) {
    throw describeApiError(error, 'delete audio');
  }
}