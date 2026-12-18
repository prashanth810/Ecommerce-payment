import express from "express";
import Authmiddleware from "../middlewares/Authmiddleware.js";
import Ratelimit from "../middlewares/Ratelimit.js";
import { Placeorder, Getmyorders, Getsingleorder, Cancelorder, Getinvoice, } from "../controllers/Ordercontrollers.js";

const Orderroute = express.Router();

/**
 * @swagger
 * /api/auth/v5/order/place:
 *   post:
 *     summary: Place Order
 *     description: >
 *       Place an order for the logged-in user. Items come from the cart service unless you send items in the body
 *       (Buy Now). Prices and stock always come from the product service, and the totals (5% tax) are calculated on
 *       the server. COD orders are placed immediately. ONLINE orders are created as PENDING_PAYMENT and the response
 *       has the Razorpay details - then call POST /payment/verify after the user pays.
 *     tags:
 *       - Order
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - addressId
 *               - deliveryId
 *               - paymentMethod
 *             properties:
 *               addressId:
 *                 type: string
 *                 description: ID of one of the user's saved addresses (Address service)
 *                 example: 665f1c2e8a1b2c3d4e5f6a7b
 *               deliveryId:
 *                 type: string
 *                 enum: [free, standard, express]
 *                 description: Delivery method (express adds a delivery charge of 10)
 *                 example: standard
 *               paymentMethod:
 *                 type: string
 *                 enum: [COD, ONLINE]
 *                 example: ONLINE
 *               items:
 *                 type: array
 *                 description: Optional (Buy Now). If omitted, the user's cart is used.
 *                 items:
 *                   type: object
 *                   required:
 *                     - productId
 *                     - weight
 *                   properties:
 *                     productId:
 *                       type: string
 *                       example: 665f1c2e8a1b2c3d4e5f6a7b
 *                     weight:
 *                       type: string
 *                       example: 500g
 *                     quantity:
 *                       type: integer
 *                       default: 1
 *                       example: 1
 *     responses:
 *       201:
 *         description: Order placed (COD) or created (ONLINE - razorpay details included)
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
 *                   example: Order created !!!
 *                 data:
 *                   type: object
 *                   properties:
 *                     order:
 *                       $ref: '#/components/schemas/Order'
 *                     razorpay:
 *                       type: object
 *                       description: Only for ONLINE orders - pass these to the Razorpay checkout
 *                       properties:
 *                         id:
 *                           type: string
 *                           example: order_PQ1234abcd
 *                         amount:
 *                           type: integer
 *                           description: Amount in paise
 *                           example: 13650
 *                         currency:
 *                           type: string
 *                           example: INR
 *                         key:
 *                           type: string
 *                           description: Public Razorpay key id
 *       400:
 *         description: Invalid address / delivery method / payment method, empty cart, variant unavailable, or not enough stock
 *       401:
 *         description: Unauthorized - token missing or invalid
 *       404:
 *         description: Address not found
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 *       502:
 *         description: Address / product service not reachable, or Razorpay could not start the payment
 */
Orderroute.post("/order/place", Ratelimit(60 * 1000, 10, 5 * 60 * 1000), Authmiddleware, Placeorder);

/**
 * @swagger
 * /api/auth/v5/order/my-orders:
 *   get:
 *     summary: Get My Orders
 *     description: Paginated list of the logged-in user's orders, newest first. Unpaid / abandoned online orders are hidden. Orders the user cancelled are shown.
 *     tags:
 *       - Order
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         required: false
 *         schema:
 *           type: integer
 *           default: 1
 *           minimum: 1
 *         description: Page number
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           default: 10
 *           minimum: 1
 *           maximum: 50
 *         description: Orders per page (maximum 50)
 *     responses:
 *       200:
 *         description: Orders fetched
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Order'
 *                 pagination:
 *                   $ref: '#/components/schemas/Pagination'
 *       401:
 *         description: Unauthorized
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 */
Orderroute.get("/order/my-orders", Ratelimit(60 * 1000, 20, 5 * 60 * 1000), Authmiddleware, Getmyorders);

/**
 * @swagger
 * /api/auth/v5/order/{orderId}:
 *   get:
 *     summary: Get Single Order
 *     description: Get one of the logged-in user's orders by its ID.
 *     tags:
 *       - Order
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
 *         description: Order fetched
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Order'
 *       400:
 *         description: Invalid order id
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Order not found
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 */
Orderroute.get("/order/:orderId", Ratelimit(60 * 1000, 20, 5 * 60 * 1000), Authmiddleware, Getsingleorder);

/**
 * @swagger
 * /api/auth/v5/order/{orderId}/invoice:
 *   get:
 *     summary: Download Invoice (PDF)
 *     description: Download the invoice PDF of one of the logged-in user's orders. Works for any order status. Use "Download file" in Swagger UI to save it.
 *     tags:
 *       - Order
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
 *         description: Invoice PDF
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         description: Invalid order id
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Order not found
 *       429:
 *         description: Too many requests (rate limit - 5 per minute)
 *       500:
 *         description: Unable to generate the invoice
 */
// downlaod invoice
Orderroute.get("/order/:orderId/invoice", Ratelimit(60 * 1000, 5, 5 * 60 * 1000), Authmiddleware, Getinvoice);

/**
 * @swagger
 * /api/auth/v5/order/{orderId}/cancel:
 *   post:
 *     summary: Cancel Order
 *     description: >
 *       Cancel an order. An unpaid online order (PENDING_PAYMENT) is simply closed. A placed order can be cancelled
 *       until it is PACKED - the delivery is withdrawn, a paid online order is refunded through Razorpay (5-7 working
 *       days) and the stock is restored. Shipped, delivered or already cancelled orders cannot be cancelled.
 *     tags:
 *       - Order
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
 *                 maxLength: 300
 *                 example: Ordered by mistake
 *     responses:
 *       200:
 *         description: Order cancelled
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
 *                   example: Order cancelled. Your refund has been initiated and will reach you in 5-7 working days.
 *                 data:
 *                   type: object
 *                   properties:
 *                     _id:
 *                       type: string
 *                       example: 665f1c2e8a1b2c3d4e5f9999
 *                     orderStatus:
 *                       type: string
 *                       example: CANCELLED
 *                     cancelledAt:
 *                       type: string
 *                       format: date-time
 *                     refund:
 *                       $ref: '#/components/schemas/Refund'
 *       400:
 *         description: Invalid order id, order already cancelled, or already shipped
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Order not found
 *       409:
 *         description: A delivery partner has already picked up the order
 *       429:
 *         description: Too many requests (rate limit)
 *       500:
 *         description: Internal server error
 *       503:
 *         description: Rider service not reachable, try again in a moment
 */
Orderroute.post("/order/:orderId/cancel", Ratelimit(60 * 1000, 10, 5 * 60 * 1000), Authmiddleware, Cancelorder);

export default Orderroute;