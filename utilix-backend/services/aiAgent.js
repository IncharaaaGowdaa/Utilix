import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";

dotenv.config();

const DEFAULT_GOOGLE_MODEL = "gemini-2.5-flash";
const GOOGLE_MODEL = process.env.GOOGLE_AI_MODEL || DEFAULT_GOOGLE_MODEL;
const apiKey = process.env.GOOGLE_API_KEY;
if (!apiKey) {
  throw new Error("Environment variable GOOGLE_API_KEY must be defined.");
}

const aiClient = new GoogleGenAI({
  apiKey
});

console.log(`[aiAgent] Using Google Gemini model: ${GOOGLE_MODEL}`);

function parseJsonOutput(rawText) {
  const trimmed = String(rawText || "").trim();
  try {
    return JSON.parse(trimmed);
  } catch (parseError) {
    const jsonMatch = trimmed.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]);
    }
    throw new Error(`Unable to parse JSON response from AI agent: ${parseError.message}`);
  }
}

async function generateJsonResponse(prompt) {
  let response;
  try {
    response = await aiClient.models.generateContent({
      model: GOOGLE_MODEL,
      contents: prompt,
      config: { responseMimeType: "application/json" }
    });
  } catch (error) {
    const fallbackMessage = error?.message || String(error);
    throw new Error(`Gemini model request failed for model ${GOOGLE_MODEL}: ${fallbackMessage}`);
  }

  const rawText = response?.text || response?.candidates?.[0]?.content || "";

  return parseJsonOutput(rawText);
}

function normalizeExpiry(expiryInput) {
  if (!expiryInput) return null;
  if (typeof expiryInput === "number") {
    return expiryInput;
  }
  const parsed = Date.parse(String(expiryInput));
  if (!Number.isNaN(parsed)) {
    const milliseconds = parsed - Date.now();
    return Math.max(0, Math.ceil(milliseconds / 86400000));
  }
  return null;
}

function parseNumber(value) {
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string") {
    const match = value.match(/-?\d+(?:\.\d+)?/);
    return match ? Number(match[0]) : NaN;
  }
  return NaN;
}

function normalizeAvailability(availability = {}) {
  const rawUnits = availability.units ?? availability.availableUnits ?? availability.quantity ?? availability.capacity ?? 0;
  const units = Number.isFinite(parseNumber(rawUnits)) ? parseNumber(rawUnits) : 0;
  const region = availability.region ?? availability.location ?? "global";
  const expiresAt = availability.expiresAt ?? availability.expiryDate ?? null;
  const expiryDays = availability.expiryDays ?? normalizeExpiry(expiresAt) ?? null;

  return {
    ...availability,
    availableUnits: units,
    units,
    quantity: units,
    capacity: units,
    unitType: String(availability.unitType ?? "units").trim() || "units",
    region,
    expiresAt,
    expiryDays
  };
}

function buildAssetSearchSummary(asset) {
  const provider = String(asset.provider || "provider").trim();
  const resourceType = String(asset.resourceType || "asset").trim();
  const availability = normalizeAvailability(asset.availability);
  const units = availability.units ?? availability.availableUnits ?? availability.quantity ?? availability.capacity ?? "available units";
  const unitType = availability.unitType ?? "units";
  const region = availability.region ?? "global";
  const expiryDescription = availability.expiresAt
    ? `expires at ${availability.expiresAt}`
    : availability.expiryDays
    ? `expires in ${availability.expiryDays} days`
    : "expiry not specified";
  const price =
    availability.price ??
    asset.pricing?.suggestedPrice ??
    asset.pricing?.basePrice ??
    asset.pricing?.price ??
    "unpriced";

  return `${provider} ${resourceType} in ${region} with ${units} ${unitType} available, ${expiryDescription}, priced at ${price}.`;
}

function buildSearchPrompt(query, summaries) {
  const assetLines = summaries
    .map((summary, index) => `${index + 1}. id: ${summary.id}, description: ${summary.text}`)
    .join("\n");

  return `You are a Semantic Matching Engine. Compare a buyer query against a list of asset descriptions and rank the best matches.\n\nBuyer query: "${query}"\n\nAsset summaries:\n${assetLines}\n\nReturn only valid JSON with an object containing a \"matches\" array. Each match entry must have {\"id\": \"...\", \"score\": 0.0 to 1.0, \"reason\": \"...\"}.\n\nOnly include assets that are relevant and score them by semantic match quality.`;
}

