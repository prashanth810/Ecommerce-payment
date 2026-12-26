import swaggerJsdoc from "swagger-jsdoc";
import path from "path";
import { fileURLToPath } from "url";
import Envs from "../utils/Envs.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const options = {
    definition: {
        openapi: "3.0.0",

        info: {
            title: "Payment & Order Microservice API",
            version: "1.0.0",
            description: "Swagger documentation for the Order, Payment (Razorpay / COD) and Invoice APIs",
        },

        servers: [
            {
                // uses the PORT from your .env file (5000 if it is not set)
                url: `http://localhost:${Envs.PORT || 5000}`,
                description: "Local Development Server",
            },
            // Add your deployed (Render) URL here when you want to test live:
            // { url: "https://your-payment-service.onrender.com", description: "Production Server" },
        ],

        // JWT Authentication
        components: {
            securitySchemes: {
                BearerAuth: {
                    type: "http",
                    scheme: "bearer",
                    bearerFormat: "JWT",
                    description: "Enter the JWT token you got from the Auth service login API",
                },
            },

            schemas: {
                ApiResponse: {
                    type: "object",
                    properties: {
                        success: { type: "boolean", example: true },
                        message: { type: "string", example: "Operation successful" },
                    },
                },

                ErrorResponse: {
                    type: "object",
                    properties: {
                        success: { type: "boolean", example: false },
                        message: { type: "string", example: "Something went wrong. Please try again." },
                    },
                },

                MetricChange: {
                    type: "object",
                    properties: {
                        percentChange: { type: "number", nullable: true, example: -2.4 },
                        direction: { type: "string", enum: ["up", "down", "flat"], example: "down" },
                        label: { type: "string", example: "vs last month" },
                    },
                },

                OrderItem: {
                    type: "object",
                    properties: {
                        productId: { type: "string", example: "665f1c2e8a1b2c3d4e5f6a7b" },
                        name: { type: "string", example: "Organic Tomatoes" },
                        weight: { type: "string", example: "500g" },
                        quantity: { type: "integer", example: 2 },
                        price: { type: "number", example: 65 },
                        image: { type: "string", example: "https://res.cloudinary.com/demo/image/upload/v1/p.jpg" },
                        status: { type: "string", enum: ["PENDING", "CANCELLED", "DELIVERED"], example: "PENDING" },
                    },
                },

                // snapshot of the address at order time
                OrderAddress: {
                    type: "object",
                    properties: {
                        addressId: { type: "string", example: "665f1c2e8a1b2c3d4e5f6a7b" },
                        full_name: { type: "string", example: "Prashanth" },
                        phone: { type: "string", example: "9876543210" },
                        building_number: { type: "string", example: "12-4/B" },
                        street: { type: "string", example: "MG Road" },
                        landmark: { type: "string", example: "Near City Mall" },
                        city: { type: "string", example: "Hyderabad" },
                        state: { type: "string", example: "Telangana" },
                        pincode: { type: "string", example: "500001" },
                        country: { type: "string", example: "India" },
                        address_type: { type: "string", example: "home" },
                    },
                },

                Order: {
                    type: "object",
                    properties: {
                        _id: { type: "string", example: "665f1c2e8a1b2c3d4e5f9999" },
                        userId: { type: "string", example: "665f1c2e8a1b2c3d4e5f0001" },
                        items: { type: "array", items: { $ref: "#/components/schemas/OrderItem" } },
                        address: { $ref: "#/components/schemas/OrderAddress" },
                        deliveryId: { type: "string", enum: ["free", "standard", "express"], example: "standard" },
                        subtotal: { type: "number", example: 130 },
                        deliveryCharge: { type: "number", example: 0 },
                        tax: { type: "number", description: "5% of the subtotal", example: 6.5 },
                        total: { type: "number", example: 136.5 },
                        paymentMethod: { type: "string", enum: ["COD", "ONLINE"], example: "ONLINE" },
                        razorpay_order_id: { type: "string", example: "order_PQ1234abcd" },
                        orderStatus: {
                            type: "string",
                            enum: ["PENDING_PAYMENT", "PLACED", "CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"],
                            example: "PLACED",
                        },
                        estimatedDeliveryFrom: { type: "string", format: "date-time", nullable: true },
                        estimatedDeliveryTo: { type: "string", format: "date-time", nullable: true },
                        deliveryJobId: { type: "string", description: "Delivery job id in the rider service" },
                        deliveredAt: { type: "string", format: "date-time" },
                        cancelledAt: { type: "string", format: "date-time" },
                        cancelledBy: { type: "string", enum: ["USER", "ADMIN"] },
                        cancelReason: { type: "string" },
                        createdAt: { type: "string", format: "date-time" },
                        updatedAt: { type: "string", format: "date-time" },
                    },
                },

                Payment: {
                    type: "object",
                    properties: {
                        _id: { type: "string", example: "665f1c2e8a1b2c3d4e5fa111" },
                        userId: { type: "string", example: "665f1c2e8a1b2c3d4e5f0001" },
                        orderId: { type: "string", example: "665f1c2e8a1b2c3d4e5f9999" },
                        ammount: { type: "number", description: "Order total (spelled this way in the database)", example: 136.5 },
                        currency: { type: "string", example: "INR" },
                        paymentMethod: { type: "string", enum: ["ONLINE", "COD"], example: "ONLINE" },
                        paymentStatus: { type: "string", enum: ["PENDING", "SUCCESS", "FAILED", "REFUND", "CANCELLED"], example: "SUCCESS" },
                        razorpay_order_id: { type: "string", example: "order_PQ1234abcd" },
                        razorpay_payment_id: { type: "string", example: "pay_PQ5678efgh" },
                        paymentDate: { type: "string", format: "date-time" },
                        failureReason: { type: "string" },
                        failedAt: { type: "string", format: "date-time" },
                        isPaid: { type: "boolean", example: true },
                        is_refund: { type: "boolean", example: false },
                        refund_id: { type: "string" },
                        refund_status: { type: "string", enum: ["INITIATED", "FAILED"] },
                        refundedAt: { type: "string", format: "date-time" },
                        createdAt: { type: "string", format: "date-time" },
                        updatedAt: { type: "string", format: "date-time" },
                    },
                },

                Refund: {
                    type: "object",
                    properties: {
                        status: { type: "string", enum: ["NOT_REQUIRED", "INITIATED", "FAILED"], example: "INITIATED" },
                        refundId: { type: "string", example: "rfnd_PQ9999zzzz" },
                    },
                },

                Pagination: {
                    type: "object",
                    properties: {
                        totalItems: { type: "integer", example: 25 },
                        totalPages: { type: "integer", example: 3 },
                        currentPage: { type: "integer", example: 1 },
                        limit: { type: "integer", example: 10 },
                        hasNextPage: { type: "boolean", example: true },
                        hasPrevPage: { type: "boolean", example: false },
                    },
                },
            },
        },

        tags: [
            { name: "Order", description: "Place, view, cancel orders and download invoices" },
            { name: "Payment", description: "Create and verify Razorpay payments, mark online payments as failed, get a payment" },
            { name: "COD Payment", description: "Mark cash-on-delivery payments as paid or failed (admin / delivery staff only)" },
        ],
    },

    // Read Swagger comments from route files
    apis: [
        path.join(__dirname, "../routes/*.js").replace(/\\/g, "/"),
    ],
};

const swaggerSpec = swaggerJsdoc(options);

export default swaggerSpec;