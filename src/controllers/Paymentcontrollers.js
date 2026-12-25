import crypto from "crypto";
import grpc from "@grpc/grpc-js";
import mongoose from "mongoose";
import PaymentModel from "../models/PaymentModel.js";
import OrderModel from "../models/OrderModel.js";
import Envs from "../utils/Envs.js";
import { clearcart, adjustOrderStock, canceldelivery, getAdminMetrics, getUserById } from "../utils/grpcHelper.js";
import { dispatchDelivery } from "../utils/Deliverydispatch.js";

// ---------- helpers ----------
const isText = (value) => typeof value === "string" && value.trim().length > 0;

const isId = (value) => typeof value === "string" && mongoose.isValidObjectId(value);

const safeEqual = (a, b) => {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
};

const serverError = (res) =>
    res.status(500).json({ success: false, message: "Something went wrong. Please try again." });

const getProductCategories = async (productIds) => {
    const normalizeBaseUrl = (baseUrl) => {
        const base = baseUrl.replace(/\/+$/, "");
        return /\/api\/auth\/v2$/i.test(base) ? base : `${base}/api/auth/v2`;
    };
    const bases = process.env.NODE_ENV === "production"
        ? [normalizeBaseUrl(Envs.PRODUCT_API_URL)]
        : [
            `http://localhost:${process.env.PRODUCT_SERVICE_PORT || 2001}/api/auth/v2`,
            normalizeBaseUrl(Envs.PRODUCT_API_URL),
        ];
    const remainingIds = new Set(productIds.map(String));
    const categories = new Map();
    let lastError;

    for (const baseUrl of [...new Set(bases)]) {
        const pageLimit = 500;
        let page = 1;
        let totalPages = 1;

        try {
            while (remainingIds.size && page <= totalPages) {
                const response = await fetch(
                    `${baseUrl}/allproducts?page=${page}&limit=${pageLimit}`,
                    { signal: AbortSignal.timeout(20000) }
                );
                if (!response.ok) {
                    throw new Error(`Product service returned HTTP ${response.status}`);
                }

                const result = await response.json();
                if (!result?.success || !Array.isArray(result.data)) {
                    throw new Error("Product service returned an invalid products list");
                }

                totalPages = Math.max(1, Number(result.pagination?.totalPages) || 1);
                for (const product of result.data) {
                    const productId = String(product._id || product.id || "");
                    if (!remainingIds.has(productId)) continue;

                    const rawCategory = product.category;
                    const category = (
                        typeof rawCategory === "string"
                            ? rawCategory
                            : rawCategory?.name || rawCategory?.category_name
                    ) || product.category_name || product.categoryName || "";

                    if (typeof category === "string" && category.trim()) {
                        categories.set(productId, category.trim());
                        remainingIds.delete(productId);
                    }
                }

                if (result.data.length === 0) break;
                page += 1;
            }

        } catch (error) {
            lastError = error;
            console.error(`Product category lookup failed for ${baseUrl}:`, error.message);
        }

        if (remainingIds.size === 0) break;
    }

    if (categories.size) return categories;
    throw lastError || new Error("Product service is unavailable");
};

const getProductOwners = async (productIds) => {
    const normalizeBaseUrl = (baseUrl) => {
        const base = baseUrl.replace(/\/+$/, "");
        return /\/api\/auth\/v2$/i.test(base) ? base : `${base}/api/auth/v2`;
    };
    const bases = process.env.NODE_ENV === "production"
        ? [normalizeBaseUrl(Envs.PRODUCT_API_URL)]
        : [
            `http://localhost:${process.env.PRODUCT_SERVICE_PORT || 2001}/api/auth/v2`,
            normalizeBaseUrl(Envs.PRODUCT_API_URL),
        ];
    const remainingIds = new Set(productIds.map(String));
    const owners = new Map();
    let lastError;
    let hasValidResponse = false;

    for (const baseUrl of [...new Set(bases)]) {
        let page = 1;
        let totalPages = 1;
        try {
            while (remainingIds.size && page <= totalPages) {
                const response = await fetch(
                    `${baseUrl}/allproducts?page=${page}&limit=500`,
                    { signal: AbortSignal.timeout(20000) }
                );
                if (!response.ok) {
                    const error = new Error(`Product service returned HTTP ${response.status}`);
                    error.code = "PRODUCT_SERVICE_UNAVAILABLE";
                    throw error;
                }

                const result = await response.json();
                if (!result?.success || !Array.isArray(result.data)) {
                    const error = new Error("Product service returned an invalid products list");
                    error.code = "PRODUCT_SERVICE_UNAVAILABLE";
                    throw error;
                }

                hasValidResponse = true;
                totalPages = Math.max(1, Number(result.pagination?.totalPages) || 1);
                for (const product of result.data) {
                    const productId = String(product._id || product.id || "");
                    if (!remainingIds.has(productId)) continue;
                    const createdBy = product.createdby;
                    const vendorId = String(
                        typeof createdBy === "object"
                            ? createdBy?._id || createdBy?.id || ""
                            : createdBy || ""
                    );
                    if (vendorId) {
                        owners.set(productId, vendorId);
                        remainingIds.delete(productId);
                    }
                }

                if (result.data.length === 0) break;
                page += 1;
            }
        } catch (error) {
            lastError = error;
            console.error(`Product owner lookup failed for ${baseUrl}:`, error.message);
        }

        if (remainingIds.size === 0) break;
    }

    if (lastError && !hasValidResponse) {
        lastError.code = lastError.code || "PRODUCT_SERVICE_UNAVAILABLE";
        throw lastError;
    }
    return owners;
};

