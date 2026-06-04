import crypto from "crypto";
import dns from "dns";
import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import morgan from "morgan";
import mongoose from "mongoose";
import { createClient } from "redis";
import Asset from "./models/Asset.js";
import authRoutes from "./routes/authRoutes.js";
import { validateAndMinifyAsset, computeDynamicListing, semanticRankAssets } from "./services/aiAgent.js";

dns.setServers(["8.8.8.8", "1.1.1.1"]);

dotenv.config();

const PORT = process.env.PORT || 4000;
const MONGODB_URI = process.env.MONGODB_URI;
const rawRedisUrl = process.env.UPSTASH_REDIS_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_TOKEN;

function normalizeRedisUrl(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return trimmed;
  if (/^redis(s)?:\/\//i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed.replace(/^https?:\/\//i, "rediss://");
  }
  return `redis://${trimmed}`;
}

const REDIS_URL = normalizeRedisUrl(rawRedisUrl);

if (!MONGODB_URI) {
  throw new Error("MONGODB_URI is required in the environment.");
}
if (!REDIS_URL || !REDIS_TOKEN) {
  throw new Error("UPSTASH_REDIS_URL and UPSTASH_REDIS_TOKEN are required in the environment.");
}

const app = express();
const router = express.Router();

app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(morgan("tiny"));

const redis = createClient({ url: REDIS_URL, password: REDIS_TOKEN });

async function startInfrastructure() {
  await mongoose.connect(MONGODB_URI, {
    autoIndex: true,
    serverSelectionTimeoutMS: 5000
  });

  redis.on("error", (err) => {
    console.error("Redis error:", err);
  });

  await redis.connect();
  console.log("Connected to MongoDB and Redis.");
}

const LOCK_PREFIX = "utilix:lock:";
const CHECKOUT_PREFIX = "utilix:checkout:";
const SEARCH_PREFIX = "utilix:search:";
const SEARCH_TTL = 300;

async function acquireLock(resourceId, ttlMillis = 5000) {
  const lockKey = `${LOCK_PREFIX}${resourceId}`;
  const token = `${Date.now()}-${crypto.randomUUID()}`;
  const result = await redis.set(lockKey, token, { NX: true, PX: ttlMillis });
  return result === "OK" ? token : null;
}

