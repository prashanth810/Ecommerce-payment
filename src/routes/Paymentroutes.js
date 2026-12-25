import express from "express";
import mongoose from "mongoose";
import Authmiddleware from "../middlewares/Authmiddleware.js";
import Ratelimit from "../middlewares/Ratelimit.js";
import {
    Createpayment,
    Verifypayment,
    Failpayment,
    Makecodpaid,
    Makecodfailed,
    Getpayment,
    gettotalrevenue,
    getweeklyrevenue,
    getAnalyticsKpis,
    getRevenueOrdersAnalytics,
    getCustomerGrowthAnalytics,
    getCategorySalesAnalytics,
    getTopVendorsAnalytics,
    gettopcategories,
} from "../controllers/Paymentcontrollers.js";

const Paymentroute = express.Router();

// reject an invalid :orderId on every route below
Paymentroute.param("orderId", (req, res, next, value) => {
    if (!mongoose.isValidObjectId(value)) {
        return res.status(400).json({ success: false, message: "Invalid order id !!!" });
    }
    next();
});

/**
 * @swagger
 * /api/auth/v5/payment/create-payment:
 *   post:
 *     summary: Create Payment
 *     description: Create the payment record for an order. Only the orderId is needed - the amount and method come from the saved order. (Placing an order already creates a payment, so this returns 409 in the normal flow.)
 *     tags:
 *       - Payment
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - orderId
 *             properties:
 *               orderId:
 *                 type: string
 *                 example: 665f1c2e8a1b2c3d4e5f9999
 *     responses:
 *       201:
 *         description: Payment created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Payment created successfully !!!
 *                 data:
 *                   $ref: '#/components/schemas/Payment'
 *       400:
 *         description: Valid order id required, or the order was cancelled
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Order not found
 *       409:
 *         description: A payment already exists for this order (or it is already paid)
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 */
// create payment
Paymentroute.post("/payment/create-payment", Ratelimit(60 * 1000, 10, 5 * 60 * 1000), Authmiddleware, Createpayment);

/**
 * @swagger
 * /api/auth/v5/payment/verify:
 *   post:
 *     summary: Verify Razorpay Payment
 *     description: >
 *       Call this after the user pays in the Razorpay checkout. The signature is verified on the server. On success
 *       the payment becomes SUCCESS, the order becomes PLACED, the cart is cleared, stock is reduced and the order is
 *       sent to the riders. Safe to call twice.
 *     tags:
 *       - Payment
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - orderId
 *               - razorpay_order_id
 *               - razorpay_payment_id
 *               - razorpay_signature
 *             properties:
 *               orderId:
 *                 type: string
 *                 description: Our order id (not the Razorpay one)
 *                 example: 665f1c2e8a1b2c3d4e5f9999
 *               razorpay_order_id:
 *                 type: string
 *                 example: order_PQ1234abcd
 *               razorpay_payment_id:
 *                 type: string
 *                 example: pay_PQ5678efgh
 *               razorpay_signature:
 *                 type: string
 *                 example: 9ef4dffbfd84f1318f6739a3ce19f9d85851857ae648f114332d8401e0949a3d
 *     responses:
 *       200:
 *         description: Payment verified (or already verified)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Payment verified successfully !!!
 *                 data:
 *                   $ref: '#/components/schemas/Payment'
 *       400:
 *         description: Invalid payment details, not an online payment, already refunded, details do not match the order, or signature verification failed
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Payment not found
 *       409:
 *         description: This Razorpay payment is already used for another order
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 */
// verify razorpay payment
Paymentroute.post("/payment/verify", Ratelimit(60 * 1000, 10, 5 * 60 * 1000), Authmiddleware, Verifypayment);

/**
 * @swagger
 * /api/auth/v5/payment/failed/{orderId}:
 *   patch:
 *     summary: Mark Online Payment as Failed
 *     description: Call this when the Razorpay popup is closed or the payment fails. A PENDING online payment becomes FAILED and the unpaid order is cancelled (the user can place a new one). A successful payment can never be changed by this API.
 *     tags:
 *       - Payment
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *         description: Order ID
 *         example: 665f1c2e8a1b2c3d4e5f9999
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reason:
 *                 type: string
 *                 maxLength: 200
 *                 example: Payment popup closed
 *     responses:
 *       200:
 *         description: Payment marked as failed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Payment marked as failed !!!
 *                 data:
 *                   $ref: '#/components/schemas/Payment'
 *       400:
 *         description: Invalid order id
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: No pending online payment found for this order
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 */
// online payment failed / popup closed
Paymentroute.patch("/payment/failed/:orderId", Ratelimit(60 * 1000, 10, 5 * 60 * 1000), Authmiddleware, Failpayment);