const parseDateOnly = (value) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
};

const makePeriod = (start, end) => {
    const endExclusive = new Date(end);
    endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
    return {
        from: start.toISOString().slice(0, 10),
        to: end.toISOString().slice(0, 10),
        start,
        endExclusive,
    };
};

const getAnalyticsPeriod = ({ from, to, range } = {}) => {
    if (from !== undefined || to !== undefined) {
        const start = parseDateOnly(from);
        const end = parseDateOnly(to);
        return start && end && start <= end ? makePeriod(start, end) : null;
    }

    const days = { "7d": 7, "30d": 30, "90d": 90 }[range || "30d"];
    if (!days) return null;

    const DAY = 86400000;
    const IST_OFFSET = 330 * 60 * 1000;
    const today = new Date(Math.floor((Date.now() + IST_OFFSET) / DAY) * DAY);
    const start = new Date(today.getTime() - (days - 1) * DAY);
    return makePeriod(start, today);
};

const getAnalyticsDateFilter = (period) => {
    const IST_OFFSET = 330 * 60 * 1000;
    return {
        $gte: new Date(period.start.getTime() - IST_OFFSET),
        $lt: new Date(period.endExclusive.getTime() - IST_OFFSET),
    };
};

const getAnalyticsBucketKey = (dateKey, unit) => {
    const date = parseDateOnly(dateKey);
    if (!date) return dateKey;

    if (unit === "week") {
        date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    } else if (unit === "month") {
        date.setUTCDate(1);
    }
    return date.toISOString().slice(0, 10);
};

const getAnalyticsBuckets = (period) => {
    const DAY = 86400000;
    const end = new Date(period.endExclusive.getTime() - DAY);
    const dayCount = Math.floor((end.getTime() - period.start.getTime()) / DAY) + 1;
    const unit = dayCount <= 31 ? "day" : dayCount <= 180 ? "week" : "month";
    const cursor = new Date(period.start);

    if (unit === "week") {
        cursor.setUTCDate(cursor.getUTCDate() - ((cursor.getUTCDay() + 6) % 7));
    } else if (unit === "month") {
        cursor.setUTCDate(1);
    }

    const buckets = [];
    while (cursor <= end) {
        const bucketStart = new Date(cursor);
        const next = new Date(cursor);
        if (unit === "day") next.setUTCDate(next.getUTCDate() + 1);
        else if (unit === "week") next.setUTCDate(next.getUTCDate() + 7);
        else next.setUTCMonth(next.getUTCMonth() + 1);

        const from = new Date(Math.max(bucketStart.getTime(), period.start.getTime()));
        const to = new Date(Math.min(next.getTime() - DAY, end.getTime()));
        const labelDate = from;
        const labelOptions = unit === "month"
            ? { month: "short", year: "numeric", timeZone: "UTC" }
            : { day: "numeric", month: "short", timeZone: "UTC" };

        buckets.push({
            key: bucketStart.toISOString().slice(0, 10),
            from: from.toISOString().slice(0, 10),
            to: to.toISOString().slice(0, 10),
            label: new Intl.DateTimeFormat("en-IN", labelOptions).format(labelDate),
        });
        cursor.setTime(next.getTime());
    }

    return { unit, buckets };
};

const getComparisonPeriods = (from, to) => {
    if (from === undefined && to === undefined) {
        const now = new Date();
        const allTimeStart = new Date(Date.UTC(1970, 0, 1));
        const currentEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
        const previousMonthLastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).getUTCDate();
        const previousEnd = new Date(Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth() - 1,
            Math.min(now.getUTCDate(), previousMonthLastDay),
        ));
        return {
            current: makePeriod(allTimeStart, currentEnd),
            previous: makePeriod(allTimeStart, previousEnd),
            comparisonLabel: "vs last month",
        };
    }

    const currentStart = parseDateOnly(from);
    const currentEnd = parseDateOnly(to);
    if (!currentStart || !currentEnd || currentStart > currentEnd) return null;

    const durationDays = Math.round((currentEnd - currentStart) / 86400000) + 1;
    const previousEnd = new Date(currentStart);
    previousEnd.setUTCDate(previousEnd.getUTCDate() - 1);
    const previousStart = new Date(previousEnd);
    previousStart.setUTCDate(previousStart.getUTCDate() - durationDays + 1);

    return {
        current: makePeriod(currentStart, currentEnd),
        previous: makePeriod(previousStart, previousEnd),
        comparisonLabel: "vs previous period",
    };
};

const getPercentageChange = (current, previous) => ({
    percentChange: previous === 0
        ? current === 0 ? 0 : null
        : Number((((current - previous) / previous) * 100).toFixed(1)),
    direction: current > previous ? "up" : current < previous ? "down" : "flat",
});

// COD status changes are only for staff (change the role names to match your auth)
const COD_ROLES = ["admin", "delivery"];
const ANALYTICS_ORDER_STATUSES = [
    "PLACED",
    "CONFIRMED",
    "PROCESSING",
    "PACKED",
    "SHIPPED",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
];