export async function semanticRankAssets(query, assets) {
  if (!query || !Array.isArray(assets) || assets.length === 0) {
    return { matches: [] };
  }

  const summaries = assets.slice(0, 20).map((asset, index) => ({
    id: String(asset._id ?? asset.id ?? index),
    text: buildAssetSearchSummary(asset)
  }));

  const prompt = buildSearchPrompt(query, summaries);
  let parsed;

  try {
    parsed = await generateJsonResponse(prompt);
  } catch (error) {
    parsed = null;
  }

  const matches =
    Array.isArray(parsed?.matches) && parsed.matches.length
      ? parsed.matches
          .map((match) => ({
            id: String(match.id),
            score: Math.min(1, Math.max(0, Number(match.score ?? 0))),
            reason: String(match.reason ?? "").trim() || "Semantic relevance score."
          }))
          .filter((match) => match.id && !Number.isNaN(match.score))
      : summaries.map((summary, index) => ({
          id: summary.id,
          score: Number(((1 - index / summaries.length) * 0.45 + 0.25).toFixed(2)),
          reason: "Fallback ranking based on available asset order."
        }));

  return { matches };
}

export async function validateAndMinifyAsset(rawText) {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Raw text must be provided as a non-empty string.");
  }

  const prompt = `Parse the following seller submission into a compact JSON object. Provide only valid JSON with keys: provider, resourceType, availability, metadata.\n\nSeller submission:\n${rawText}\n\nThe availability block must include units or availableUnits, unitType, region, and expiresAt or expiryDays when available. Normalize quantity, capacity, or unit mentions into availability.units and availability.availableUnits.`;

  const parsed = await generateJsonResponse(prompt);

  if (!parsed.provider || !parsed.resourceType || !parsed.availability) {
    throw new Error("AI validation failed to extract required asset fields.");
  }

  const parsedAvailability = parsed.availability || {};
  return {
    provider: String(parsed.provider).trim(),
    resourceType: String(parsed.resourceType).trim(),
    metadata: parsed.metadata || {},
    availability: normalizeAvailability({
      ...parsedAvailability,
      availableUnits: parsedAvailability.availableUnits ?? parsedAvailability.units ?? parsedAvailability.quantity ?? parsedAvailability.capacity ?? 0,
      units: parsedAvailability.units ?? parsedAvailability.availableUnits ?? parsedAvailability.quantity ?? parsedAvailability.capacity ?? 0,
      region: parsedAvailability.region ?? parsedAvailability.location,
      expiresAt: parsedAvailability.expiresAt ?? parsedAvailability.expiryDate ?? null,
      expiryDays: parsedAvailability.expiryDays ?? normalizeExpiry(parsedAvailability.expiresAt ?? parsedAvailability.expiryDate) ?? null
    })
  };
}

export async function computeDynamicListing(asset, expirySignal = {}) {
  if (!asset || typeof asset !== "object") {
    throw new Error("Asset must be a valid object for pricing optimization.");
  }

  const expiryDays =
    expirySignal.expiryDays ||
    normalizeExpiry(asset.availability.expiresAt) ||
    asset.availability.expiryDays ||
    30;

  const prompt = `You are a FinOps optimizer. Given this asset JSON and an expiry window, compute a discount-adjusted recommended listing price, markdown percent, and reasoning. Output only JSON with keys: suggestedPrice, markdownPercent, basePrice, reason.\n\nAsset:${JSON.stringify(asset)}\n\nExpiryDays:${expiryDays}`;

  let optimized;
  try {
    optimized = await generateJsonResponse(prompt);
  } catch (error) {
    optimized = null;
  }

  const basePrice = Number(optimized?.basePrice ?? asset.metadata.estimatedBasePrice ?? asset.metadata.listPrice ?? 1);
  const markdownPercent = Number(optimized?.markdownPercent ?? Math.min(50, Math.max(10, Math.round(((30 - expiryDays) / 30) * 40 + 10))));
  const suggestedPrice = Number(optimized?.suggestedPrice ?? Math.max(1, Math.round(basePrice * (1 - markdownPercent / 100))));

  return {
    suggestedPrice,
    markdownPercent,
    basePrice,
    list: basePrice,
    retail: suggestedPrice,
    price: suggestedPrice,
    currency: "USD",
    reason:
      optimized?.reason ||
      `Auto-priced with a ${markdownPercent}% markdown for ${expiryDays} days until expiry.`
  };
}