/**
 * @swagger
 * /api/auth/v5/payment/{orderId}:
 *   get:
 *     summary: Get My Payment
 *     description: Get the logged-in user's payment for an order.
 *     tags:
 *       - Payment
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *         description: Order ID
 *         example: 665f1c2e8a1b2c3d4e5f9999
 *     responses:
 *       200:
 *         description: Payment fetched
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Payment'
 *       400:
 *         description: Invalid order id
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Payment not found
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 */
// Keep this specific route above /payment/:orderId so "getrevenue" is not
// interpreted as an order ID and rejected by the router parameter validator.
Paymentroute.get(
    "/payment/getrevenue",
    Ratelimit(60 * 1000, 10, 5 * 60 * 1000),
    Authmiddleware,
    gettotalrevenue
);

/**
 * @swagger
 * /api/auth/v5/payment/getrevenue/weekly:
 *   get:
 *     summary: Get daily revenue for the last 7 days (admin)
 *     description: Automatically returns the last 7 days including today in Indian time, compared with the 7 days before, for the dashboard chart. No query parameters. Days without payments are 0. Includes payments that were later refunded.
 *     tags:
 *       - Payment
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Daily revenue fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     totalRevenue:
 *                       type: number
 *                       example: 187.95
 *                     previousRevenue:
 *                       type: number
 *                       example: 0
 *                     change:
 *                       $ref: '#/components/schemas/MetricChange'
 *                     period:
 *                       type: object
 *                       properties:
 *                         from:
 *                           type: string
 *                           format: date
 *                           example: "2026-12-17"
 *                         to:
 *                           type: string
 *                           format: date
 *                           example: "2026-12-23"
 *                     days:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           date:
 *                             type: string
 *                             format: date
 *                             example: "2026-12-23"
 *                           day:
 *                             type: string
 *                             example: Wed
 *                           revenue:
 *                             type: number
 *                             example: 187.95
 *                           payments:
 *                             type: integer
 *                             example: 1
 *       401:
 *         description: Token missing or invalid
 *       403:
 *         description: Only admin can access
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Internal server error
 */
Paymentroute.get(
    "/payment/getrevenue/weekly",
    Ratelimit(60 * 1000, 30, 5 * 60 * 1000),
    Authmiddleware,
    getweeklyrevenue
);

/**
 * @swagger
 * /api/auth/v5/payment/topcategories:
 *   get:
 *     summary: Get top 5 selling categories (admin)
 *     description: All-time top 5 categories by item sales value, excluding unpaid and cancelled orders and items.
 *     tags:
 *       - Payment
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Top categories fetched successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 - category: Fruits
 *                   unitsSold: 3
 *                   sales: 150
 *                   percentage: 100
 *       401:
 *         description: Token missing or invalid
 *       403:
 *         description: Only admin can access
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Internal server error
 *       503:
 *         description: Product service unavailable
 */
Paymentroute.get(
    "/payment/topcategories",
    Ratelimit(60 * 1000, 10, 5 * 60 * 1000),
    Authmiddleware,
    gettopcategories
);

/**
 * @swagger
 * /api/auth/v5/payment/analytics:
 *   get:
 *     summary: Get admin analytics KPI cards
 *     description: Returns average order value, repeat customer rate, fulfilment rate, and cancellation rate for the selected Indian calendar range. Provide from and to together for a custom period, or use range for a preset.
 *     tags:
 *       - Payment
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: query
 *         name: range
 *         required: false
 *         schema:
 *           type: string
 *           enum: [7d, 30d, 90d]
 *           default: 30d
 *         description: Number of calendar days to include, including today.
 *       - in: query
 *         name: from
 *         required: false
 *         schema:
 *           type: string
 *           format: date
 *         description: Inclusive first date. Provide with to for a custom period.
 *       - in: query
 *         name: to
 *         required: false
 *         schema:
 *           type: string
 *           format: date
 *         description: Inclusive last date. Provide with from for a custom period.
 *     responses:
 *       200:
 *         description: Analytics KPIs fetched successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 range: 30d
 *                 period:
 *                   from: "2026-12-01"
 *                   to: "2026-12-30"
 *                 kpis:
 *                   - label: Average order value
 *                     value: 1250.5
 *                     format: currency
 *                   - label: Repeat customer rate
 *                     value: 38.4
 *                     format: percent
 *                   - label: Order fulfilment rate
 *                     value: 96.2
 *                     format: percent
 *                   - label: Cancellation rate
 *                     value: 2.9
 *                     format: percent
 *       400:
 *         description: Unsupported range
 *       401:
 *         description: Token missing or invalid
 *       403:
 *         description: Only admin can access
 *       429:
 *         description: Too many requests
 *       500:
 *         description: Internal server error
 */