// ---------- create payment ----------
// the client only sends orderId; amount, method and razorpay order come from the saved order
const Createpayment = async (req, res) => {
    const userId = req?.user?.id;
    const { orderId } = req.body || {};

    try {
        if (!userId) {
            return res.status(401).json({ success: false, message: "User not authorized !!!" });
        }
        if (!isId(orderId)) {
            return res.status(400).json({ success: false, message: "Valid Order Id required !!!" });
        }

        const order = await OrderModel.findOne({ _id: orderId, userId });

        if (!order) {
            return res.status(404).json({ success: false, message: "Order not found !!!" });
        }
        if (order.orderStatus === "CANCELLED") {
            return res.status(400).json({ success: false, message: "This order was cancelled !!!" });
        }

        const existing = await PaymentModel.findOne({ orderId });
        if (existing) {
            return res.status(409).json({
                success: false,
                message:
                    existing.paymentStatus === "SUCCESS"
                        ? "This order has already been paid !!!"
                        : "A payment already exists for this order !!!",
            });
        }

        // status is always decided by the server, never by the client
        const payment = await PaymentModel.create({
            userId,
            orderId,
            ammount: order.total,
            paymentMethod: order.paymentMethod,
            paymentStatus: "PENDING",
            isPaid: false,
            is_refund: false,
            razorpay_order_id: order.paymentMethod === "ONLINE" ? order.razorpay_order_id : undefined,
        });

        return res.status(201).json({
            success: true,
            message: "Payment created successfully !!!",
            data: payment,
        });
    }
    catch (error) {
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "A payment already exists for this order !!!" });
        }
        return serverError(res);
    }
};

// ---------- verify online payment ----------
const Verifypayment = async (req, res) => {
    const userId = req?.user?.id;
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId } = req.body || {};

    try {
        if (!userId) {
            return res.status(401).json({ success: false, message: "User not authorized !!!" });
        }
        if (![razorpay_order_id, razorpay_payment_id, razorpay_signature].every(isText) || !isId(orderId)) {
            return res.status(400).json({ success: false, message: "Invalid payment details !!!" });
        }

        const payment = await PaymentModel.findOne({ orderId, userId });

        if (!payment) {
            return res.status(404).json({ success: false, message: "Payment not found !!!" });
        }
        if (payment.paymentMethod !== "ONLINE") {
            return res.status(400).json({ success: false, message: "This order is not an online payment !!!" });
        }
        if (payment.paymentStatus === "REFUND") {
            return res.status(400).json({ success: false, message: "This payment was refunded !!!" });
        }

        // already verified, safe to call twice
        if (payment.paymentStatus === "SUCCESS") {
            const order = await OrderModel.findOne({ _id: payment.orderId, userId });
            if (!order) {
                return res.status(404).json({ success: false, message: "Order not found !!!" });
            }

            const needsReservation = order.orderStatus === "PENDING_PAYMENT"
                ? order.inventoryReserved !== true
                : order.orderStatus === "PLACED" && order.inventoryReserved === false;
            if (needsReservation) {
                const reserved = await adjustOrderStock(order.items, "reduce");
                if (!reserved) {
                    return res.status(503).json({ success: false, message: "Payment is verified, but stock could not be reserved. Please retry." });
                }
                order.inventoryReserved = true;
                await order.save();
            }

            if (order.orderStatus === "PENDING_PAYMENT") {
                order.orderStatus = "PLACED";
                await order.save();
                await clearcart(userId, req.headers.authorization);
            }

            // no-op when the job already exists (the rider service keeps one job per order)
            await dispatchDelivery(payment.orderId);

            return res.status(200).json({ success: true, message: "Payment already verified !!!", data: payment });
        }

        // the razorpay order must be the one we stored for this order
        if (payment.razorpay_order_id !== razorpay_order_id) {
            return res.status(400).json({ success: false, message: "Payment details do not match this order !!!" });
        }

        const expectedSignature = crypto
            .createHmac("sha256", Envs.RAZORPAY_SECRET_KEY)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest("hex");

        if (!safeEqual(expectedSignature, razorpay_signature)) {
            payment.paymentStatus = "FAILED";
            payment.isPaid = false;
            payment.failureReason = "Signature verification failed";
            payment.failedAt = new Date();
            await payment.save();

            return res.status(400).json({ success: false, message: "Payment verification failed !!!" });
        }

        // the same razorpay payment must not be used for another order
        const reused = await PaymentModel.findOne({ razorpay_payment_id, _id: { $ne: payment._id } });
        if (reused) {
            return res.status(409).json({ success: false, message: "This payment is already used !!!" });
        }

        const order = await OrderModel.findOne({ _id: payment.orderId, userId });
        if (!order || !["PENDING_PAYMENT", "PLACED"].includes(order.orderStatus)) {
            return res.status(409).json({ success: false, message: "This order is not awaiting payment confirmation !!!" });
        }

        if (order.inventoryReserved !== true) {
            const reserved = await adjustOrderStock(order.items, "reduce");
            if (!reserved) {
                return res.status(503).json({ success: false, message: "Payment was received, but stock could not be reserved. Please retry or contact support." });
            }
            order.inventoryReserved = true;
            await order.save();
        }

        payment.razorpay_payment_id = razorpay_payment_id;
        payment.razorpay_signature = razorpay_signature;
        payment.paymentStatus = "SUCCESS";
        payment.isPaid = true;
        payment.paymentDate = new Date();
        payment.failureReason = undefined;
        payment.failedAt = undefined;
        await payment.save();

        if (order.orderStatus === "PENDING_PAYMENT") {
            order.orderStatus = "PLACED";
            await order.save();
        }
        await clearcart(userId, req.headers.authorization);

        // paid + confirmed -> send to riders (never throws, retried automatically if the rider service is down)
        await dispatchDelivery(payment.orderId);

        return res.status(200).json({
            success: true,
            message: "Payment verified successfully !!!",
            data: payment,
        });
    }
    catch (error) {
        return serverError(res);
    }
};

