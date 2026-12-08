const RAZORPAY_CHECKOUT_URL = "https://checkout.razorpay.com/v1/checkout.js";

export const MIN_CUSTOM_PAYMENT_INR = 100;

let razorpayScriptPromise = null;

export const loadRazorpayScript = () => {
    if (typeof window === "undefined") {
        return Promise.reject(new Error("Razorpay Checkout is only available in a browser."));
    }

    if (window.Razorpay) {
        return Promise.resolve(true);
    }

    if (razorpayScriptPromise) {
        return razorpayScriptPromise;
    }

    razorpayScriptPromise = new Promise((resolve, reject) => {
        const existingScript = document.querySelector(`script[src="${RAZORPAY_CHECKOUT_URL}"]`);
        if (existingScript) {
            existingScript.addEventListener("load", () => resolve(true), { once: true });
            existingScript.addEventListener(
                "error",
                () => {
                    razorpayScriptPromise = null;
                    reject(new Error("Failed to load Razorpay Checkout SDK."));
                },
                { once: true }
            );
            return;
        }

        const script = document.createElement("script");
        script.src = RAZORPAY_CHECKOUT_URL;
        script.async = true;
        script.onload = () => resolve(true);
        script.onerror = () => {
            razorpayScriptPromise = null;
            reject(
                new Error(
                    "Unable to load Razorpay payment gateway. Check your internet connection or ad-blocker and try again."
                )
            );
        };
        document.body.appendChild(script);
    });

    return razorpayScriptPromise;
};

export const formatInr = (amount) => {
    const value = Number(amount) || 0;
    return `₹${value.toLocaleString("en-IN")}`;
};

export const validateCustomPaymentAmount = (rawValue, remainingBalance) => {
    const maxAllowed = Math.max(0, Math.round(Number(remainingBalance) || 0));
    if (maxAllowed <= 0) {
        return {
            valid: false,
            amount: 0,
            error: "No remaining balance left to pay.",
        };
    }

    const effectiveMin = Math.min(MIN_CUSTOM_PAYMENT_INR, maxAllowed);
    const trimmed = String(rawValue ?? "").trim();
    if (!trimmed) {
        return {
            valid: false,
            amount: 0,
            error: "Please enter a payment amount.",
        };
    }

    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
        return {
            valid: false,
            amount: 0,
            error: "Enter a valid numeric amount.",
        };
    }

    if (parsed <= 0) {
        return {
            valid: false,
            amount: 0,
            error: "Payment amount must be greater than ₹0.",
        };
    }

    if (!Number.isInteger(parsed)) {
        return {
            valid: false,
            amount: 0,
            error: "Please enter a whole rupee amount without decimals.",
        };
    }

    if (parsed < effectiveMin) {
        return {
            valid: false,
            amount: parsed,
            error: `Minimum payment amount is ${formatInr(effectiveMin)}.`,
        };
    }

    if (parsed > maxAllowed) {
        return {
            valid: false,
            amount: parsed,
            error: `Payment amount cannot exceed ${formatInr(maxAllowed)}.`,
        };
    }

    return {
        valid: true,
        amount: parsed,
        error: "",
    };
};

export const normalizePaymentStatusKey = (paymentStatus, paidAmount = 0, remainingAmount = 0) => {
    const clean = String(paymentStatus || "").trim();
    if (clean === "Refunded") return "Refunded";
    if (Number(paidAmount) > 0) {
        return Number(remainingAmount) <= 0 ? "Fully Paid" : "Partially Paid";
    }
    if (clean === "Failed") return "Failed";
    return "Pending";
};

export const getPaymentBadgeMeta = (paymentStatus, paidAmount = 0, remainingAmount = 0) => {
    const normalized = normalizePaymentStatusKey(paymentStatus, paidAmount, remainingAmount);
    switch (normalized) {
        case "Refunded":
            return {
                key: "Refunded",
                label: "Refunded",
                className: "bg-secondary text-white",
            };
        case "Fully Paid":
            return {
                key: "Fully Paid",
                label: "Fully Paid",
                className: "bg-success text-white",
            };
        case "Partially Paid":
            return {
                key: "Partially Paid",
                label: "Partially Paid",
                className: "bg-info text-dark",
            };
        case "Failed":
            return {
                key: "Failed",
                label: "Payment Failed",
                className: "bg-danger text-white",
            };
        default:
            return {
                key: "Pending",
                label: "Payment Pending",
                className: "bg-warning text-dark",
            };
    }
};

export const getBookingBadgeMeta = (bookingStatus) => {
    switch (bookingStatus) {
        case "Confirmed":
            return {
                label: "Booking Confirmed",
                className: "bg-primary text-white",
            };
        case "Completed":
            return {
                label: "Booking Completed",
                className: "bg-success text-white",
            };
        case "Cancelled":
            return {
                label: "Booking Cancelled",
                className: "bg-danger text-white",
            };
        default:
            return {
                label: "Booking Pending",
                className: "bg-secondary text-white",
            };
    }
};

export const openRazorpayCheckout = async ({
    orderData,
    description = "Maha Creative Photography Booking",
    onSuccess,
    onFailure,
    onDismiss,
}) => {
    await loadRazorpayScript();

    const key = orderData?.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID || "";
    if (!key) {
        throw new Error("Razorpay public key is not configured.");
    }

    if (!window.Razorpay) {
        throw new Error("Razorpay Checkout SDK did not initialize.");
    }

    let settled = false;

    const options = {
        key,
        amount: orderData.order.amount,
        currency: orderData.order.currency || "INR",
        name: "Maha Creative Photography",
        description,
        order_id: orderData.order.id,
        prefill: {
            name: orderData.prefill?.name || "",
            email: orderData.prefill?.email || "",
            contact: orderData.prefill?.contact || "",
        },
        notes: {
            bookingId: String(orderData.bookingId || ""),
            paymentType: orderData.paymentType || "Full",
        },
        theme: {
            color: "#ff1493",
        },
        modal: {
            escape: true,
            confirm_close: true,
            ondismiss: () => {
                if (!settled && typeof onDismiss === "function") {
                    settled = true;
                    onDismiss();
                }
            },
        },
        handler: async (response) => {
            if (settled) return;
            settled = true;
            if (typeof onSuccess === "function") {
                await onSuccess(response);
            }
        },
    };

    const rzp = new window.Razorpay(options);

    rzp.on("payment.failed", async (failureResponse) => {
        if (settled) return;
        settled = true;
        if (typeof onFailure === "function") {
            await onFailure(failureResponse);
        }
    });

    rzp.open();
    return rzp;
};
