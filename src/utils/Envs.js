import dotenv from "dotenv";

dotenv.config();

const env = process.env;
const isProduction = env.NODE_ENV === "production" || env.RENDER === "true";
const serviceUrl = (configuredUrl, localUrl, productionUrl) =>
    (configuredUrl || (isProduction ? productionUrl : localUrl)).trim().replace(/\/+$/, "");

const Envs = {
    PORT: env.PORT,
    MONGO_URL: env.MONGO_URL,
    JWT_SECRET: env.JWT_SECRET,
    RAZORPAY_KEY: env.RAZORPAY_KEY,
    RAZORPAY_SECRET_KEY: env.RAZORPAY_SECRET_KEY,
    RAZORPAY_WEBHOOK_SECRET: env.RAZORPAY_WEBHOOK_SECRET,
    ADDRESS_API_URL: serviceUrl(
        env.ADDRESS_API_URL,
        `http://localhost:${env.ADDRESS_SERVICE_PORT || 2003}`,
        "https://ecommerce-addressservice.onrender.com"
    ),
    CART_API_URL: serviceUrl(
        env.CART_API_URL,
        `http://localhost:${env.CART_SERVICE_PORT || 2002}`,
        "https://ecommerce-cartservice.onrender.com"
    ),
    PRODUCT_API_URL: serviceUrl(
        env.PRODUCT_API_URL,
        `http://localhost:${env.PRODUCT_SERVICE_PORT || 2001}/api/auth/v2`,
        "https://ecommerce-productservice.onrender.com/api/auth/v2"
    ),
    AUTH_GRPC_URL: env.AUTH_GRPC_URL || "127.0.0.1:3005",
    RIDER_GRPC_URL: env.RIDER_GRPC_URL || "127.0.0.1:3006",
    ORDER_GRPC_PORT: env.ORDER_GRPC_PORT || 3004,
    PICKUP_ADDRESS: env.PICKUP_ADDRESS || "",
    DISPATCH_RECONCILE_MS: Number(env.DISPATCH_RECONCILE_MS) || 60000,
    INTERNAL_GRPC_KEY: env.INTERNAL_GRPC_KEY,
};

export default Envs;