// ---------- online payment failed / popup closed (called by frontend) ----------
const Failpayment = async (req, res) => {
    const userId = req?.user?.id;
    const { orderId } = req.params;
    const reason = isText(req.body?.reason)
        ? req.body.reason.trim().slice(0, 200)
        : "Payment failed or cancelled";

    try {
        if (!userId) {
            return res.status(401).json({ success: false, message: "User not authorized !!!" });
        }

        // atomic: only a PENDING online payment of this user can become FAILED
        // (a SUCCESS payment can never be overwritten)
        const payment = await PaymentModel.findOneAndUpdate(
            { orderId, userId, paymentMethod: "ONLINE", paymentStatus: "PENDING" },
            { paymentStatus: "FAILED", isPaid: false, failureReason: reason, failedAt: new Date() },
            { new: true }
        );

        if (!payment) {
            return res.status(404).json({ success: false, message: "No pending online payment found for this order !!!" });
        }

        // unpaid order is cancelled (the user can place a new one)
        await OrderModel.findOneAndUpdate(
            { _id: payment.orderId, orderStatus: "PENDING_PAYMENT" },
            { orderStatus: "CANCELLED" }
        );

        return res.status(200).json({ success: true, message: "Payment marked as failed !!!", data: payment });
    }
    catch (error) {
        return serverError(res);
    }
};

// ---------- COD: mark as paid (staff only) ----------
const Makecodpaid = async (req, res) => {
    const { orderId } = req.params;

    try {
        if (!COD_ROLES.includes(req?.user?.role)) {
            return res.status(403).json({ success: false, message: "Not allowed !!!" });
        }

        const payment = await PaymentModel.findOneAndUpdate(
            { orderId, paymentMethod: "COD", paymentStatus: "PENDING" },
            { paymentStatus: "SUCCESS", isPaid: true, paymentDate: new Date() },
            { new: true }
        );

        if (!payment) {
            return res.status(404).json({ success: false, message: "No pending COD payment found for this order !!!" });
        }

        return res.status(200).json({ success: true, message: "COD marked as paid !!!", data: payment });
    }
    catch (error) {
        return serverError(res);
    }
};

// ---------- COD: failed (customer refused / not delivered) (staff only) ----------
const Makecodfailed = async (req, res) => {
    const { orderId } = req.params;
    const reason = isText(req.body?.reason) ? req.body.reason.trim().slice(0, 200) : "COD payment failed";

    try {
        if (!COD_ROLES.includes(req?.user?.role)) {
            return res.status(403).json({ success: false, message: "Not allowed !!!" });
        }

        const payment = await PaymentModel.findOneAndUpdate(
            { orderId, paymentMethod: "COD", paymentStatus: "PENDING" },
            { paymentStatus: "FAILED", isPaid: false, failureReason: reason, failedAt: new Date() },
            { new: true }
        );

        if (!payment) {
            return res.status(404).json({ success: false, message: "No pending COD payment found for this order !!!" });
        }

        const cancelledOrder = await OrderModel.findByIdAndUpdate(
            payment.orderId,
            { orderStatus: "CANCELLED" },
            { new: true }
        );

        // Restore stock for every item since COD order was already confirmed (stock was reduced at placement)
        if (cancelledOrder?.items?.length && cancelledOrder.inventoryReserved !== false) {
            const restored = await adjustOrderStock(cancelledOrder.items, "restore");
            if (!restored) {
                return res.status(503).json({ success: false, message: "COD order was cancelled, but stock restoration failed. Please retry." });
            }
            await OrderModel.updateOne(
                { _id: cancelledOrder._id, inventoryReserved: { $ne: false } },
                { $set: { inventoryReserved: false } }
            );
        }

        // best effort: a job nobody picked up yet is withdrawn (refused automatically once picked up)
        await canceldelivery(payment.orderId, reason);

        return res.status(200).json({ success: true, message: "COD marked as failed !!!", data: payment });
    }
    catch (error) {
        return serverError(res);
    }
};

// ---------- get my payment for an order ----------
const Getpayment = async (req, res) => {
    const userId = req?.user?.id;
    const { orderId } = req.params;

    try {
        if (!userId) {
            return res.status(401).json({ success: false, message: "User not authorized !!!" });
        }

        const payment = await PaymentModel.findOne({ orderId, userId }).select("-razorpay_signature");

        if (!payment) {
            return res.status(404).json({ success: false, message: "Payment not found !!!" });
        }

        return res.status(200).json({ success: true, data: payment });
    }
    catch (error) {
        return serverError(res);
    }
};

// ---------- get total revenue ----------

