import express, { application } from "express";
import cors from "cors";
import morgan from "morgan";
import Envs from "./utils/Envs.js";
import ConnectionDb from "./config/ConnectDb.js";
import Paymentroute from "./routes/Paymentroutes.js";
import Orderroute from "./routes/Orderroute.js";
import startOrderGrpcServer from "./grpc/Ordergrpcserver.js";
import { startDispatchReconciler } from "./utils/Deliverydispatch.js";
import healthRouter from "./health/health.routes.js";
// Swagger imports
import swaggerUi from "swagger-ui-express";
import swaggerSpec from "./config/swagger.js";




const app = express();
const PORT = Envs.PORT || 5000;
const API_BASE = "/api/auth/v5";

// Render puts a proxy in front of the app. Without this, req.ip is the proxy IP,
// so every user shares ONE rate-limit bucket.
app.set("trust proxy", 1);

// cors updated
const allowedOrigins = new Set([
    "https://livefarmering.vercel.app",
    "https://livefarmering.vercel.app/admin",
    "https://livefarmering.vercel.app/vendor",
    "http://localhost:5173",
    "http://localhost:3000",
]);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
            callback(null, true);
            return;
        }
        callback(null, false);
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-internal-key"],
    exposedHeaders: ["Content-Disposition"],
}));

app.options(/.*/, cors({
    origin: (origin, callback) => {
        callback(null, !origin || allowedOrigins.has(origin));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-internal-key"],
}));
app.use(morgan('dev'));

app.use(express.json({ limit: "10mb" }))
app.use(express.urlencoded({ extended: true, limit: "10mb" }));


app.get("/", (req, res) => {
    return res.status(200).json({
        success: true,
        message: "Server from paymentbackend !!!",
        service: process.env.SERVICE_NAME || "payment-service",
        base: API_BASE,
        note: "PAYMENT / ORDER service. /api/auth/v4/* is forwarded to the address service.",
    });
})

// Swagger documentation
app.get("/api-docs", (req, res, next) => {
    if (req.path.endsWith("/")) return next();
    return res.redirect(301, "/api-docs/");
});
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// payment routes
app.use(API_BASE, Paymentroute);
app.use(API_BASE, Orderroute);


app.use("/health", healthRouter); // HEALTH (before all other routes)

// ─── Address API forwarding ──────────────────────────────────────────────────
// The address APIs live on the separate ADDRESS service. If the frontend still calls
// this (payment) URL for /api/auth/v4/..., forward the request to the address service.
// ADDRESS_API_URL can override this for another deployment; default to the production address service.
const ADDRESS_API_URL = Envs.ADDRESS_API_URL;

app.use("/api/auth/v4", async (req, res) => {
    if (!ADDRESS_API_URL) {
        return res.status(503).json({
            success: false,
            message: "Address service is not configured. Set ADDRESS_API_URL on the payment service.",
        });
    }

    try {
        const hasBody = !["GET", "HEAD"].includes(req.method);
        const headers = {
            "x-forwarded-for": [req.headers["x-forwarded-for"], req.ip].filter(Boolean).join(", "),
        };
        if (req.headers.authorization) headers.authorization = req.headers.authorization;
        if (hasBody) headers["content-type"] = "application/json";

        const response = await fetch(`${ADDRESS_API_URL}${req.originalUrl}`, {
            method: req.method,
            headers,
            body: hasBody ? JSON.stringify(req.body ?? {}) : undefined,
            signal: AbortSignal.timeout(20000), // Render free tier can take a while to wake up
        });

        res.status(response.status);
        res.set("Content-Type", response.headers.get("content-type") || "application/json");
        return res.send(await response.text());
    } catch (error) {
        console.error("Address forward failed:", error.message);
        return res.status(502).json({ success: false, message: "Address service is not reachable: " + error.message });
    }
});

// unknown route -> JSON instead of the default HTML "Cannot GET ..." page
app.use((req, res) => {
    return res.status(404).json({
        success: false,
        message: `Cannot ${req.method} ${req.originalUrl}`,
        hint: `Payment and order APIs live under ${API_BASE}/...`,
    });
});

// any error thrown inside a route / middleware
app.use((error, req, res, next) => {
    console.error("Unhandled error:", error.message);
    return res.status(error.status || 500).json({ success: false, message: error.message });
});

// db connecion 
ConnectionDb().then(() => {
    app.listen(PORT, () => {
        console.log(`server started at http://localhost:${PORT}`);
        console.log(`Swagger Docs: http://localhost:${PORT}/api-docs`);
    });
    startOrderGrpcServer();      // rider service reports pickup / delivered here
    startDispatchReconciler();   // retries orders that could not be sent to riders
})
    .catch((error) => {
        console.error(error.message)
    })