Paymentroute.get(
    "/payment/analytics",
    Ratelimit(60 * 1000, 30, 5 * 60 * 1000),
    Authmiddleware,
    getAnalyticsKpis
);

/**
 * @swagger
 * /api/auth/v5/payment/analytics/revenue-orders:
 *   get:
 *     summary: Get revenue and orders chart data
 *     tags: [Payment]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         required: true
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: to
 *         required: true
 *         schema: { type: string, format: date }
 *     responses:
 *       200:
 *         description: Revenue and order counts grouped by day, week, or month according to the selected period.
 *       400:
 *         description: Invalid or incomplete date range
 *       403:
 *         description: Only admin can access
 */
Paymentroute.get(
    "/payment/analytics/revenue-orders",
    Ratelimit(60 * 1000, 30, 5 * 60 * 1000),
    Authmiddleware,
    getRevenueOrdersAnalytics
);

/**
 * @swagger
 * /api/auth/v5/payment/analytics/customer-growth:
 *   get:
 *     summary: Get customer growth chart data
 *     tags: [Payment]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         required: true
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: to
 *         required: true
 *         schema: { type: string, format: date }
 *     responses:
 *       200:
 *         description: New users and repeat customers grouped by day, week, or month.
 *       400:
 *         description: Invalid or incomplete date range
 *       403:
 *         description: Only admin can access
 *       503:
 *         description: Authservice is unavailable
 */
Paymentroute.get(
    "/payment/analytics/customer-growth",
    Ratelimit(60 * 1000, 30, 5 * 60 * 1000),
    Authmiddleware,
    getCustomerGrowthAnalytics
);

/**
 * @swagger
 * /api/auth/v5/payment/analytics/category-sales:
 *   get:
 *     summary: Get sales by category chart data
 *     tags: [Payment]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         required: true
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: to
 *         required: true
 *         schema: { type: string, format: date }
 *     responses:
 *       200:
 *         description: Sales percentages and values by category.
 *       400:
 *         description: Invalid or incomplete date range
 *       403:
 *         description: Only admin can access
 */
Paymentroute.get(
    "/payment/analytics/category-sales",
    Ratelimit(60 * 1000, 30, 5 * 60 * 1000),
    Authmiddleware,
    getCategorySalesAnalytics
);

/**
 * @swagger
 * /api/auth/v5/payment/analytics/top-vendors:
 *   get:
 *     summary: Get top vendors by revenue chart data
 *     tags: [Payment]
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         required: true
 *         schema: { type: string, format: date }
 *       - in: query
 *         name: to
 *         required: true
 *         schema: { type: string, format: date }
 *     responses:
 *       200:
 *         description: Up to five vendors ordered by revenue for the selected period.
 *       400:
 *         description: Invalid or incomplete date range
 *       403:
 *         description: Only admin can access
 *       503:
 *         description: Productservice or Authservice is unavailable
 */
Paymentroute.get(
    "/payment/analytics/top-vendors",
    Ratelimit(60 * 1000, 30, 5 * 60 * 1000),
    Authmiddleware,
    getTopVendorsAnalytics
);

// get my payment for an order
Paymentroute.get("/payment/:orderId", Ratelimit(60 * 1000, 20, 5 * 60 * 1000), Authmiddleware, Getpayment);

/**
 * @swagger
 * /api/auth/v5/cod/{orderId}:
 *   patch:
 *     summary: Mark COD Payment as Paid
 *     description: Staff only (role admin or delivery). Marks a PENDING cash-on-delivery payment as paid.
 *     tags:
 *       - COD Payment
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *         description: Order ID
 *         example: 665f1c2e8a1b2c3d4e5f9999
 *     responses:
 *       200:
 *         description: COD marked as paid
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: COD marked as paid !!!
 *                 data:
 *                   $ref: '#/components/schemas/Payment'
 *       400:
 *         description: Invalid order id
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not allowed - only admin or delivery staff
 *       404:
 *         description: No pending COD payment found for this order
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 */
// COD paid / failed (staff only, role is checked in the controller)
Paymentroute.patch("/cod/:orderId", Ratelimit(60 * 1000, 10, 5 * 60 * 1000), Authmiddleware, Makecodpaid);