const gettotalrevenue = async (req, res) => {
    const role = req?.user?.role;
    try {
        if (role !== "admin") {
            return res.status(403).json({ success: false, message: "You are not authorized. Only admin can access this endpoint." });
        }

        const { from, to } = req.query;
        const periods = getComparisonPeriods(from, to);
        if (!periods) {
            return res.status(400).json({
                success: false,
                message: "Provide both from and to as valid YYYY-MM-DD dates, with from on or before to.",
            });
        }

        const loadMetrics = async (period) => {
            // from/to are Indian dates, so shift the UTC boundaries back by 5:30
            const IST_OFFSET = 330 * 60 * 1000;
            const dateFilter = {
                $gte: new Date(period.start.getTime() - IST_OFFSET),
                $lt: new Date(period.endExclusive.getTime() - IST_OFFSET),
            };

            // same rule as the user side: unpaid / abandoned checkouts are not real orders
            const realOrders = {
                createdAt: dateFilter,
                $nor: [
                    { orderStatus: "PENDING_PAYMENT" },
                    { orderStatus: "CANCELLED", cancelledAt: { $exists: false } },
                ],
            };
            const capturedPaymentFilter = {
                paymentStatus: { $in: ["SUCCESS", "REFUND"] },
                isPaid: true,
                paymentDate: dateFilter,
            };

            const sumOf = async (Model, match, field) => {
                const [row] = await Model.aggregate([
                    { $match: match },
                    { $group: { _id: null, total: { $sum: field } } },
                ]);
                return Number((row?.total || 0).toFixed(2));
            };

            const [
                authMetrics,
                totalRevenue,
                refundedAmount,
                totalOrderValue,
                completedPayments,
                totalOrders,
                completedOrders,
                cancelledOrders,
            ] = await Promise.all([
                // start from 1970 so users/vendors are the total up to the "to" date
                getAdminMetrics({ fromDate: "1970-01-01", toDate: period.to }),
                // Gross captured payment value includes payments later refunded.
                sumOf(PaymentModel, capturedPaymentFilter, "$ammount"),
                sumOf(PaymentModel, { paymentStatus: "REFUND", refundedAt: dateFilter }, "$ammount"),
                sumOf(OrderModel, { ...realOrders, orderStatus: { $ne: "CANCELLED" } }, "$total"),
                PaymentModel.countDocuments(capturedPaymentFilter),
                OrderModel.countDocuments({ createdAt: dateFilter }),
                OrderModel.countDocuments({ orderStatus: "DELIVERED", deliveredAt: dateFilter }),
                OrderModel.countDocuments({ orderStatus: "CANCELLED", cancelledAt: dateFilter }),
            ]);

            return {
                totalRevenue,
                refundedAmount,
                totalOrderValue,
                completedPayments,
                totalOrders,
                completedOrders,
                cancelledOrders,
                totalUsers: Number(authMetrics.totalUsers),
                activeVendors: Number(authMetrics.activeVendors),
                suspendedVendors: Number(authMetrics.suspendedVendors),
            };
        };

        const [current, previous] = await Promise.all([
            loadMetrics(periods.current),
            loadMetrics(periods.previous),
        ]);
        const changes = Object.fromEntries(
            Object.keys(current).map((metric) => [
                metric,
                { ...getPercentageChange(current[metric], previous[metric]), label: periods.comparisonLabel },
            ])
        );

        return res.status(200).json({
            success: true,
            data: {
                ...current,
                changes,
                period: { from: periods.current.from, to: periods.current.to },
                comparedPeriod: { from: periods.previous.from, to: periods.previous.to },
            },
        });
    } catch (error) {
        console.error("Admin metrics error:", error.message);
        if (error.code === grpc.status.UNAVAILABLE || error.code === grpc.status.DEADLINE_EXCEEDED) {
            return res.status(503).json({
                success: false,
                message: "Authservice is currently unavailable. Please try again.",
            });
        }
        return serverError(res);
    }
};

// ---------- daily revenue for the last 7 days, including today (admin) ----------
const getweeklyrevenue = async (req, res) => {
    if (req?.user?.role !== "admin") {
        return res.status(403).json({ success: false, message: "You are not authorized. Only admin can access this endpoint." });
    }

    try {
        const DAY = 86400000;
        const IST_OFFSET = 330 * 60 * 1000;

        // today's date in India, stored as UTC midnight
        const today = new Date(Math.floor((Date.now() + IST_OFFSET) / DAY) * DAY);
        const start = new Date(today.getTime() - 6 * DAY);
        const previousStart = new Date(start.getTime() - 7 * DAY);

        const rows = await PaymentModel.aggregate([
            {
                $match: {
                    paymentStatus: { $in: ["SUCCESS", "REFUND"] },
                    isPaid: true,
                    paymentDate: {
                        $gte: new Date(previousStart.getTime() - IST_OFFSET),
                        $lt: new Date(today.getTime() + DAY - IST_OFFSET),
                    },
                },
            },
            {
                $group: {
                    _id: { $dateToString: { format: "%Y-%m-%d", date: "$paymentDate", timezone: "+05:30" } },
                    revenue: { $sum: "$ammount" },
                    payments: { $sum: 1 },
                },
            },
        ]);

        const byDate = new Map(rows.map((row) => [row._id, row]));
        const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

        // always 7 entries, days without payments are 0
        const days = Array.from({ length: 7 }, (_, i) => {
            const date = new Date(start.getTime() + i * DAY);
            const key = date.toISOString().slice(0, 10);
            return {
                date: key,
                day: names[date.getUTCDay()],
                revenue: Number((byDate.get(key)?.revenue || 0).toFixed(2)),
                payments: byDate.get(key)?.payments || 0,
            };
        });

        const totalRevenue = Number(days.reduce((sum, d) => sum + d.revenue, 0).toFixed(2));

        // the 7 days before this period, for "vs previous period"
        const startKey = days[0].date;
        const previousRevenue = Number(
            rows.filter((row) => row._id < startKey).reduce((sum, row) => sum + row.revenue, 0).toFixed(2)
        );

        return res.status(200).json({
            success: true,
            data: {
                totalRevenue,
                previousRevenue,
                change: { ...getPercentageChange(totalRevenue, previousRevenue), label: "vs previous period" },
                period: { from: days[0].date, to: days[6].date },
                days,
            },
        });
    } catch (error) {
        console.error("Weekly revenue error:", error.message);
        return serverError(res);
    }
};

