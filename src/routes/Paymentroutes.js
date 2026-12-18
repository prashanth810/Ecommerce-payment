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

export default Paymentroute;