async function releaseLock(resourceId, token) {
  const lockKey = `${LOCK_PREFIX}${resourceId}`;
  const releaseScript = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    end
    return 0
  `;
  await redis.eval(releaseScript, { keys: [lockKey], arguments: [token] });
}

async function storeCheckoutToken(assetId, payload) {
  const checkoutKey = `${CHECKOUT_PREFIX}${assetId}`;
  const token = crypto.randomUUID();
  await redis.set(checkoutKey, JSON.stringify({ token, ...payload }), {
    EX: 3600
  });
  return token;
}

function createSearchCacheKey(query) {
  return `${SEARCH_PREFIX}${crypto.createHash("sha256").update(String(query).trim().toLowerCase()).digest("hex")}`;
}

async function getSearchCache(query) {
  const value = await redis.get(createSearchCacheKey(query));
  return value ? JSON.parse(value) : null;
}

async function setSearchCache(query, payload) {
  await redis.set(createSearchCacheKey(query), JSON.stringify(payload), {
    EX: SEARCH_TTL
  });
}

router.get("/health", (req, res) => {
  res.json({ status: "ok", service: "utilix-backend" });
});

router.get("/search", async (req, res, next) => {
  try {
    const query = String(req.query.q ?? "").trim();
    const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 10));

    if (!query) {
      return res.status(400).json({ error: "Query parameter q is required." });
    }

    const cached = await getSearchCache(query);
    if (cached) {
      return res.json({ fromCache: true, results: cached });
    }

    const assets = await Asset.find({ status: "listed" }).sort({ createdAt: -1 }).limit(30).lean();
    if (!assets.length) {
      await setSearchCache(query, []);
      return res.json({ fromCache: false, results: [] });
    }

    const { matches } = await semanticRankAssets(query, assets);
    const byId = new Map(matches.map((match) => [String(match.id), match]));

    const results = assets
      .map((asset) => {
        const id = String(asset._id ?? asset.id);
        const match = byId.get(id);
        return match
          ? {
              id,
              provider: asset.provider,
              resourceType: asset.resourceType,
              status: asset.status,
              pricing: asset.pricing,
              availability: asset.availability,
              score: match.score,
              reason: match.reason
            }
          : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    await setSearchCache(query, results);
    return res.json({ fromCache: false, results });
  } catch (error) {
    next(error);
  }
});

router.post("/verify-and-list", async (req, res, next) => {
  try {
    const { rawText, expiryDays = 30, sellerContact = {} } = req.body;
    if (!rawText || typeof rawText !== "string") {
      return res.status(400).json({ error: "rawText is required and must be a string." });
    }

    console.log("[/verify-and-list] Processing asset with AI classification...");
    const validated = await validateAndMinifyAsset(rawText);
    console.log("[/verify-and-list] AI validation successful:", { provider: validated.provider, resourceType: validated.resourceType });
    const pricing = await computeDynamicListing(validated, { expiryDays });
    console.log("[/verify-and-list] Dynamic pricing computed. Saving to database...");

    const asset = new Asset({
      provider: validated.provider,
      resourceType: validated.resourceType,
      metadata: validated.metadata,
      availability: validated.availability,
      pricing,
      sellerInfo: { contact: sellerContact },
      lifecycle: { expiryDays, listedAt: new Date().toISOString() },
      status: "listed"
    });

    await asset.save();

    return res.status(201).json({ asset });
  } catch (error) {
    next(error);
  }
});

router.post("/purchase/:id", async (req, res, next) => {
  const assetId = req.params.id;
  const buyerContact = req.body.buyerContact || {};
  let lockToken = null;

  try {
    lockToken = await acquireLock(assetId, 8000);
    if (!lockToken) {
      return res.status(423).json({ error: "Asset is temporarily locked. Please retry in a few seconds." });
    }

    const asset = await Asset.findById(assetId);
    if (!asset) {
      return res.status(404).json({ error: "Asset not found." });
    }

    if (asset.status === "sold") {
      return res.status(409).json({ error: "This asset has already been sold." });
    }

    if (asset.status === "reserved") {
      return res.status(409).json({ error: "This asset is already reserved." });
    }

    asset.status = "sold";
    asset.lifecycle = {
      ...asset.lifecycle,
      soldAt: new Date().toISOString(),
      buyerContact,
      purchaseConfirmedAt: new Date().toISOString()
    };

    await asset.save();

    const checkoutToken = await storeCheckoutToken(assetId, {
      buyerContact,
      purchasedAt: new Date().toISOString(),
      pricing: asset.pricing
    });

    return res.json({ assetId, checkoutToken, expiresInSeconds: 3600 });
  } catch (error) {
    next(error);
  } finally {
    if (lockToken) {
      await releaseLock(assetId, lockToken);
    }
  }
});

// Mount API router with /api prefix
app.use("/api", router);
app.use("/api/auth", authRoutes);

// 404 handler for undefined routes (must come after router mount)
app.use((req, res) => {
  console.warn(`[404] ${req.method} ${req.originalUrl}`);
  res.status(404).json({
    error: "Not Found",
    message: `Route ${req.method} ${req.originalUrl} does not exist.`,
    timestamp: new Date().toISOString()
  });
});

// Global error-handling middleware (must be last)
app.use((err, req, res, next) => {
  console.error(`[ERROR] ${err.message}`, err.stack);
  
  // Ensure always returning JSON, never HTML
  const statusCode = err.status || err.statusCode || 500;
  const isProduction = process.env.NODE_ENV === "production";
  
  res.status(statusCode).json({
    error: err.name || "Internal Server Error",
    message: err.message || "An unexpected error occurred.",
    ...(isProduction ? {} : { stack: err.stack }),
    timestamp: new Date().toISOString()
  });
});

startInfrastructure()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Utilix backend listening on http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Startup failed:", error);
    process.exit(1);
  });