// ---------- analytics KPI cards (admin) ----------
const getAnalyticsKpis = async (req, res) => {
    if (req?.user?.role !== "admin") {
        return res.status(403).json({ success: false, message: "You are not authorized. Only admin can access this endpoint." });
    }

    const period = getAnalyticsPeriod(req.query);
    if (!period) {
        return res.status(400).json({
            success: false,
            message: "Provide a valid YYYY-MM-DD from/to range, or use range 7d, 30d, or 90d.",
        });
    }

    try {
        const dateFilter = getAnalyticsDateFilter(period);

        const [paymentMetrics, orderResults] = await Promise.all([
            PaymentModel.aggregate([
                {
                    $match: {
                        paymentStatus: { $in: ["SUCCESS", "REFUND"] },
                        isPaid: true,
                        paymentDate: dateFilter,
                    },
                },
                {
                    $group: {
                        _id: null,
                        capturedValue: { $sum: "$ammount" },
                        paidOrders: { $sum: 1 },
                    },
                },
            ]),
            OrderModel.aggregate([
                {
                    $match: {
                        createdAt: dateFilter,
                        orderStatus: { $ne: "PENDING_PAYMENT" },
                    },
                },
                {
                    $facet: {
                        totals: [
                            {
                                $group: {
                                    _id: null,
                                    totalOrders: { $sum: 1 },
                                    cancelledOrders: {
                                        $sum: { $cond: [{ $eq: ["$orderStatus", "CANCELLED"] }, 1, 0] },
                                    },
                                    fulfilledOrders: {
                                        $sum: { $cond: [{ $eq: ["$orderStatus", "DELIVERED"] }, 1, 0] },
                                    },
                                    eligibleOrders: {
                                        $sum: { $cond: [{ $ne: ["$orderStatus", "CANCELLED"] }, 1, 0] },
                                    },
                                },
                            },
                        ],
                        customers: [
                            { $match: { orderStatus: { $ne: "CANCELLED" } } },
                            { $group: { _id: "$userId", orderCount: { $sum: 1 } } },
                            {
                                $group: {
                                    _id: null,
                                    totalCustomers: { $sum: 1 },
                                    repeatCustomers: {
                                        $sum: { $cond: [{ $gt: ["$orderCount", 1] }, 1, 0] },
                                    },
                                },
                            },
                        ],
                    },
                },
            ]),
        ]);

        const payment = paymentMetrics[0] || { capturedValue: 0, paidOrders: 0 };
        const orders = orderResults[0]?.totals[0] || {
            totalOrders: 0,
            cancelledOrders: 0,
            fulfilledOrders: 0,
            eligibleOrders: 0,
        };
        const customers = orderResults[0]?.customers[0] || {
            totalCustomers: 0,
            repeatCustomers: 0,
        };
        const asPercent = (value, total) => total ? Number(((value / total) * 100).toFixed(1)) : 0;
        const kpis = [
            {
                label: "Average order value",
                value: payment.paidOrders
                    ? Number((payment.capturedValue / payment.paidOrders).toFixed(2))
                    : 0,
                format: "currency",
            },
            {
                label: "Repeat customer rate",
                value: asPercent(customers.repeatCustomers, customers.totalCustomers),
                format: "percent",
            },
            {
                label: "Order fulfilment rate",
                value: asPercent(orders.fulfilledOrders, orders.eligibleOrders),
                format: "percent",
            },
            {
                label: "Cancellation rate",
                value: asPercent(orders.cancelledOrders, orders.totalOrders),
                format: "percent",
            },
        ];

        return res.status(200).json({
            success: true,
            data: {
                range: req.query.from ? "custom" : req.query.range || "30d",
                period: {
                    from: period.from,
                    to: period.to,
                },
                kpis,
            },
        });
    } catch (error) {
        console.error("Admin analytics KPI error:", error.message);
        return serverError(res);
    }
};

const getRevenueOrdersAnalytics = async (req, res) => {
    if (req?.user?.role !== "admin") {
        return res.status(403).json({ success: false, message: "You are not authorized. Only admin can access this endpoint." });
    }

    const period = getAnalyticsPeriod(req.query);
    if (!period) {
        return res.status(400).json({ success: false, message: "Provide valid inclusive from and to dates in YYYY-MM-DD format." });
    }

    try {
        const { unit, buckets } = getAnalyticsBuckets(period);
        const rows = await OrderModel.aggregate([
            {
                $match: {
                    createdAt: getAnalyticsDateFilter(period),
                    orderStatus: { $in: ANALYTICS_ORDER_STATUSES },
                },
            },
            {
                $group: {
                    _id: {
                        $dateToString: {
                            format: "%Y-%m-%d",
                            date: "$createdAt",
                            timezone: "+05:30",
                        },
                    },
                    revenue: { $sum: "$total" },
                    orders: { $sum: 1 },
                },
            },
        ]);
        const totalsByBucket = new Map(buckets.map(({ key }) => [key, { revenue: 0, orders: 0 }]));

        for (const row of rows) {
            const key = getAnalyticsBucketKey(row._id, unit);
            const totals = totalsByBucket.get(key);
            if (!totals) continue;
            totals.revenue += row.revenue || 0;
            totals.orders += row.orders || 0;
        }

        return res.status(200).json({
            success: true,
            data: buckets.map((bucket) => ({
                label: bucket.label,
                revenue: Number(totalsByBucket.get(bucket.key).revenue.toFixed(2)),
                orders: totalsByBucket.get(bucket.key).orders,
            })),
        });
    } catch (error) {
        console.error("Admin revenue and orders analytics error:", error.message);
        return serverError(res);
    }
};