/**
 * @swagger
 * /api/auth/v5/cod/{orderId}/failed:
 *   patch:
 *     summary: Mark COD Payment as Failed
 *     description: Staff only (role admin or delivery). Use when the customer refused or the order was not delivered. The payment becomes FAILED, the order is cancelled, stock is restored and the delivery job is withdrawn.
 *     tags:
 *       - COD Payment
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *         description: Order ID
 *         example: 665f1c2e8a1b2c3d4e5f9999
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reason:
 *                 type: string
 *                 maxLength: 200
 *                 example: Customer refused to pay
 *     responses:
 *       200:
 *         description: COD marked as failed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: COD marked as failed !!!
 *                 data:
 *                   $ref: '#/components/schemas/Payment'
 *       400:
 *         description: Invalid order id
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Not allowed - only admin or delivery staff
 *       404:
 *         description: No pending COD payment found for this order
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 */
Paymentroute.patch("/cod/:orderId/failed", Ratelimit(60 * 1000, 10, 5 * 60 * 1000), Authmiddleware, Makecodfailed);

/**
 * @swagger
 * /api/auth/v5/payment/getrevenue:
 *   get:
 *     summary: Get Admin Dashboard Metrics
 *     description: Get gross revenue from all captured paid payments (including subsequently refunded payments), payment and order counts, order value, cancellations, users, vendors, and percentage changes. Without dates, returns lifetime totals through today versus lifetime totals through the equivalent date last month. Custom from/to dates return period totals compared with the immediately preceding period of equal length.
 *     tags:
 *       - Payment
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         required: false
 *         schema:
 *           type: string
 *           format: date
 *         description: Optional first Indian calendar date. Supply together with to to request a custom period; omit both for lifetime totals.
 *       - in: query
 *         name: to
 *         required: false
 *         schema:
 *           type: string
 *           format: date
 *         description: Optional last Indian calendar date to include (inclusive). Supply together with from to request a custom period; omit both for lifetime totals through today.
 *     responses:
 *       200:
 *         description: Dashboard metrics fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     totalRevenue:
 *                       type: number
 *                       description: Gross sum of captured paid payment amounts in the selected date range, including payments later refunded. Pending and failed unpaid payments are excluded.
 *                       example: 42000
 *                     refundedAmount:
 *                       type: number
 *                       description: Amount refunded in the selected date range.
 *                       example: 1250
 *                     totalOrderValue:
 *                       type: number
 *                       description: Order value for eligible orders created in the selected date range.
 *                       example: 43500
 *                     completedPayments:
 *                       type: integer
 *                       description: Count of captured paid payments in the selected date range, including payments later refunded.
 *                       example: 118
 *                     totalOrders:
 *                       type: integer
 *                       description: Count of all orders created in the selected date range, including pending and cancelled orders, matching the complete order list.
 *                       example: 125
 *                     completedOrders:
 *                       type: integer
 *                       description: Count of delivered orders in the selected date range.
 *                       example: 98
 *                     cancelledOrders:
 *                       type: integer
 *                       description: Count of cancelled orders in the selected date range.
 *                       example: 4
 *                     totalUsers:
 *                       type: integer
 *                       description: Registered users created on or before the selected period end date.
 *                       example: 80
 *                     activeVendors:
 *                       type: integer
 *                       description: Vendor accounts created by the selected period end date that are active and not suspended.
 *                       example: 12
 *                     suspendedVendors:
 *                       type: integer
 *                       description: Vendor accounts created by the selected period end date that are suspended.
 *                       example: 2
 *                     changes:
 *                       type: object
 *                       description: Percentage change versus comparison period. percentChange is null when previous period has no records.
 *                       properties:
 *                         totalRevenue:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         refundedAmount:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         totalOrderValue:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         completedPayments:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         totalOrders:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         completedOrders:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         cancelledOrders:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         totalUsers:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         activeVendors:
 *                           $ref: '#/components/schemas/MetricChange'
 *                         suspendedVendors:
 *                           $ref: '#/components/schemas/MetricChange'
 *                     period:
 *                       type: object
 *                       description: Current lifetime-to-date period by default, or the requested custom period.
 *                       properties:
 *                         from:
 *                           type: string
 *                           format: date
 *                         to:
 *                           type: string
 *                           format: date
 *                     comparedPeriod:
 *                       type: object
 *                       description: Lifetime totals through the same calendar date last month by default, or the previous equal-length custom period.
 *                       properties:
 *                         from:
 *                           type: string
 *                           format: date
 *                         to:
 *                           type: string
 *                           format: date
 *       401:
 *         description: Unauthorized - Invalid or missing token
 *       400:
 *         description: Invalid or incomplete date range
 *       403:
 *         description: Admin access required
 *       503:
 *         description: Authservice is unavailable
 *       429:
 *         description: Too many requests - Rate limit exceeded
 *       500:
 *         description: Internal server error
 */

export default Paymentroute;