const getCustomerGrowthAnalytics = async (req, res) => {
    if (req?.user?.role !== "admin") {
        return res.status(403).json({ success: false, message: "You are not authorized. Only admin can access this endpoint." });
    }

    const period = getAnalyticsPeriod(req.query);
    if (!period) {
        return res.status(400).json({ success: false, message: "Provide valid inclusive from and to dates in YYYY-MM-DD format." });
    }

    try {
        const { unit, buckets } = getAnalyticsBuckets(period);
        const [orderRows, userMetrics] = await Promise.all([
            OrderModel.aggregate([
                {
                    $match: {
                        createdAt: getAnalyticsDateFilter(period),
                        orderStatus: { $in: ANALYTICS_ORDER_STATUSES },
                    },
                },
                {
                    $group: {
                        _id: {
                            date: {
                                $dateToString: {
                                    format: "%Y-%m-%d",
                                    date: "$createdAt",
                                    timezone: "+05:30",
                                },
                            },
                            userId: "$userId",
                        },
                        orders: { $sum: 1 },
                    },
                },
            ]),
            Promise.all(buckets.map((bucket) => getAdminMetrics({
                fromDate: bucket.from,
                toDate: bucket.to,
            }))),
        ]);

        const activeUserIds = [...new Map(
            orderRows.map((row) => [String(row._id.userId), row._id.userId])
        ).values()];
        const firstOrders = activeUserIds.length
            ? await OrderModel.aggregate([
                {
                    $match: {
                        userId: { $in: activeUserIds },
                        createdAt: { $lt: getAnalyticsDateFilter(period).$lt },
                        orderStatus: { $in: ANALYTICS_ORDER_STATUSES },
                    },
                },
                {
                    $group: {
                        _id: "$userId",
                        firstOrder: { $min: "$createdAt" },
                    },
                },
            ])
            : [];
        const firstOrderByUser = new Map(
            firstOrders.map((row) => [String(row._id), row.firstOrder])
        );
        const usersByBucket = new Map(buckets.map(({ key }) => [key, new Map()]));
        for (const row of orderRows) {
            const key = getAnalyticsBucketKey(row._id.date, unit);
            const users = usersByBucket.get(key);
            if (!users) continue;
            const userId = String(row._id.userId);
            users.set(userId, (users.get(userId) || 0) + row.orders);
        }

        return res.status(200).json({
            success: true,
            data: buckets.map((bucket, index) => {
                const bucketStart = new Date(
                    parseDateOnly(bucket.from).getTime() - 330 * 60 * 1000
                );
                const users = usersByBucket.get(bucket.key);
                const returning = [...users.entries()].filter(([userId, orders]) =>
                    orders > 1 || firstOrderByUser.get(userId) < bucketStart
                ).length;

                return {
                    label: bucket.label,
                    newUsers: Number(userMetrics[index]?.totalUsers || 0),
                    returning,
                };
            }),
        });
    } catch (error) {
        console.error("Admin customer growth analytics error:", error.message);
        if (error.code === grpc.status.UNAVAILABLE || error.code === grpc.status.DEADLINE_EXCEEDED) {
            return res.status(503).json({
                success: false,
                message: "Authservice is currently unavailable. Please try again.",
            });
        }
        return serverError(res);
    }
};

const getCategorySalesAnalytics = async (req, res) => {
    if (req?.user?.role !== "admin") {
        return res.status(403).json({ success: false, message: "You are not authorized. Only admin can access this endpoint." });
    }

    const period = getAnalyticsPeriod(req.query);
    if (!period) {
        return res.status(400).json({ success: false, message: "Provide valid inclusive from and to dates in YYYY-MM-DD format." });
    }

    try {
        const rows = await OrderModel.aggregate([
            {
                $match: {
                    createdAt: getAnalyticsDateFilter(period),
                    orderStatus: { $in: ANALYTICS_ORDER_STATUSES },
                },
            },
            { $unwind: "$items" },
            { $match: { "items.status": { $ne: "CANCELLED" } } },
            {
                $group: {
                    _id: {
                        $cond: [
                            { $eq: [{ $ifNull: ["$items.category", ""] }, ""] },
                            "Uncategorized",
                            "$items.category",
                        ],
                    },
                    sales: { $sum: { $multiply: ["$items.price", "$items.quantity"] } },
                },
            },
            { $sort: { sales: -1 } },
        ]);
        const totalSales = rows.reduce((sum, row) => sum + row.sales, 0);

        return res.status(200).json({
            success: true,
            data: rows.map((row) => ({
                name: row._id,
                value: totalSales
                    ? Number(((row.sales / totalSales) * 100).toFixed(1))
                    : 0,
                sales: Number(row.sales.toFixed(2)),
            })),
        });
    } catch (error) {
        console.error("Admin category sales analytics error:", error.message);
        return serverError(res);
    }
};

const getTopVendorsAnalytics = async (req, res) => {
    if (req?.user?.role !== "admin") {
        return res.status(403).json({ success: false, message: "You are not authorized. Only admin can access this endpoint." });
    }

    const period = getAnalyticsPeriod(req.query);
    if (!period) {
        return res.status(400).json({ success: false, message: "Provide valid inclusive from and to dates in YYYY-MM-DD format." });
    }

    try {
        const productSales = await OrderModel.aggregate([
            {
                $match: {
                    createdAt: getAnalyticsDateFilter(period),
                    orderStatus: { $in: ANALYTICS_ORDER_STATUSES },
                },
            },
            { $unwind: "$items" },
            { $match: { "items.status": { $ne: "CANCELLED" } } },
            {
                $group: {
                    _id: "$items.productId",
                    revenue: { $sum: { $multiply: ["$items.price", "$items.quantity"] } },
                },
            },
        ]);

        if (!productSales.length) {
            return res.status(200).json({ success: true, data: [] });
        }

        const owners = await getProductOwners(productSales.map(({ _id }) => String(_id)));
        const revenueByVendor = new Map();
        for (const product of productSales) {
            const vendorId = owners.get(String(product._id)) || "unknown";
            revenueByVendor.set(vendorId, (revenueByVendor.get(vendorId) || 0) + product.revenue);
        }

        const rankedVendors = [...revenueByVendor.entries()]
            .sort((left, right) => right[1] - left[1])
            .slice(0, 5);
        const vendors = await Promise.all(rankedVendors.map(async ([vendorId, revenue]) => {
            if (vendorId === "unknown") {
                return { name: "Vendor unavailable", revenue: Number(revenue.toFixed(2)) };
            }

            const vendor = await getUserById(vendorId);
            return {
                name: vendor?.storeName || vendor?.username || `Vendor ${vendorId.slice(-6)}`,
                revenue: Number(revenue.toFixed(2)),
            };
        }));

        return res.status(200).json({ success: true, data: vendors });
    } catch (error) {
        console.error("Admin top vendors analytics error:", error.message);
        if (
            error.code === grpc.status.UNAVAILABLE
            || error.code === grpc.status.DEADLINE_EXCEEDED
            || error.code === "PRODUCT_SERVICE_UNAVAILABLE"
        ) {
            return res.status(503).json({
                success: false,
                message: "A required analytics service is currently unavailable. Please try again.",
            });
        }
        return serverError(res);
    }
};

// ---------- top selling categories (admin) ----------
const gettopcategories = async (req, res) => {
    if (req?.user?.role !== "admin") {
        return res.status(403).json({ success: false, message: "You are not authorized. Only admin can access this endpoint." });
    }

    try {
        const uncategorizedProducts = await OrderModel.aggregate([
            { $match: { orderStatus: { $nin: ["PENDING_PAYMENT", "CANCELLED"] } } },
            { $unwind: "$items" },
            {
                $match: {
                    "items.status": { $ne: "CANCELLED" },
                    $or: [
                        { "items.category": { $exists: false } },
                        { "items.category": null },
                        { "items.category": "" },
                    ],
                },
            },
            { $group: { _id: "$items.productId" } },
        ]);

        if (uncategorizedProducts.length) {
            const productIds = uncategorizedProducts.map(({ _id }) => String(_id));
            let productCategories = new Map();
            try {
                productCategories = await getProductCategories(productIds);
            } catch (error) {
                console.error("Top categories product lookup failed:", error.message);
            }

            const updates = [...productCategories].map(([productId, category]) => ({
                updateMany: {
                    filter: { "items.productId": productId },
                    update: { $set: { "items.$[item].category": category } },
                    arrayFilters: [
                        {
                            "item.productId": productId,
                            $or: [
                                { "item.category": { $exists: false } },
                                { "item.category": null },
                                { "item.category": "" },
                            ],
                        },
                    ],
                },
            }));

            if (updates.length) {
                await OrderModel.bulkWrite(updates);
            }
        }

        // Categories are snapshotted on each order item so this endpoint does
        // not need a product-service lookup after legacy records are backfilled.
        const categories = await OrderModel.aggregate([
            { $match: { orderStatus: { $nin: ["PENDING_PAYMENT", "CANCELLED"] } } },
            { $unwind: "$items" },
            { $match: { "items.status": { $ne: "CANCELLED" } } },
            {
                $group: {
                    _id: {
                        $cond: [
                            { $eq: [{ $ifNull: ["$items.category", ""] }, ""] },
                            "Uncategorized",
                            "$items.category",
                        ],
                    },
                    unitsSold: { $sum: "$items.quantity" },
                    sales: { $sum: { $multiply: ["$items.price", "$items.quantity"] } },
                },
            },
            { $sort: { sales: -1 } },
        ]);

        const allSales = categories.reduce((sum, category) => sum + category.sales, 0);

        // only the top 5
        const topCategories = categories
            .slice(0, 5)
            .map((category) => ({
                category: category._id,
                unitsSold: category.unitsSold,
                sales: Number(category.sales.toFixed(2)),
                percentage: allSales ? Number(((category.sales / allSales) * 100).toFixed(1)) : 0,
            }));

        return res.status(200).json({ success: true, data: topCategories });
    } catch (error) {
        console.error("Top categories error:", error.message);
        return serverError(res);
    }
};

export {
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
};